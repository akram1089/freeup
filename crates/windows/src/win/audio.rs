//! Windows microphone capture & voice output at 24 kHz mono 16-bit PCM (little-endian).
//!
//! Capture prefers **Native Windows WASAPI (`IAudioClient` / `IAudioCaptureClient`)**
//! so all modern USB studio mics, multi-channel laptop arrays, virtual audio cables,
//! 32-bit float / 48-96 kHz interfaces, and Bluetooth Hands-Free headsets work at full
//! quality with untruncated names — falling back automatically to WinMM (`waveIn`)
//! for legacy MME-only drivers. Voice playback uses WinMM (`waveOut`) via the OS mixer.

use std::collections::VecDeque;
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use windows::Win32::Foundation::{CloseHandle, HANDLE, PROPERTYKEY, S_FALSE, S_OK, WAIT_OBJECT_0};
use windows::Win32::Media::Audio::{
    AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
    CALLBACK_EVENT, DEVICE_STATE_ACTIVE, HWAVEIN, HWAVEOUT, IAudioCaptureClient, IAudioClient,
    IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, WAVE_MAPPER, WAVE_MAPPED, WAVEFORMATEX,
    WAVEFORMATEXTENSIBLE, WAVEHDR, WAVEINCAPSW, WHDR_DONE, eCapture, eConsole, waveInAddBuffer,
    waveInClose, waveInGetDevCapsW, waveInGetNumDevs, waveInOpen, waveInPrepareHeader, waveInReset,
    waveInStart, waveInStop, waveInUnprepareHeader, waveOutClose, waveOutOpen,
    waveOutPrepareHeader, waveOutReset, waveOutUnprepareHeader, waveOutWrite,
};
use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PropVariantToBSTR};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
    CoUninitialize, STGM_READ,
};
use windows::Win32::System::Threading::{CreateEventW, ResetEvent, SetEvent, WaitForSingleObject};
use windows::core::GUID;

pub const SAMPLE_RATE: u32 = 24_000;
pub const CHANNELS: u16 = 1;
pub const BITS_PER_SAMPLE: u16 = 16;
pub const CHUNK_SAMPLES: usize = 960; // 40 ms at 24 kHz
pub const CHUNK_BYTES: usize = CHUNK_SAMPLES * 2;
const WAVE_FORMAT_PCM: u16 = 1;
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;

const PKEY_DEVICE_FRIENDLY_NAME: PROPERTYKEY = PROPERTYKEY {
    fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0),
    pid: 14,
};
const KSDATAFORMAT_SUBTYPE_IEEE_FLOAT: GUID =
    GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);
const KSDATAFORMAT_SUBTYPE_PCM: GUID = GUID::from_u128(0x00000001_0000_0010_8000_00aa00389b71);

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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SampleEncoding {
    Float32,
    Int16,
    Int24,
    Int32,
}

#[derive(Debug, Clone, Copy)]
struct CaptureFormat {
    rate: u32,
    channels: usize,
    block_align: usize,
    encoding: SampleEncoding,
}

