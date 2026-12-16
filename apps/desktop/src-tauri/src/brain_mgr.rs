//! Local Python brain subprocess supervision & diagnostics for FreeUp Desktop.
//! Starts `freeup.cli serve` on loopback with an in-memory owner token, injects
//! only needed API keys from Windows Credential Manager, logs scrubbed stderr
//! to `%LOCALAPPDATA%\FreeUp\Logs\brain.log`, and stops automatically when
//! FreeUp exits (`FREEUP_EXIT_WITH_APP=1` + stdin EOF).

use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use freeup_windows::win::creds;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::crypto_hmac;
use crate::state::{ALL_KEY_ACCOUNTS, AppSettings, logs_dir, provider_spec};

#[cfg(windows)]
use std::os::windows::io::AsRawHandle;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
fn attach_kill_on_close_job(child: &Child) -> isize {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation, SetInformationJobObject,
    };
    unsafe {
        let Ok(job) = CreateJobObjectW(None, None) else {
            return 0;
        };
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        )
        .is_err()
        {
            let _ = CloseHandle(job);
            return 0;
        }
        let proc_handle = HANDLE(child.as_raw_handle() as *mut _);
        if AssignProcessToJobObject(job, proc_handle).is_err() {
            let _ = CloseHandle(job);
            return 0;
        }
        job.0 as isize
    }
}

pub struct ManagedBrain {
    child: Child,
    #[cfg(windows)]
    job_handle: isize,
    pub owner_token: String,
    pub url: String,
    pub key_fingerprint: String,
}

impl Drop for ManagedBrain {
    fn drop(&mut self) {
        drop(self.child.stdin.take());
        let _ = self.child.kill();
        let _ = self.child.wait();
        #[cfg(windows)]
        if self.job_handle != 0 {
            unsafe {
                let _ = windows::Win32::Foundation::CloseHandle(
                    windows::Win32::Foundation::HANDLE(self.job_handle as *mut _),
                );
            }
            self.job_handle = 0;
        }
    }
}

pub struct BrainSupervisor {
    pub managed: Mutex<Option<ManagedBrain>>,
}

impl Default for BrainSupervisor {
    fn default() -> Self {
        Self {
            managed: Mutex::new(None),
        }
    }
}

pub fn find_python_binary() -> Option<(PathBuf, bool)> {
    let mut candidates: Vec<(PathBuf, bool)> = Vec::new();
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        // Bundled MSI / installer layout: next to app or in ..\brain\python
        candidates.push((dir.join("brain").join("python").join("python.exe"), true));
        candidates.push((dir.join("..").join("brain").join("python").join("python.exe"), true));
        // Dev checkout traversal from target\debug\freeup-desktop.exe
        let mut cur = dir.to_path_buf();
        for _ in 0..6 {
            candidates.push((cur.join(".venv").join("Scripts").join("python.exe"), false));
            if !cur.pop() {
                break;
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        let mut cur = cwd;
        for _ in 0..4 {
            candidates.push((cur.join(".venv").join("Scripts").join("python.exe"), false));
            if !cur.pop() {
                break;
            }
        }
    }
    for (p, isolated) in candidates {
        if p.is_file() {
            return Some((p, isolated));
        }
    }
    None
}

fn find_repo_root() -> Option<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(exe) = std::env::current_exe()
        && let Some(p) = exe.parent()
    {
        dirs.push(p.to_path_buf());
    }
    if let Ok(cwd) = std::env::current_dir() {
        dirs.push(cwd);
    }
    for start in dirs {
        let mut cur = start;
        for _ in 0..6 {
            if cur.join("pyproject.toml").is_file() && cur.join("src").join("freeup").is_dir() {
                return Some(cur);
            }
            if !cur.pop() {
                break;
            }
        }
    }
    None
}

