//! Windows target launcher for `open "App"`, `open "Downloads"`, `open "https://..."`,
//! and `open "mailto:..."`. Strictly respects Private mode and Background focus rules.

use std::path::{Path, PathBuf};

use freeup_client_core::protocol::Mode;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{
    FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, FOLDERID_Music, FOLDERID_Pictures,
    FOLDERID_Profile, FOLDERID_Videos, KF_FLAG_DEFAULT, SHGetKnownFolderPath, ShellExecuteW,
};
use windows::Win32::UI::WindowsAndMessaging::{SW_SHOWNORMAL, SW_SHOWNOACTIVATE};
use windows::core::{GUID, PCWSTR};

const BROWSERS: &[&str] = &["msedge", "chrome", "firefox", "brave", "opera", "vivaldi", "arc"];

const CONVERSATIONAL_SUFFIXES: &[&str] = &[
    " browser",
    " application",
    " app",
    " program",
    " software",
    " desktop",
    " client",
    " ide",
];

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

fn normalize_name(raw: &str) -> String {
    let collapsed = raw
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase();
    for ext in [".exe", ".lnk", ".app", ".appref-ms"] {
        if let Some(stripped) = collapsed.strip_suffix(ext) {
            return stripped.trim().to_string();
        }
    }
    collapsed
}

/// Ordered candidate queries: exact normalized target first, then stripped conversational prefixes/suffixes.
fn query_variants(raw: &str) -> Vec<String> {
    let norm = normalize_name(raw);
    if norm.is_empty() {
        return Vec::new();
    }
    let mut out = vec![norm.clone()];
    let mut cur = norm;
    for prefix in ["the ", "my "] {
        if let Some(rest) = cur.strip_prefix(prefix) {
            let trimmed = rest.trim().to_string();
            if !trimmed.is_empty() && !out.contains(&trimmed) {
                out.push(trimmed.clone());
                cur = trimmed;
            }
            break;
        }
    }
    loop {
        let mut changed = false;
        for suffix in CONVERSATIONAL_SUFFIXES {
            if let Some(rest) = cur.strip_suffix(suffix) {
                let trimmed = rest.trim().to_string();
                if !trimmed.is_empty() {
                    if !out.contains(&trimmed) {
                        out.push(trimmed.clone());
                    }
                    cur = trimmed;
                    changed = true;
                    break;
                }
            }
        }
        if !changed {
            break;
        }
    }
    out
}