/// Mix multi-channel WASAPI/PCM frames to mono `f32` (-1.0..=1.0) and resample to 24 kHz `i16`.
fn mix_and_resample_to_24k(raw: &[u8], frames: usize, fmt: CaptureFormat) -> Vec<i16> {
    if frames == 0 || fmt.channels == 0 || fmt.block_align == 0 {
        return Vec::new();
    }
    let avail_frames = frames.min(raw.len() / fmt.block_align);
    if avail_frames == 0 {
        return Vec::new();
    }
    let mut mono = Vec::with_capacity(avail_frames);
    let ch_f = fmt.channels as f32;
    for f in 0..avail_frames {
        let base = f * fmt.block_align;
        let mut sum = 0.0f32;
        for c in 0..fmt.channels {
            let sample_val = match fmt.encoding {
                SampleEncoding::Float32 => {
                    let off = base + c * 4;
                    if off + 4 <= raw.len() {
                        f32::from_le_bytes([raw[off], raw[off + 1], raw[off + 2], raw[off + 3]])
                    } else {
                        0.0
                    }
                }
                SampleEncoding::Int16 => {
                    let off = base + c * 2;
                    if off + 2 <= raw.len() {
                        i16::from_le_bytes([raw[off], raw[off + 1]]) as f32 / 32768.0
                    } else {
                        0.0
                    }
                }
                SampleEncoding::Int24 => {
                    let off = base + c * 3;
                    if off + 3 <= raw.len() {
                        let s = ((raw[off] as i32) << 8)
                            | ((raw[off + 1] as i32) << 16)
                            | ((raw[off + 2] as i32) << 24);
                        (s >> 8) as f32 / 8_388_608.0
                    } else {
                        0.0
                    }
                }
                SampleEncoding::Int32 => {
                    let off = base + c * 4;
                    if off + 4 <= raw.len() {
                        i32::from_le_bytes([raw[off], raw[off + 1], raw[off + 2], raw[off + 3]])
                            as f32
                            / 2_147_483_648.0
                    } else {
                        0.0
                    }
                }
            };
            sum += sample_val;
        }
        mono.push((sum / ch_f).clamp(-1.0, 1.0));
    }

    if fmt.rate == SAMPLE_RATE {
        return mono
            .into_iter()
            .map(|v| (v * 32767.0).round().clamp(-32768.0, 32767.0) as i16)
            .collect();
    }

    let out_len = ((mono.len() as u64 * SAMPLE_RATE as u64) / fmt.rate.max(1) as u64).max(1) as usize;
    let max_idx = mono.len() - 1;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let pos = (i as f64) * (mono.len() as f64) / (out_len as f64);
        let idx = (pos.floor() as usize).min(max_idx);
        let next = (idx + 1).min(max_idx);
        let frac = (pos - idx as f64) as f32;
        let v = mono[idx] * (1.0 - frac) + mono[next] * frac;
        out.push((v * 32767.0).round().clamp(-32768.0, 32767.0) as i16);
    }
    out
}