pub fn parse_host_port(ws_url: &str) -> Option<(String, u16)> {
    let rest = ws_url.strip_prefix("ws://")?;
    let authority = rest.split('/').next()?;
    let (host, port_str) = authority.rsplit_once(':')?;
    let port: u16 = port_str.parse().ok()?;
    Some((host.trim_matches(['[', ']']).to_string(), port))
}

pub fn port_responding(ws_url: &str) -> bool {
    let Some((host, port)) = parse_host_port(ws_url) else {
        return false;
    };
    let Ok(addrs) = format!("{host}:{port}").to_socket_addrs() else {
        return false;
    };
    for addr in addrs {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(180)).is_ok() {
            return true;
        }
    }
    false
}

fn needed_key_accounts(settings: &AppSettings) -> Vec<String> {
    let mut out = Vec::new();
    let p = provider_spec(&settings.provider);
    if let Some(acc) = p.key_account {
        out.push(acc.to_string());
    }
    if let Some((lv, _)) = settings.live_provider.split_once(':') {
        let lk = match lv.to_ascii_lowercase().as_str() {
            "gemini-live" | "gemini" => Some("GEMINI_API_KEY"),
            "openai-realtime" | "openai" => Some("OPENAI_API_KEY"),
            _ => None,
        };
        if let Some(k) = lk
            && !out.iter().any(|x| x == k)
        {
            out.push(k.to_string());
        }
    }
    if !out.iter().any(|x| x == "OPENAI_API_KEY") {
        out.push("OPENAI_API_KEY".into());
    }
    out
}

fn dotenv_value(account: &str) -> Option<String> {
    let mut dirs = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        dirs.push(cwd);
    }
    if let Some(root) = find_repo_root()
        && !dirs.contains(&root)
    {
        dirs.push(root);
    }
    for dir in dirs {
        let env_path = dir.join(".env");
        let Ok(raw) = fs::read_to_string(&env_path) else {
            continue;
        };
        for line in raw.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let body = trimmed.strip_prefix("export ").unwrap_or(trimmed);
            let Some((k, v)) = body.split_once('=') else {
                continue;
            };
            if k.trim() != account {
                continue;
            }
            let mut val = v.trim();
            if val.len() >= 2
                && ((val.starts_with('"') && val.ends_with('"'))
                    || (val.starts_with('\'') && val.ends_with('\'')))
            {
                val = &val[1..val.len() - 1];
            }
            let clean = val.trim().to_string();
            if !clean.is_empty() {
                return Some(clean);
            }
        }
    }
    None
}

pub fn read_effective_key(account: &str) -> Option<String> {
    if let Some(v) = creds::read_key(account)
        && !v.trim().is_empty()
    {
        return Some(v);
    }
    if let Ok(v) = std::env::var(account)
        && !v.trim().is_empty()
    {
        return Some(v);
    }
    dotenv_value(account)
}

pub fn has_effective_key(account: &str) -> bool {
    read_effective_key(account).is_some()
}

pub fn saved_accounts_effective(accounts: &[&str]) -> Vec<String> {
    accounts
        .iter()
        .copied()
        .filter(|acc| has_effective_key(acc))
        .map(str::to_string)
        .collect()
}

fn collect_keys_and_fingerprint(settings: &AppSettings) -> (Vec<(String, String)>, String) {
    let mut pairs = Vec::new();
    let mut fp_src = format!(
        "{}|{}|{}|{}|{}",
        settings.provider,
        settings.model,
        settings.decider,
        settings.stt_spec_string().unwrap_or_default(),
        settings.voice_language
    );
    for acc in needed_key_accounts(settings) {
        if let Some(val) = read_effective_key(&acc)
            && !val.trim().is_empty()
        {
            fp_src.push('|');
            fp_src.push_str(&acc);
            fp_src.push('=');
            fp_src.push_str(&crypto_hmac::to_hex(&crypto_hmac::sha256(val.as_bytes())));
            pairs.push((acc, val));
        }
    }
    let fp = crypto_hmac::to_hex(&crypto_hmac::sha256(fp_src.as_bytes()));
    (pairs, fp)
}