fn resolve_app_alias(name_norm: &str) -> Option<&'static str> {
    match name_norm {
        "notepad" => Some("notepad.exe"),
        "calculator" | "calc" => Some("calc.exe"),
        "paint" | "mspaint" => Some("mspaint.exe"),
        "explorer" | "file explorer" | "files" | "this pc" => Some("explorer.exe"),
        "terminal" | "windows terminal" | "wt" => Some("wt.exe"),
        "cmd" | "command prompt" => Some("cmd.exe"),
        "powershell" | "windows powershell" => Some("powershell.exe"),
        "edge" | "microsoft edge" | "msedge" => Some("msedge.exe"),
        "chrome" | "google chrome" => Some("chrome.exe"),
        "firefox" | "mozilla firefox" => Some("firefox.exe"),
        "brave" | "brave browser" => Some("brave.exe"),
        "opera" => Some("opera.exe"),
        "vivaldi" => Some("vivaldi.exe"),
        "arc" => Some("arc.exe"),
        "vscode" | "vs code" | "visual studio code" | "code" => Some("code.exe"),
        "cursor" => Some("cursor.exe"),
        "notepad++" => Some("notepad++.exe"),
        "vlc" | "vlc media player" => Some("vlc.exe"),
        "spotify" => Some("spotify.exe"),
        "discord" => Some("discord.exe"),
        "slack" => Some("slack.exe"),
        "zoom" | "zoom workplace" => Some("zoom.exe"),
        "teams" | "microsoft teams" => Some("ms-teams.exe"),
        "obs" | "obs studio" => Some("obs64.exe"),
        "word" | "microsoft word" => Some("winword.exe"),
        "excel" | "microsoft excel" => Some("excel.exe"),
        "powerpoint" | "microsoft powerpoint" => Some("powerpnt.exe"),
        "outlook" | "microsoft outlook" => Some("outlook.exe"),
        "onenote" | "microsoft onenote" => Some("onenote.exe"),
        "task manager" | "taskmgr" => Some("taskmgr.exe"),
        "snipping tool" | "snippingtool" => Some("snippingtool.exe"),
        "settings" | "windows settings" | "system settings" => Some("ms-settings:"),
        "control panel" | "control" => Some("control.exe"),
        "registry editor" | "regedit" => Some("regedit.exe"),
        "device manager" => Some("devmgmt.msc"),
        "disk management" => Some("diskmgmt.msc"),
        "services" => Some("services.msc"),
        "resource monitor" => Some("resmon.exe"),
        "magnifier" => Some("magnify.exe"),
        "character map" | "charmap" => Some("charmap.exe"),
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

fn matches_private_app(target: &str, private_app: &str) -> bool {
    let bound = normalize_name(private_app);
    let bound_alias = resolve_app_alias(&bound).map(normalize_name);
    for v in query_variants(target) {
        if v == bound || bound_alias.as_deref() == Some(v.as_str()) {
            return true;
        }
        if let Some(alias) = resolve_app_alias(&v) {
            let alias_norm = normalize_name(alias);
            if alias_norm == bound || bound_alias.as_deref() == Some(alias_norm.as_str()) {
                return true;
            }
        }
    }
    false
}

fn score_shortcut_stem(stem_norm: &str, variants: &[String]) -> Option<i32> {
    let mut best: Option<i32> = None;
    let stem_words: Vec<&str> = stem_norm.split_whitespace().collect();
    for (idx, variant) in variants.iter().enumerate() {
        let base = if stem_norm == variant {
            100
        } else {
            let q_words: Vec<&str> = variant.split_whitespace().collect();
            if q_words.is_empty() || !q_words.iter().all(|qw| stem_words.contains(qw)) {
                continue;
            }
            // Prefer closer word counts (e.g. "Google Chrome" for "chrome" over "Chrome Remote Desktop").
            75 - ((stem_words.len().saturating_sub(q_words.len())) as i32 * 5).min(30)
        };
        let penalty_uninstall = if (stem_norm.starts_with("uninstall ")
            || stem_norm.contains(" uninstall")
            || stem_norm.ends_with(" website")
            || stem_norm.ends_with(" help")
            || stem_norm.ends_with(" manual")
            || stem_norm.contains(" reset "))
            && !variant.contains("uninstall")
            && !variant.contains("help")
            && !variant.contains("reset")
            && !variant.contains("website")
        {
            60
        } else {
            0
        };
        let score = base - (idx as i32 * 3) - penalty_uninstall;
        if best.is_none_or(|b| score > b) {
            best = Some(score);
        }
    }
    best
}

fn collect_shortcuts(dir: &Path, depth: usize, variants: &[String], best: &mut Option<(i32, PathBuf)>) {
    if depth == 0 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            collect_shortcuts(&p, depth - 1, variants, best);
        } else if p.extension().is_some_and(|e| {
            e.eq_ignore_ascii_case("lnk")
                || e.eq_ignore_ascii_case("url")
                || e.eq_ignore_ascii_case("appref-ms")
        }) && let Some(stem) = p.file_stem().and_then(|s| s.to_str())
        {
            let stem_norm = normalize_name(stem);
            if let Some(score) = score_shortcut_stem(&stem_norm, variants)
                && score > 0
                && best.as_ref().is_none_or(|(bs, _)| score > *bs)
            {
                *best = Some((score, p));
            }
        }
    }
}

