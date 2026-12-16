//! Windows microphone capture & voice output at 24 kHz mono 16-bit PCM (little-endian),
//! using Win32 WinMM (`waveIn` / `waveOut`) so the OS audio mixer handles sample-rate
//! conversion natively with zero extra dependencies.

use std::collections::VecDeque;
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use windows::Win32::Media::Audio::{
    CALLBACK_EVENT, HWAVEIN, HWAVEOUT, WAVE_MAPPER, WAVE_MAPPED, WAVEFORMATEX, WAVEHDR, WAVEINCAPSW,
    WHDR_DONE, waveInAddBuffer, waveInClose, waveInGetDevCapsW, waveInGetNumDevs, waveInOpen,
    waveInPrepareHeader, waveInReset, waveInStart, waveInStop, waveInUnprepareHeader, waveOutClose,
    waveOutOpen, waveOutPrepareHeader, waveOutReset, waveOutUnprepareHeader, waveOutWrite,
};
use windows::Win32::System::Threading::{CreateEventW, ResetEvent, SetEvent, WaitForSingleObject};
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};

pub const SAMPLE_RATE: u32 = 24_000;
pub const CHANNELS: u16 = 1;
pub const BITS_PER_SAMPLE: u16 = 16;
pub const CHUNK_SAMPLES: usize = 960; // 40 ms at 24 kHz
pub const CHUNK_BYTES: usize = CHUNK_SAMPLES * 2;
const WAVE_FORMAT_PCM: u16 = 1;

fn pcm_format_for(rate: u32) -> WAVEFORMATEX {
    WAVEFORMATEX {
        wFormatTag: WAVE_FORMAT_PCM,
        nChannels: CHANNELS,
        nSamplesPerSec: rate,
        nAvgBytesPerSec: rate * 2,
        nBlockAlign: 2,
        wBitsPerSample: BITS_PER_SAMPLE,
        cbSize: 0,
    }
}

fn pcm_format() -> WAVEFORMATEX {
    pcm_format_for(SAMPLE_RATE)
}

/// Linear-interpolation resample from `src_rate` mono i16 LE to 24 kHz mono i16 LE.
fn resample_to_24k(pcm_le: &[u8], src_rate: u32) -> Vec<u8> {
    if src_rate == SAMPLE_RATE || pcm_le.len() < 4 {
        return pcm_le.to_vec();
    }
    let in_samples: Vec<i16> = pcm_le
        .chunks_exact(2)
        .map(|c| i16::from_le_bytes([c[0], c[1]]))
        .collect();
    let out_len = ((in_samples.len() as u64 * SAMPLE_RATE as u64) / src_rate as u64).max(1) as usize;
    let mut out = Vec::with_capacity(out_len * 2);
    let max_idx = in_samples.len() - 1;
    for i in 0..out_len {
        let pos = (i as f64) * (in_samples.len() as f64) / (out_len as f64);
        let idx = (pos.floor() as usize).min(max_idx);
        let next = (idx + 1).min(max_idx);
        let frac = pos - (idx as f64);
        let val = in_samples[idx] as f64 * (1.0 - frac) + in_samples[next] as f64 * frac;
        let clamped = val.round().clamp(-32768.0, 32767.0) as i16;
        out.extend_from_slice(&clamped.to_le_bytes());
    }
    out
}