fn scrub_secrets(line: &str, secrets: &[String]) -> String {
    let mut s = line.to_string();
    for sec in secrets {
        if sec.len() >= 8 {
            s = s.replace(sec, "[redacted]");
        }
    }
    s
}

impl BrainSupervisor {
    /// Ensure a local brain is running for `settings`, returning `(owner_token_if_managed, warning_note)`.
    pub fn ensure_running(&self, settings: &AppSettings) -> Result<(Option<String>, Option<String>), String> {
        let mut guard = self.managed.lock().map_err(|_| "brain lock poisoned")?;
        let (_, wanted_fp) = collect_keys_and_fingerprint(settings);

        if let Some(m) = guard.as_mut() {
            let alive = m.child.try_wait().ok().flatten().is_none();
            if alive && m.url == settings.brain_url && m.key_fingerprint == wanted_fp {
                return Ok((Some(m.owner_token.clone()), None));
            }
            // Settings/keys changed or brain crashed -> restart cleanly
            *guard = None;
        }

        if !settings.auto_start_brain {
            if port_responding(&settings.brain_url) {
                return Ok((None, Some(format!("Using external brain at {}", settings.brain_url))));
            }
            return Err(format!(
                "No brain answered at {}. Start `freeup serve` or enable Auto-start Brain in Settings.",
                settings.brain_url
            ));
        }

        // If another process already holds the port, do NOT connect to a foreign listener silently!
        if port_responding(&settings.brain_url) {
            return Err(format!(
                "Another program is already listening on {}. Quit it or turn off Auto-start Brain in Settings to connect to it.",
                settings.brain_url
            ));
        }

        let (host, port) = parse_host_port(&settings.brain_url)
            .ok_or_else(|| "Brain URL must look like ws://127.0.0.1:8765/v1/session".to_string())?;
        if !matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1") {
            return Err("Auto-started brain can only bind to loopback (127.0.0.1).".into());
        }

        let (python, isolated) = find_python_binary().ok_or_else(|| {
            "FreeUp could not find its Python brain (.venv\\Scripts\\python.exe or bundled brain\\python\\python.exe)."
                .to_string()
        })?;

        let (keys, fp) = collect_keys_and_fingerprint(settings);
        let owner_token = crypto_hmac::random_hex(32);
        let secret_values: Vec<String> = keys.iter().map(|(_, v)| v.clone()).collect();
        let key_names: Vec<String> = keys.iter().map(|(k, _)| k.clone()).collect();

        let mut cmd = Command::new(&python);
        if isolated {
            cmd.arg("-I");
        }
        cmd.args([
            "-B",
            "-u",
            "-m",
            "freeup.cli",
            "serve",
            "--host",
            &host,
            "--port",
            &port.to_string(),
            "--provider",
            &settings.provider_spec_string(),
            "--decider",
            &settings.decider,
        ]);
        if let Some(stt) = settings.stt_spec_string() {
            cmd.args(["--stt", &stt]);
        }
        if !settings.voice_language.trim().is_empty() {
            cmd.args(["--stt-language", settings.voice_language.trim()]);
        }
        if let Some(root) = find_repo_root() {
            cmd.current_dir(root);
        }
        for (k, v) in &keys {
            cmd.env(k, v);
        }
        cmd.env("FREEUP_OWNER_TOKEN", &owner_token)
            .env("FREEUP_APP_KEYS", key_names.join(","))
            .env("FREEUP_EXIT_WITH_APP", "1")
            .env("PYTHONUNBUFFERED", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start FreeUp brain ({}): {e}", python.display()))?;
        #[cfg(windows)]
        let job_handle = attach_kill_on_close_job(&child);

        // Drain brain stderr into %LOCALAPPDATA%\FreeUp\Logs\brain.log with redaction
        if let Some(stderr) = child.stderr.take() {
            let log_path = logs_dir().join("brain.log");
            std::thread::Builder::new()
                .name("freeup-brain-log".into())
                .spawn(move || {
                    let mut file: Option<File> = OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(log_path)
                        .ok();
                    for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                        let clean = scrub_secrets(&line, &secret_values);
                        if let Some(f) = file.as_mut() {
                            let _ = writeln!(f, "{clean}");
                        }
                    }
                })
                .ok();
        }