fn shortcut_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(pd) = std::env::var("ProgramData") {
        roots.push(PathBuf::from(pd).join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    if let Ok(ad) = std::env::var("APPDATA") {
        roots.push(PathBuf::from(ad).join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    if let Some(desktop) = known_folder(&FOLDERID_Desktop) {
        roots.push(desktop);
    }
    if let Ok(pub_dir) = std::env::var("PUBLIC") {
        roots.push(PathBuf::from(pub_dir).join("Desktop"));
    }
    roots
}

fn find_shortcut_in(roots: &[PathBuf], variants: &[String]) -> Option<PathBuf> {
    let mut best: Option<(i32, PathBuf)> = None;
    for root in roots {
        collect_shortcuts(root, 4, variants, &mut best);
    }
    best.map(|(_, p)| p)
}

fn find_windows_app_alias(variants: &[String]) -> Option<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").ok()?;
    let apps_dir = PathBuf::from(local).join(r"Microsoft\WindowsApps");
    for v in variants {
        let candidate = apps_dir.join(format!("{v}.exe"));
        if candidate.is_file() {
            return Some(candidate);
        }
        if let Some(alias) = resolve_app_alias(v)
            && alias.ends_with(".exe")
        {
            let aliased = apps_dir.join(alias);
            if aliased.is_file() {
                return Some(aliased);
            }
        }
    }
    None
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
            let stem = normalize_name(priv_app);
            if !BROWSERS.contains(&stem.as_str()) {
                return Err("off_target_app".into());
            }
        }
        return shell_open(trimmed, mode);
    }
    if let Some(priv_app) = private_app
        && !matches_private_app(trimmed, priv_app)
    {
        return Err("off_target_app".into());
    }
    if let Some(folder) = resolve_folder(trimmed) {
        return shell_open(&folder.to_string_lossy(), mode);
    }

    let variants = query_variants(trimmed);

    // 1. Try known aliases (browsers, Windows tools, Settings URI, App Paths exes).
    // Do not bail early if ShellExecuteW fails: user-mode apps like Discord/Zoom/Cursor
    // often live only in Start Menu or WindowsApps rather than PATH/App Paths.
    for v in &variants {
        if let Some(alias) = resolve_app_alias(v)
            && let Ok(res) = shell_open(alias, mode)
        {
            return Ok(res);
        }
    }

    // 2. Search Start Menu & Desktop shortcuts with ranked matching.
    if let Some(found) = find_shortcut_in(&shortcut_roots(), &variants) {
        return shell_open(&found.to_string_lossy(), mode);
    }

    // 3. Search Store / MSIX App Execution Aliases in %LOCALAPPDATA%\Microsoft\WindowsApps.
    if let Some(app_exe) = find_windows_app_alias(&variants) {
        return shell_open(&app_exe.to_string_lossy(), mode);
    }

    // 4. Direct App Paths / PATH fallback for simple safe identifiers (e.g. "notepad", "winscp").
    if trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
    {
        if let Ok(res) = shell_open(trimmed, mode) {
            return Ok(res);
        }
        for v in &variants {
            if !v.contains(' ') && !v.ends_with(".exe") {
                let exe = format!("{v}.exe");
                if let Ok(res) = shell_open(&exe, mode) {
                    return Ok(res);
                }
            }
        }
        return Err(format!("open: Windows could not open {trimmed:?}"));
    }
    Err(format!("open: unknown app or folder {trimmed:?}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn resolves_browser_and_app_phrase_variants() {
        let chrome_variants = query_variants("Chrome browser");
        assert_eq!(chrome_variants, vec!["chrome browser", "chrome"]);
        assert_eq!(resolve_app_alias(&chrome_variants[1]), Some("chrome.exe"));

        let google_chrome_variants = query_variants("the Google Chrome browser");
        assert!(google_chrome_variants.contains(&"google chrome".to_string()));
        assert_eq!(resolve_app_alias("google chrome"), Some("chrome.exe"));

        assert_eq!(resolve_app_alias(&query_variants("Edge browser")[1]), Some("msedge.exe"));
        assert_eq!(resolve_app_alias(&query_variants("Settings app")[1]), Some("ms-settings:"));
    }

    #[test]
    fn private_app_check_matches_aliases_and_rejects_others() {
        assert!(matches_private_app("Chrome browser", "chrome.exe"));
        assert!(matches_private_app("Google Chrome", "chrome"));
        assert!(matches_private_app("Edge browser", "msedge.exe"));
        assert!(!matches_private_app("Notepad", "chrome.exe"));
    }

    #[test]
    fn shortcut_discovery_prefers_main_app_over_uninstall_and_handles_prefixes() {
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("freeup-open-test-{nonce}"));
        let sub = root.join("VideoLAN");
        fs::create_dir_all(&sub).unwrap();
        fs::write(sub.join("Google Chrome.lnk"), b"").unwrap();
        fs::write(sub.join("VLC media player.lnk"), b"").unwrap();
        fs::write(sub.join("VLC media player - reset preferences and cache files.lnk"), b"").unwrap();
        fs::write(sub.join("Uninstall VLC media player.lnk"), b"").unwrap();
        fs::write(sub.join("Tor Browser.lnk"), b"").unwrap();

        let roots = std::slice::from_ref(&root);
        let chrome = find_shortcut_in(roots, &query_variants("Chrome browser")).unwrap();
        assert_eq!(chrome.file_name().unwrap(), "Google Chrome.lnk");

        let vlc = find_shortcut_in(roots, &query_variants("VLC")).unwrap();
        assert_eq!(vlc.file_name().unwrap(), "VLC media player.lnk");

        let tor = find_shortcut_in(roots, &query_variants("Tor Browser")).unwrap();
        assert_eq!(tor.file_name().unwrap(), "Tor Browser.lnk");

        let _ = fs::remove_dir_all(&root);
    }
}