/// Linear-interpolation resample from `src_rate` mono i16 LE to 24 kHz mono i16 LE.
fn resample_to_24k(pcm_le: &[u8], src_rate: u32) -> Vec<u8> {
    if src_rate == SAMPLE_RATE || pcm_le.len() < 4 {
        return pcm_le.to_vec();
    }
    let fmt = CaptureFormat {
        rate: src_rate,
        channels: 1,
        block_align: 2,
        encoding: SampleEncoding::Int16,
    };
    let samples = mix_and_resample_to_24k(pcm_le, pcm_le.len() / 2, fmt);
    let mut out = Vec::with_capacity(samples.len() * 2);
    for s in samples {
        out.extend_from_slice(&s.to_le_bytes());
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

struct ComScope(bool);

impl ComScope {
    fn enter() -> Self {
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        Self(hr == S_OK || hr == S_FALSE)
    }
}

impl Drop for ComScope {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

fn wasapi_device_name(dev: &IMMDevice) -> String {
    unsafe {
        let Ok(store) = dev.OpenPropertyStore(STGM_READ) else {
            return "Audio Input Device".into();
        };
        let Ok(mut pv) = store.GetValue(&PKEY_DEVICE_FRIENDLY_NAME) else {
            return "Audio Input Device".into();
        };
        let name = PropVariantToBSTR(&pv)
            .ok()
            .map(|b| b.to_string())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Audio Input Device".into());
        let _ = PropVariantClear(&mut pv);
        name
    }
}

fn list_wasapi_input_devices() -> Vec<AudioInputDevice> {
    let _com = ComScope::enter();
    unsafe {
        let Ok(en): Result<IMMDeviceEnumerator, _> = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) else {
            return Vec::new();
        };
        let Ok(col) = en.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE) else {
            return Vec::new();
        };
        let Ok(count) = col.GetCount() else {
            return Vec::new();
        };
        let mut out = Vec::with_capacity(count as usize);
        for id in 0..count {
            if let Ok(dev) = col.Item(id) {
                out.push(AudioInputDevice {
                    id,
                    name: wasapi_device_name(&dev),
                });
            }
        }
        out
    }
}

fn list_winmm_input_devices() -> Vec<AudioInputDevice> {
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

pub fn list_input_devices() -> Vec<AudioInputDevice> {
    let wasapi = list_wasapi_input_devices();
    if !wasapi.is_empty() {
        return wasapi;
    }
    list_winmm_input_devices()
}

pub fn mic_available() -> bool {
    !list_input_devices().is_empty() || unsafe { waveInGetNumDevs() > 0 }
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

        // SAFETY: manual-reset=false, initial=false event for WASAPI/WinMM notifications.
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

fn parse_wasapi_format(fmt: *const WAVEFORMATEX) -> Result<CaptureFormat, String> {
    if fmt.is_null() {
        return Err("null WAVEFORMATEX".into());
    }
    let wf = unsafe { &*fmt };
    let encoding = match wf.wFormatTag {
        WAVE_FORMAT_IEEE_FLOAT if wf.wBitsPerSample == 32 => SampleEncoding::Float32,
        WAVE_FORMAT_PCM => match wf.wBitsPerSample {
            16 => SampleEncoding::Int16,
            24 => SampleEncoding::Int24,
            32 => SampleEncoding::Int32,
            b => return Err(format!("unsupported PCM bit depth {b}")),
        },
        WAVE_FORMAT_EXTENSIBLE => {
            let ext = unsafe { &*(fmt as *const WAVEFORMATEXTENSIBLE) };
            let sub = ext.SubFormat;
            if sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT && wf.wBitsPerSample == 32 {
                SampleEncoding::Float32
            } else if sub == KSDATAFORMAT_SUBTYPE_PCM {
                match wf.wBitsPerSample {
                    16 => SampleEncoding::Int16,
                    24 => SampleEncoding::Int24,
                    32 => SampleEncoding::Int32,
                    b => return Err(format!("unsupported extensible PCM bit depth {b}")),
                }
            } else {
                return Err("unsupported WAVEFORMATEXTENSIBLE subformat".into());
            }
        }
        tag => return Err(format!("unsupported wave format tag 0x{tag:X}")),
    };
    Ok(CaptureFormat {
        rate: wf.nSamplesPerSec.max(1),
        channels: wf.nChannels.max(1) as usize,
        block_align: wf.nBlockAlign.max(1) as usize,
        encoding,
    })
}

fn try_wasapi_mic_loop(
    device_id: Option<u32>,
    event: HANDLE,
    stop: &Arc<AtomicBool>,
    tx: &Sender<AudioChunkEvent>,
    ready: &Sender<Result<(), String>>,
) -> Result<(), ()> {
    let _com = ComScope::enter();
    unsafe {
        let Ok(en): Result<IMMDeviceEnumerator, _> = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) else {
            return Err(());
        };
        let dev: IMMDevice = match device_id {
            None => en.GetDefaultAudioEndpoint(eCapture, eConsole).map_err(|_| ())?,
            Some(id) => {
                let col = en.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE).map_err(|_| ())?;
                col.Item(id).map_err(|_| ())?
            }
        };
        let client: IAudioClient = dev.Activate(CLSCTX_ALL, None).map_err(|_| ())?;
        let fmt_ptr = client.GetMixFormat().map_err(|_| ())?;
        let parsed = parse_wasapi_format(fmt_ptr);
        let Ok(fmt) = parsed else {
            CoTaskMemFree(Some(fmt_ptr as *const c_void));
            return Err(());
        };

        let mut use_event = true;
        if client
            .Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
                10_000_000,
                0,
                fmt_ptr,
                None,
            )
            .is_err()
        {
            use_event = false;
            if client
                .Initialize(AUDCLNT_SHAREMODE_SHARED, 0, 10_000_000, 0, fmt_ptr, None)
                .is_err()
            {
                CoTaskMemFree(Some(fmt_ptr as *const c_void));
                return Err(());
            }
        }
        CoTaskMemFree(Some(fmt_ptr as *const c_void));

        if use_event && client.SetEventHandle(event).is_err() {
            return Err(());
        }
        let capture: IAudioCaptureClient = client.GetService().map_err(|_| ())?;
        if client.Start().is_err() {
            return Err(());
        }

        let _ = ready.send(Ok(()));

        let mut pending_i16: Vec<i16> = Vec::with_capacity(CHUNK_SAMPLES * 2);
        while !stop.load(Ordering::SeqCst) {
            if use_event {
                let w = WaitForSingleObject(event, 80);
                if w == WAIT_OBJECT_0 {
                    let _ = ResetEvent(event);
                }
            } else {
                std::thread::sleep(Duration::from_millis(20));
            }
            if stop.load(Ordering::SeqCst) {
                break;
            }
            loop {
                let Ok(packet_frames) = capture.GetNextPacketSize() else {
                    break;
                };
                if packet_frames == 0 {
                    break;
                }
                let mut data_ptr = std::ptr::null_mut();
                let mut num_frames = 0u32;
                let mut flags = 0u32;
                if capture
                    .GetBuffer(&mut data_ptr, &mut num_frames, &mut flags, None, None)
                    .is_err()
                {
                    break;
                }
                if num_frames > 0 {
                    let silent = (flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)) != 0;
                    if silent || data_ptr.is_null() {
                        let zeros = ((num_frames as u64 * SAMPLE_RATE as u64) / fmt.rate as u64) as usize;
                        pending_i16.resize(pending_i16.len() + zeros.max(1), 0);
                    } else {
                        let byte_len = num_frames as usize * fmt.block_align;
                        let slice = std::slice::from_raw_parts(data_ptr, byte_len);
                        let resampled = mix_and_resample_to_24k(slice, num_frames as usize, fmt);
                        pending_i16.extend_from_slice(&resampled);
                    }
                }
                let _ = capture.ReleaseBuffer(num_frames);

                while pending_i16.len() >= CHUNK_SAMPLES {
                    let tail = pending_i16.split_off(CHUNK_SAMPLES);
                    let chunk = std::mem::replace(&mut pending_i16, tail);
                    let mut pcm16 = Vec::with_capacity(CHUNK_BYTES);
                    for s in chunk {
                        pcm16.extend_from_slice(&s.to_le_bytes());
                    }
                    let level = rms_level(&pcm16);
                    if tx.send(AudioChunkEvent { pcm16, level }).is_err() {
                        stop.store(true, Ordering::SeqCst);
                        break;
                    }
                }
            }
        }
        let _ = client.Stop();
    }
    Ok(())
}

