//! Windows desktop utilities: display capture exclusion, non-activating
//! floating windows, running app discovery, elevation readiness, and local TTS.

use std::collections::BTreeMap;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use freeup_client_core::protocol::DisplayInfo;
use serde::Serialize;
use windows::Graphics::Capture::GraphicsCaptureSession;
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND};
use windows::Win32::Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetWindowLongPtrW, GetWindowTextW, SetWindowDisplayAffinity, SetWindowLongPtrW,
    WDA_EXCLUDEFROMCAPTURE, WDA_NONE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

use super::{capture, probe};
use crate::winlist;

#[derive(Debug, Clone, Serialize)]
pub struct RunningApp {
    pub exe: String,
    pub title: String,
    pub pid: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct SystemReadiness {
    pub capture_supported: bool,
    pub uia_available: bool,
    pub elevated: bool,
    pub displays: Vec<DisplayInfo>,
    pub notes: Vec<String>,
}

/// Exclude or include a window (e.g. FreeUp HUD or Orbital Overlay) from
/// Windows.Graphics.Capture frames so the model only sees it if opted in.
pub fn set_exclude_from_capture(hwnd: isize, exclude: bool) -> Result<(), String> {
    if hwnd == 0 {
        return Ok(());
    }
    let affinity = if exclude { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
    // SAFETY: valid HWND passed from the window host.
    unsafe { SetWindowDisplayAffinity(HWND(hwnd as *mut _), affinity) }
        .map_err(|e| format!("SetWindowDisplayAffinity: {e}"))
}

/// Make a floating window (Confirmation Pill / Companion Overlay) non-activating
/// and hidden from Alt+Tab so it never steals focus from the user's target app.
pub fn make_non_activating(hwnd: isize) -> Result<(), String> {
    if hwnd == 0 {
        return Ok(());
    }
    let h = HWND(hwnd as *mut _);
    // SAFETY: updating extended window style bits on our own window.
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
        let next = ex | (WS_EX_NOACTIVATE.0 as isize) | (WS_EX_TOOLWINDOW.0 as isize);
        SetWindowLongPtrW(h, GWL_EXSTYLE, next);
    }
    Ok(())
}

fn window_title(h: HWND) -> String {
    let mut buf = [0u16; 256];
    // SAFETY: reading window title into stack buffer.
    let n = unsafe { GetWindowTextW(h, &mut buf) };
    if n <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..n as usize]).trim().to_string()
}

/// Visible, uncloaked running apps for the Private mode & Per-app Notes pickers.
pub fn running_apps() -> Vec<RunningApp> {
    let own_pid = std::process::id();
    let mut by_exe: BTreeMap<String, RunningApp> = BTreeMap::new();
    for raw in probe::raw_windows() {
        if !raw.on_screen() {
            continue;
        }
        let (pid, _) = winlist::owner(&raw);
        if pid == 0 || pid == own_pid {
            continue;
        }
        let Some(path) = probe::image_path(pid) else {
            continue;
        };
        let file = path.rsplit(['\\', '/']).next().unwrap_or(&path);
        let stem = file
            .strip_suffix(".exe")
            .or_else(|| file.strip_suffix(".EXE"))
            .unwrap_or(file);
        if stem.is_empty() || stem.eq_ignore_ascii_case("ApplicationFrameHost") {
            continue;
        }
        let title = window_title(probe::hwnd(raw.hwnd));
        let key = stem.to_ascii_lowercase();
        by_exe.entry(key).or_insert(RunningApp {
            exe: stem.to_string(),
            title: if title.is_empty() { stem.to_string() } else { title },
            pid,
        });
    }
    by_exe.into_values().collect()
}

pub fn is_elevated() -> bool {
    // SAFETY: querying current process token elevation status.
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut elev = TOKEN_ELEVATION::default();
        let mut len = 0u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut elev as *mut _ as *mut _),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && elev.TokenIsElevated != 0
    }
}

pub fn system_readiness() -> SystemReadiness {
    let capture_supported = GraphicsCaptureSession::IsSupported().unwrap_or(false);
    let elevated = is_elevated();
    let displays = capture::WinCapture::new(None)
        .map(|c| {
            use freeup_client_core::backend::Capture;
            c.displays()
        })
        .unwrap_or_default();
    let mut notes = Vec::new();
    if !capture_supported {
        notes.push("Windows.Graphics.Capture requires Windows 10 1903 or later.".into());
    }
    if !elevated {
        notes.push(
            "Running as standard user: Esc twice and input hooks cannot intercept elevated (Admin) windows while they have focus."
                .into(),
        );
    }
    SystemReadiness {
        capture_supported,
        uia_available: true,
        elevated,
        displays,
        notes,
    }
}

static TTS_CHILD: Mutex<Option<Child>> = Mutex::new(None);

pub fn stop_speaking() {
    if let Ok(mut guard) = TTS_CHILD.lock()
        && let Some(mut child) = guard.take()
    {
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Speak a reply locally on Windows via built-in System.Speech (no network, no API key).
/// Text passes strictly through an environment variable, never command interpolation.
pub fn speak_local(text: &str, rate: f64) {
    let clean = text.trim();
    if clean.is_empty() {
        return;
    }
    stop_speaking();
    // Map FreeUp rate (0.5..2.0, default 1.0) to SAPI rate (-10..10, default 0..1)
    let sapi_rate = ((rate - 1.0) * 6.0).round().clamp(-8.0, 8.0) as i32;
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let script = "Add-Type -AssemblyName System.Speech; \
        $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; \
        $s.Rate = [int]$env:FREEUP_TTS_RATE; \
        $s.Speak($env:FREEUP_TTS_TEXT)";
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("FREEUP_TTS_TEXT", clean)
        .env("FREEUP_TTS_RATE", sapi_rate.to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    if let Ok(child) = cmd.spawn()
        && let Ok(mut guard) = TTS_CHILD.lock()
    {
        *guard = Some(child);
    }
}
