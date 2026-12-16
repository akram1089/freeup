//! Windows target launcher for `open "App"`, `open "Downloads"`, `open "https://..."`,
//! and `open "mailto:..."`. Strictly respects Private mode and Background focus rules.

use std::path::PathBuf;

use freeup_client_core::protocol::Mode;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{
    FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, FOLDERID_Music, FOLDERID_Pictures, FOLDERID_Profile,
    FOLDERID_Videos, KF_FLAG_DEFAULT, SHGetKnownFolderPath, ShellExecuteW,
};
use windows::Win32::UI::WindowsAndMessaging::{SW_SHOWNORMAL, SW_SHOWNOACTIVATE};
use windows::core::{GUID, PCWSTR};

const BROWSERS: &[&str] = &["msedge", "chrome", "firefox", "brave", "opera", "vivaldi", "arc"];

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn known_folder(id: &GUID) -> Option<PathBuf> {
    // SAFETY: SHGetKnownFolderPath allocates a buffer freed with CoTaskMemFree.
    unsafe {
        let ptr = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let path = ptr.to_string().ok().map(PathBuf::from);
        CoTaskMemFree(Some(ptr.0 as *const _));
        path
    }
}

fn resolve_folder(name: &str) -> Option<PathBuf> {
    let guid = match name.trim().to_ascii_lowercase().as_str() {
        "downloads" | "downloads folder" => &FOLDERID_Downloads,
        "documents" | "documents folder" => &FOLDERID_Documents,
        "desktop" | "desktop folder" => &FOLDERID_Desktop,
        "pictures" | "pictures folder" => &FOLDERID_Pictures,
        "videos" | "videos folder" => &FOLDERID_Videos,
        "music" | "music folder" => &FOLDERID_Music,
        "home" | "profile" | "user" => &FOLDERID_Profile,
        _ => return None,
    };
    known_folder(guid)
}

fn resolve_app_alias(name: &str) -> Option<&'static str> {
    match name.trim().to_ascii_lowercase().trim_end_matches(".exe") {
        "notepad" => Some("notepad.exe"),
        "calculator" | "calc" => Some("calc.exe"),
        "paint" | "mspaint" => Some("mspaint.exe"),
        "explorer" | "file explorer" | "files" => Some("explorer.exe"),
        "terminal" | "windows terminal" | "wt" => Some("wt.exe"),
        "cmd" | "command prompt" => Some("cmd.exe"),
        "powershell" | "windows powershell" => Some("powershell.exe"),
        "edge" | "microsoft edge" | "msedge" => Some("msedge.exe"),
        "chrome" | "google chrome" => Some("chrome.exe"),
        "firefox" | "mozilla firefox" => Some("firefox.exe"),
        "brave" | "brave browser" => Some("brave.exe"),
        "vscode" | "vs code" | "visual studio code" | "code" => Some("code.exe"),
        "task manager" | "taskmgr" => Some("taskmgr.exe"),
        "snipping tool" | "snippingtool" => Some("snippingtool.exe"),
        _ => None,
    }
}

fn is_url_scheme(target: &str) -> Option<&str> {
    let idx = target.find(':')?;
    let scheme = &target[..idx];
    if !scheme.is_empty()
        && scheme.chars().next()?.is_ascii_alphabetic()
        && scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
    {
        Some(scheme)
    } else {
        None
    }
}

fn shell_open(target: &str, mode: Mode) -> Result<&'static str, String> {
    let verb = wide("open");
    let file = wide(target);
    let show = if mode == Mode::Background {
        SW_SHOWNOACTIVATE
    } else {
        SW_SHOWNORMAL
    };
    // SAFETY: NUL-terminated UTF-16 strings passed to ShellExecuteW.
    let res = unsafe {
        ShellExecuteW(
            Some(HWND::default()),
            PCWSTR(verb.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            show,
        )
    };
    if (res.0 as isize) <= 32 {
        return Err(format!("open: Windows could not open {target:?}"));
    }
    Ok("hid-events")
}

pub fn open_target(target: &str, mode: Mode, private_app: Option<&str>) -> Result<&'static str, String> {
    let trimmed = target.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
        return Err("bad_command: invalid open target".into());
    }
    if let Some(scheme) = is_url_scheme(trimmed) {
        let lower = scheme.to_ascii_lowercase();
        if !matches!(lower.as_str(), "http" | "https" | "mailto") {
            return Err("open_scheme_refused: use an HTTP/HTTPS link or mailto draft".into());
        }
        if trimmed.chars().any(|c| c.is_whitespace() || matches!(c, '"' | '<' | '>' | '\\')) {
            return Err("open_invalid_url: invalid URL characters".into());
        }
        if let Some(priv_app) = private_app {
            if lower == "mailto" {
                return Err("off_target_app".into());
            }
            let stem = priv_app.trim().to_ascii_lowercase();
            let stem = stem.strip_suffix(".exe").unwrap_or(&stem);
            if !BROWSERS.contains(&stem) {
                return Err("off_target_app".into());
            }
        }
        return shell_open(trimmed, mode);
    }
    if let Some(priv_app) = private_app {
        let a = trimmed.to_ascii_lowercase();
        let a = a.strip_suffix(".exe").unwrap_or(&a);
        let b = priv_app.trim().to_ascii_lowercase();
        let b = b.strip_suffix(".exe").unwrap_or(&b);
        if a != b {
            return Err("off_target_app".into());
        }
    }
    if let Some(folder) = resolve_folder(trimmed) {
        return shell_open(&folder.to_string_lossy(), mode);
    }
    if let Some(exe) = resolve_app_alias(trimmed) {
        return shell_open(exe, mode);
    }
    // Search Start Menu shortcuts for exact stem match
    let mut roots = Vec::new();
    if let Ok(pd) = std::env::var("ProgramData") {
        roots.push(PathBuf::from(pd).join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    if let Ok(ad) = std::env::var("APPDATA") {
        roots.push(PathBuf::from(ad).join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    let want = trimmed.to_ascii_lowercase();
    let want = want.strip_suffix(".exe").unwrap_or(&want);
    for root in roots {
        if let Some(found) = find_lnk(&root, want, 3) {
            return shell_open(&found.to_string_lossy(), mode);
        }
    }
    // Fall back to direct exe name if simple safe identifier
    if trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
    {
        return shell_open(trimmed, mode);
    }
    Err(format!("open: unknown app or folder {trimmed:?}"))
}

fn find_lnk(dir: &PathBuf, want_lower: &str, depth: usize) -> Option<PathBuf> {
    if depth == 0 {
        return None;
    }
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if let Some(found) = find_lnk(&p, want_lower, depth - 1) {
                return Some(found);
            }
        } else if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk"))
            && let Some(stem) = p.file_stem().and_then(|s| s.to_str())
            && stem.eq_ignore_ascii_case(want_lower)
        {
            return Some(p);
        }
    }
    None
}