fn run_mic_loop(
    device_id: Option<u32>,
    event: HANDLE,
    stop: Arc<AtomicBool>,
    tx: Sender<AudioChunkEvent>,
    ready: Sender<Result<(), String>>,
) {
    if try_wasapi_mic_loop(device_id, event, &stop, &tx, &ready).is_ok() {
        return;
    }

    // Fallback to WinMM (`waveInOpen`) if WASAPI cannot activate the chosen endpoint
    let dev = device_id.unwrap_or(WAVE_MAPPER);
    let mut hwi = HWAVEIN::default();
    let mut active_rate = SAMPLE_RATE;
    let mut last_res = 0u32;
    let mut opened = false;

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
            "Could not open microphone (error {last_res}). Try selecting another microphone in Settings."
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
            .name("freeup-audio-out".into())
            .spawn(move || {
                run_player_loop(HANDLE(wake as *mut c_void), q, s);
            })
            .map_err(|e| format!("spawn player: {e}"))?;
        Ok(Self {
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
    if unsafe { waveOutOpen(Some(&mut hwo), WAVE_MAPPER, &fmt, Some(0), Some(0), Default::default()) }
        != 0
    {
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
    fn converts_stereo_48k_float32_to_mono_24k_i16() {
        let fmt = CaptureFormat {
            rate: 48_000,
            channels: 2,
            block_align: 8,
            encoding: SampleEncoding::Float32,
        };
        let mut raw = Vec::new();
        for _ in 0..480 {
            raw.extend_from_slice(&0.5f32.to_le_bytes()); // L
            raw.extend_from_slice(&0.5f32.to_le_bytes()); // R
        }
        let out = mix_and_resample_to_24k(&raw, 480, fmt);
        assert_eq!(out.len(), 240);
        assert!((out[0] - 16384).abs() <= 2, "got {}", out[0]);
    }

    #[test]
    #[ignore = "uses real Windows audio hardware on the local machine"]
    fn probe_real_windows_mics() {
        let devs = list_input_devices();
        println!("Audio input devices: {}", devs.len());
        for d in &devs {
            let rep = test_input_device(Some(d.id), 600, |_| {});
            println!(
                "  id={} name={:?} -> ok={} bytes={} peak={:.4} err={:?}",
                d.id, d.name, rep.ok, rep.bytes, rep.peak, rep.error
            );
        }
        let def = test_input_device(None, 600, |_| {});
        println!(
            "  default -> ok={} bytes={} peak={:.4} err={:?}",
            def.ok, def.bytes, def.peak, def.error
        );
    }
}