        // Wait up to 8s for loopback socket to come up
        let deadline = Instant::now() + Duration::from_secs(8);
        let addr: SocketAddr = format!("{host}:{port}")
            .to_socket_addrs()
            .ok()
            .and_then(|mut it| it.next())
            .unwrap_or_else(|| SocketAddr::from(([127, 0, 0, 1], port)));
        let mut up = false;
        while Instant::now() < deadline {
            if child.try_wait().ok().flatten().is_some() {
                return Err("FreeUp brain exited immediately. Check %LOCALAPPDATA%\\FreeUp\\Logs\\brain.log.".into());
            }
            if TcpStream::connect_timeout(&addr, Duration::from_millis(120)).is_ok() {
                up = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(80));
        }
        if !up {
            let _ = child.kill();
            #[cfg(windows)]
            if job_handle != 0 {
                unsafe {
                    let _ = windows::Win32::Foundation::CloseHandle(
                        windows::Win32::Foundation::HANDLE(job_handle as *mut _),
                    );
                }
            }
            return Err("Timed out waiting for FreeUp brain to listen on loopback.".into());
        }

        *guard = Some(ManagedBrain {
            child,
            #[cfg(windows)]
            job_handle,
            owner_token: owner_token.clone(),
            url: settings.brain_url.clone(),
            key_fingerprint: fp,
        });
        Ok((Some(owner_token), None))
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.managed.lock() {
            *guard = None;
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechModelInfo {
    pub id: String,
    pub name: String,
    pub size: String,
    pub note: String,
    pub recommended: bool,
    pub installed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechModelsStatus {
    pub runtime_available: bool,
    pub runtime_note: String,
    pub models: Vec<SpeechModelInfo>,
}

pub fn speech_models_status() -> SpeechModelsStatus {
    let models = vec![
        SpeechModelInfo {
            id: "parakeet:v3".into(),
            name: "NVIDIA Parakeet v3".into(),
            size: "670 MB".into(),
            note: "Recommended · 25 European languages, fast CPU inference".into(),
            recommended: true,
            installed: is_speech_model_dir_present("parakeet-tdt-0.6b-v3-int8"),
        },
        SpeechModelInfo {
            id: "canary:180m-flash".into(),
            name: "NVIDIA Canary 180M Flash".into(),
            size: "580 MB".into(),
            note: "English, French, German, Spanish".into(),
            recommended: false,
            installed: is_speech_model_dir_present("canary-180m-flash-mix"),
        },
        SpeechModelInfo {
            id: "whisper:small".into(),
            name: "Whisper Small".into(),
            size: "250 MB".into(),
            note: "99 languages, compact download".into(),
            recommended: false,
            installed: is_speech_model_dir_present("whisper-small-quantized"),
        },
        SpeechModelInfo {
            id: "whisper:turbo".into(),
            name: "Whisper Turbo".into(),
            size: "1.1 GB".into(),
            note: "99 languages, highest accuracy".into(),
            recommended: false,
            installed: is_speech_model_dir_present("whisper-large-v3-turbo"),
        },
    ];
    let runtime_available = check_onnx_runtime();
    let runtime_note = if runtime_available {
        "On-device ONNX speech engine ready.".into()
    } else {
        "Install optional extra `pip install -e \".[local-stt]\"` (Python 3.12/3.13) for on-device STT, or use Cloud / local Whisper server.".into()
    };
    SpeechModelsStatus {
        runtime_available,
        runtime_note,
        models,
    }
}

fn is_speech_model_dir_present(folder: &str) -> bool {
    let base = crate::state::brain_data_dir().join("speech-models").join(folder);
    base.is_dir() && fs::read_dir(&base).is_ok_and(|mut it| it.next().is_some())
}

fn check_onnx_runtime() -> bool {
    let Some((py, isolated)) = find_python_binary() else {
        return false;
    };
    let mut cmd = Command::new(py);
    if isolated {
        cmd.arg("-I");
    }
    cmd.args(["-B", "-c", "import onnx_asr, onnxruntime"]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

pub fn run_speech_model_cli(action: &str, spec: &str) -> Result<String, String> {
    let (py, isolated) = find_python_binary().ok_or("Python brain not found")?;
    let mut cmd = Command::new(py);
    if isolated {
        cmd.arg("-I");
    }
    cmd.args(["-B", "-m", "freeup.cli", "speech-model", action, spec]);
    if let Some(root) = find_repo_root() {
        cmd.current_dir(root);
    }
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().map_err(|e| format!("speech-model failed: {e}"))?;
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    if out.status.success() {
        Ok(text.trim().to_string())
    } else {
        Err(text.trim().to_string())
    }
}

pub fn check_api_key_live(provider: &str, model: &str, key_account: &str, key_value: &str) -> Result<String, String> {
    let (py, isolated) = find_python_binary().ok_or("Python brain not found")?;
    let spec = format!("{}:{}", provider_spec(provider).vendor, model.trim());
    let mut cmd = Command::new(py);
    if isolated {
        cmd.arg("-I");
    }
    cmd.args([
        "-B",
        "-m",
        "freeup.cli",
        "doctor",
        "--ping",
        "--ping-spec",
        &spec,
    ]);
    if !key_value.trim().is_empty() {
        cmd.env(key_account, key_value.trim());
    } else if let Some(val) = read_effective_key(key_account) {
        cmd.env(key_account, val);
    }
    if let Some(root) = find_repo_root() {
        cmd.current_dir(root);
    }
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().map_err(|e| format!("key check failed: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let stderr = String::from_utf8_lossy(&out.stderr);
    let combined = format!("{stdout}\n{stderr}");
    if out.status.success() && !combined.to_ascii_lowercase().contains("fail") {
        Ok("Verified — model responded cleanly.".into())
    } else {
        let scrubbed = scrub_secrets(&combined, &[key_value.to_string()]);
        Err(scrubbed.lines().take(4).collect::<Vec<_>>().join(" "))
    }
}

pub fn run_doctor_text() -> Result<String, String> {
    let (py, isolated) = find_python_binary().ok_or("Python brain not found")?;
    let mut cmd = Command::new(py);
    if isolated {
        cmd.arg("-I");
    }
    cmd.args(["-B", "-m", "freeup.cli", "doctor"]);
    for acc in ALL_KEY_ACCOUNTS {
        if let Some(v) = read_effective_key(acc) {
            cmd.env(acc, v);
        }
    }
    if let Some(root) = find_repo_root() {
        cmd.current_dir(root);
    }
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().map_err(|e| format!("doctor failed: {e}"))?;
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn detect_agent_clis() -> Vec<Value> {
    let Some((py, isolated)) = find_python_binary() else {
        return Vec::new();
    };
    let mut cmd = Command::new(py);
    if isolated {
        cmd.arg("-I");
    }
    cmd.args([
        "-B",
        "-c",
        "import json; from freeup import accounts; print(json.dumps([{'id': c.id, 'account': c.account, 'route': c.route, 'status': s} for c, s in accounts.check_all()]))",
    ]);
    if let Some(root) = find_repo_root() {
        cmd.current_dir(root);
    }
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let Ok(out) = cmd.output() else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    serde_json::from_slice::<Vec<Value>>(&out.stdout).unwrap_or_default()
}