/// RMS dBFS level in 0.0..=1.0 (matches FreeUp orbital ring animation).
pub fn rms_level(pcm_le: &[u8]) -> f64 {
    let samples = pcm_le.len() / 2;
    if samples == 0 {
        return 0.0;
    }
    let mut sum = 0.0f64;
    for chunk in pcm_le.chunks_exact(2) {
        let v = i16::from_le_bytes([chunk[0], chunk[1]]) as f64 / 32768.0;
        sum += v * v;
    }
    let rms = (sum / samples as f64).sqrt();
    if rms <= 0.0 {
        return 0.0;
    }
    let db = 20.0 * rms.log10();
    ((db + 50.0) / 50.0).clamp(0.0, 1.0)
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct AudioInputDevice {
    pub id: u32,
    pub name: String,
}

pub fn list_input_devices() -> Vec<AudioInputDevice> {
    // SAFETY: waveInGetNumDevs / waveInGetDevCapsW are pure device queries.
    unsafe {
        let count = waveInGetNumDevs();
        let mut out = Vec::with_capacity(count as usize);
        for id in 0..count {
            let mut caps = WAVEINCAPSW::default();
            if waveInGetDevCapsW(id as usize, &mut caps, size_of::<WAVEINCAPSW>() as u32) == 0 {
                let pname = caps.szPname;
                let end = pname.iter().position(|&c| c == 0).unwrap_or(pname.len());
                let name = String::from_utf16_lossy(&pname[..end]);
                out.push(AudioInputDevice { id, name });
            }
        }
        out
    }
}

pub fn mic_available() -> bool {
    // SAFETY: pure query.
    unsafe { waveInGetNumDevs() > 0 }
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicTestReport {
    pub ok: bool,
    pub device_name: String,
    pub peak: f64,
    pub bytes: usize,
    pub error: Option<String>,
}

/// Briefly opens the chosen microphone for `duration_ms` to verify Windows
/// audio capture and stream live RMS levels without sending anything over the network.
pub fn test_input_device(
    device_id: Option<u32>,
    duration_ms: u64,
    mut on_level: impl FnMut(f64),
) -> MicTestReport {
    let device_name = match device_id {
        None => "System Default".into(),
        Some(id) => list_input_devices()
            .into_iter()
            .find(|d| d.id == id)
            .map(|d| d.name)
            .unwrap_or_else(|| format!("Device #{id}")),
    };
    let (capture, rx) = match MicCapture::start(device_id) {
        Ok(pair) => pair,
        Err(e) => {
            return MicTestReport {
                ok: false,
                device_name,
                peak: 0.0,
                bytes: 0,
                error: Some(e),
            };
        }
    };
    let deadline = std::time::Instant::now() + Duration::from_millis(duration_ms.clamp(300, 4000));
    let mut peak = 0.0f64;
    let mut total_bytes = 0usize;
    while std::time::Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(80)) {
            Ok(chunk) => {
                total_bytes += chunk.pcm16.len();
                if chunk.level > peak {
                    peak = chunk.level;
                }
                on_level(chunk.level);
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    drop(capture);
    MicTestReport {
        ok: total_bytes > 0,
        device_name,
        peak,
        bytes: total_bytes,
        error: if total_bytes == 0 {
            Some("Microphone opened, but no audio frames were received.".into())
        } else {
            None
        },
    }
}

/// Probe listed Windows input devices briefly and pick the best live microphone
/// (`bytes > 0`), preferring non-virtual hardware mics and higher signal level.
pub fn find_working_input_device() -> Option<u32> {
    let devs = list_input_devices();
    let mut best: Option<(i32, u32)> = None;
    for d in devs {
        let rep = test_input_device(Some(d.id), 350, |_| {});
        if !rep.ok || rep.bytes == 0 {
            continue;
        }
        let lower = d.name.to_ascii_lowercase();
        let is_virtual = lower.contains("iriun")
            || lower.contains("virtual")
            || lower.contains("stereo mix")
            || lower.contains("mapper");
        let mut score = if is_virtual { 10 } else { 100 };
        if rep.peak > 0.001 {
            score += 50 + (rep.peak * 100.0) as i32;
        }
        if best.is_none_or(|(bs, _)| score > bs) {
            best = Some((score, d.id));
        }
    }
    best.map(|(_, id)| id)
}

pub struct AudioChunkEvent {
    pub pcm16: Vec<u8>,
    pub level: f64,
}

/// Live microphone streamer. Opens the Windows audio input device ONLY while running.
pub struct MicCapture {
    stop: Arc<AtomicBool>,
    event: isize,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl MicCapture {
    pub fn start(device_id: Option<u32>) -> Result<(Self, Receiver<AudioChunkEvent>), String> {
        if !mic_available() {
            return Err("No microphone device detected on this PC.".into());
        }
        let (tx, rx) = channel();
        let stop = Arc::new(AtomicBool::new(false));
        let stop_flag = Arc::clone(&stop);

        // SAFETY: manual-reset=false, initial=false event for waveIn buffer notifications.
        let event = unsafe { CreateEventW(None, false, false, None) }
            .map_err(|e| format!("audio event: {e}"))?;
        let event_raw = event.0 as isize;

        let (ready_tx, ready_rx) = channel::<Result<(), String>>();
        let thread = std::thread::Builder::new()
            .name("freeup-mic".into())
            .spawn(move || {
                run_mic_loop(device_id, HANDLE(event_raw as *mut c_void), stop_flag, tx, ready_tx);
            })
            .map_err(|e| format!("spawn mic thread: {e}"))?;

        match ready_rx.recv_timeout(Duration::from_secs(3)) {
            Ok(Ok(())) => Ok((
                MicCapture {
                    stop,
                    event: event_raw,
                    thread: Some(thread),
                },
                rx,
            )),
            Ok(Err(e)) => {
                stop.store(true, Ordering::SeqCst);
                let _ = thread.join();
                unsafe {
                    let _ = CloseHandle(HANDLE(event_raw as *mut c_void));
                }
                Err(e)
            }
            Err(_) => {
                stop.store(true, Ordering::SeqCst);
                unsafe {
                    let _ = SetEvent(HANDLE(event_raw as *mut c_void));
                    let _ = CloseHandle(HANDLE(event_raw as *mut c_void));
                }
                Err("Microphone initialization timed out.".into())
            }
        }
    }
}

impl Drop for MicCapture {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        unsafe {
            let _ = SetEvent(HANDLE(self.event as *mut c_void));
        }
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
        unsafe {
            let _ = CloseHandle(HANDLE(self.event as *mut c_void));
        }
    }
}

fn run_mic_loop(
    device_id: Option<u32>,
    event: HANDLE,
    stop: Arc<AtomicBool>,
    tx: Sender<AudioChunkEvent>,
    ready: Sender<Result<(), String>>,
) {
    let dev = device_id.unwrap_or(WAVE_MAPPER);
    let mut hwi = HWAVEIN::default();
    let mut active_rate = SAMPLE_RATE;
    let mut last_res = 0u32;
    let mut opened = false;

    // Try 24 kHz mapped -> 24 kHz raw -> 16 kHz -> 48 kHz -> 44.1 kHz (resampling cleanly to 24 kHz)
    let attempts = [
        (SAMPLE_RATE, CALLBACK_EVENT | WAVE_MAPPED),
        (SAMPLE_RATE, CALLBACK_EVENT),
        (16_000, CALLBACK_EVENT | WAVE_MAPPED),
        (48_000, CALLBACK_EVENT | WAVE_MAPPED),
        (44_100, CALLBACK_EVENT | WAVE_MAPPED),
        (16_000, CALLBACK_EVENT),
    ];
    for (rate, flags) in attempts {
        let fmt = pcm_format_for(rate);
        // SAFETY: opening waveIn device with CALLBACK_EVENT.
        let res = unsafe {
            waveInOpen(
                Some(&mut hwi),
                dev,
                &fmt,
                Some(event.0 as usize),
                Some(0),
                flags,
            )
        };
        if res == 0 {
            active_rate = rate;
            opened = true;
            break;
        }
        last_res = res;
    }
    if !opened {
        let _ = ready.send(Err(format!(
            "Could not open microphone (waveInOpen error {last_res}). Try selecting another microphone in Settings."
        )));
        return;
    }

    let buf_bytes = ((active_rate as usize) * 40 / 1000) * 2;
    const NUM_BUFS: usize = 4;
    let mut bufs: Vec<Box<[u8]>> = (0..NUM_BUFS)
        .map(|_| vec![0u8; buf_bytes].into_boxed_slice())
        .collect();
    let mut hdrs: Vec<Box<WAVEHDR>> = bufs
        .iter_mut()
        .map(|b| {
            Box::new(WAVEHDR {
                lpData: windows::core::PSTR(b.as_mut_ptr()),
                dwBufferLength: buf_bytes as u32,
                ..Default::default()
            })
        })
        .collect();

    unsafe {
        for hdr in &mut hdrs {
            let _ = waveInPrepareHeader(hwi, &mut **hdr, size_of::<WAVEHDR>() as u32);
            let _ = waveInAddBuffer(hwi, &mut **hdr, size_of::<WAVEHDR>() as u32);
        }
        let start_res = waveInStart(hwi);
        if start_res != 0 {
            let _ = waveInClose(hwi);
            let _ = ready.send(Err(format!("waveInStart failed ({start_res}).")));
            return;
        }
    }
    let _ = ready.send(Ok(()));

    while !stop.load(Ordering::SeqCst) {
        // SAFETY: waiting on waveIn buffer notification event.
        let wait = unsafe { WaitForSingleObject(event, 100) };
        if stop.load(Ordering::SeqCst) {
            break;
        }
        if wait == WAIT_OBJECT_0 {
            unsafe {
                let _ = ResetEvent(event);
            }
        }
        for (idx, hdr) in hdrs.iter_mut().enumerate() {
            if hdr.dwFlags & WHDR_DONE != 0 {
                let recorded = hdr.dwBytesRecorded as usize;
                if recorded > 0 && recorded <= bufs[idx].len() {
                    let pcm16 = resample_to_24k(&bufs[idx][..recorded], active_rate);
                    let level = rms_level(&pcm16);
                    if tx.send(AudioChunkEvent { pcm16, level }).is_err() {
                        stop.store(true, Ordering::SeqCst);
                        break;
                    }
                }
                if !stop.load(Ordering::SeqCst) {
                    hdr.dwFlags &= !WHDR_DONE;
                    hdr.dwBytesRecorded = 0;
                    unsafe {
                        let _ = waveInAddBuffer(hwi, &mut **hdr, size_of::<WAVEHDR>() as u32);
                    }
                }
            }
        }
    }

    unsafe {
        let _ = waveInStop(hwi);
        let _ = waveInReset(hwi);
        for hdr in &mut hdrs {
            let _ = waveInUnprepareHeader(hwi, &mut **hdr, size_of::<WAVEHDR>() as u32);
        }
        let _ = waveInClose(hwi);
    }
}

/// Asynchronous 24 kHz mono PCM16 audio playback for Live mode agent voice (`MediaKind::VoiceOut`).
pub struct AudioPlayer {
    queue: Arc<Mutex<VecDeque<Vec<u8>>>>,
    stop: Arc<AtomicBool>,
    wake: isize,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl AudioPlayer {
    pub fn start() -> Result<Self, String> {
        let queue = Arc::new(Mutex::new(VecDeque::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let event = unsafe { CreateEventW(None, false, false, None) }
            .map_err(|e| format!("audio out event: {e}"))?;
        let wake = event.0 as isize;
        let q = Arc::clone(&queue);
        let s = Arc::clone(&stop);
        let thread = std::thread::Builder::new()
            .name("freeup-speaker".into())
            .spawn(move || {
                run_player_loop(HANDLE(wake as *mut c_void), q, s);
            })
            .map_err(|e| format!("spawn player thread: {e}"))?;
        Ok(AudioPlayer {
            queue,
            stop,
            wake,
            thread: Some(thread),
        })
    }

    pub fn push(&self, pcm16: Vec<u8>) {
        if pcm16.is_empty() {
            return;
        }
        if let Ok(mut q) = self.queue.lock() {
            q.push_back(pcm16);
        }
        unsafe {
            let _ = SetEvent(HANDLE(self.wake as *mut c_void));
        }
    }

    pub fn clear(&self) {
        if let Ok(mut q) = self.queue.lock() {
            q.clear();
        }
    }
}

impl Drop for AudioPlayer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        unsafe {
            let _ = SetEvent(HANDLE(self.wake as *mut c_void));
        }
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
        unsafe {
            let _ = CloseHandle(HANDLE(self.wake as *mut c_void));
        }
    }
}

struct InFlightOut {
    _buf: Box<[u8]>,
    hdr: Box<WAVEHDR>,
}

fn run_player_loop(wake: HANDLE, queue: Arc<Mutex<VecDeque<Vec<u8>>>>, stop: Arc<AtomicBool>) {
    let fmt = pcm_format();
    let mut hwo = HWAVEOUT::default();
    if unsafe { waveOutOpen(Some(&mut hwo), WAVE_MAPPER, &fmt, Some(0), Some(0), Default::default()) } != 0 {
        return;
    }
    let mut in_flight: Vec<InFlightOut> = Vec::new();
    while !stop.load(Ordering::SeqCst) {
        unsafe {
            let _ = WaitForSingleObject(wake, 40);
        }
        if stop.load(Ordering::SeqCst) {
            break;
        }
        // Reclaim finished buffers
        in_flight.retain_mut(|item| {
            if item.hdr.dwFlags & WHDR_DONE != 0 {
                unsafe {
                    let _ = waveOutUnprepareHeader(hwo, &mut *item.hdr, size_of::<WAVEHDR>() as u32);
                }
                false
            } else {
                true
            }
        });
        loop {
            let next = queue.lock().ok().and_then(|mut q| q.pop_front());
            let Some(pcm) = next else { break };
            let mut buf = pcm.into_boxed_slice();
            let mut hdr = Box::new(WAVEHDR {
                lpData: windows::core::PSTR(buf.as_mut_ptr()),
                dwBufferLength: buf.len() as u32,
                ..Default::default()
            });
            unsafe {
                if waveOutPrepareHeader(hwo, &mut *hdr, size_of::<WAVEHDR>() as u32) == 0
                    && waveOutWrite(hwo, &mut *hdr, size_of::<WAVEHDR>() as u32) == 0
                {
                    in_flight.push(InFlightOut { _buf: buf, hdr });
                }
            }
        }
    }
    unsafe {
        let _ = waveOutReset(hwo);
        for item in &mut in_flight {
            let _ = waveOutUnprepareHeader(hwo, &mut *item.hdr, size_of::<WAVEHDR>() as u32);
        }
        let _ = waveOutClose(hwo);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "uses real Windows audio hardware on the local machine"]
    fn probe_real_windows_mics() {
        let devs = list_input_devices();
        println!("WinMM input devices: {}", devs.len());
        for d in &devs {
            let rep = test_input_device(Some(d.id), 600, |_| {});
            println!(
                "  id={} name={:?} -> ok={} bytes={} peak={:.4} err={:?}",
                d.id, d.name, rep.ok, rep.bytes, rep.peak, rep.error
            );
        }
        let def = test_input_device(None, 600, |_| {});
        println!(
            "  default (WAVE_MAPPER) -> ok={} bytes={} peak={:.4} err={:?}",
            def.ok, def.bytes, def.peak, def.error
        );
    }
}
