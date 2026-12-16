//! Persistent desktop state: Settings, Task History (with 6-clock telemetry),
//! Per-App Notes (`~/.freeup/app-notes.json`), Saved Routines, and Disclosure helpers.

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn app_data_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("FreeUp");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn logs_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("FreeUp").join("Logs");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn brain_data_dir() -> PathBuf {
    let home = std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = home.join(".freeup");
    let _ = fs::create_dir_all(&dir);
    dir
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSpec {
    pub name: &'static str,
    pub vendor: &'static str,
    pub key_account: Option<&'static str>,
    pub default_model: &'static str,
    pub key_hint: &'static str,
}

pub const PROVIDERS: &[ProviderSpec] = &[
    ProviderSpec {
        name: "OpenRouter",
        vendor: "openrouter",
        key_account: Some("OPENROUTER_API_KEY"),
        default_model: "google/gemini-2.5-flash",
        key_hint: "One key for many models: openrouter.ai/keys",
    },
    ProviderSpec {
        name: "OpenAI",
        vendor: "openai",
        key_account: Some("OPENAI_API_KEY"),
        default_model: "gpt-4.1-mini",
        key_hint: "platform.openai.com/api-keys",
    },
    ProviderSpec {
        name: "Anthropic",
        vendor: "anthropic",
        key_account: Some("ANTHROPIC_API_KEY"),
        default_model: "claude-sonnet-4-5",
        key_hint: "console.anthropic.com/settings/keys",
    },
    ProviderSpec {
        name: "Gemini",
        vendor: "gemini",
        key_account: Some("GEMINI_API_KEY"),
        default_model: "gemini-3.1-flash-lite",
        key_hint: "aistudio.google.com/apikey",
    },
    ProviderSpec {
        name: "DeepSeek",
        vendor: "deepseek",
        key_account: Some("DEEPSEEK_API_KEY"),
        default_model: "deepseek-chat",
        key_hint: "platform.deepseek.com/api_keys",
    },
    ProviderSpec {
        name: "Local",
        vendor: "ollama",
        key_account: None,
        default_model: "qwen2.5vl:7b",
        key_hint: "Runs locally on this PC via Ollama (no key needed)",
    },
    ProviderSpec {
        name: "ChatGPT",
        vendor: "chatgpt",
        key_account: None,
        default_model: "default",
        key_hint: "Uses your Codex CLI sign-in, no API key needed",
    },
    ProviderSpec {
        name: "Demo",
        vendor: "fake",
        key_account: None,
        default_model: "demo",
        key_hint: "Scripted offline demo (no key, no network, never clicks)",
    },
];

pub const ALL_KEY_ACCOUNTS: &[&str] = &[
    "OPENROUTER_API_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "GEMINI_API_KEY",
    "DEEPSEEK_API_KEY",
];

pub fn provider_spec(name: &str) -> &'static ProviderSpec {
    PROVIDERS
        .iter()
        .find(|p| p.name.eq_ignore_ascii_case(name) || p.vendor.eq_ignore_ascii_case(name))
        .unwrap_or(&PROVIDERS[0])
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub mode: String, // "dry-run" | "background" | "drive" | "guide"
    pub brain_url: String,
    pub provider: String,
    pub model: String,
    pub decider: String,
    pub live_provider: String,
    pub drive_consent: bool,
    pub confirm_risky: bool,
    pub countdown_s: u32,
    pub show_buddy: bool,
    pub follow_cursor: bool,
    pub cursor_speed: String, // "slow" | "normal" | "fast"
    pub speed: f64,
    pub drawing_on: bool,
    pub drawings_visible: bool,
    pub let_model_see_freeup: bool,
    pub capture_mode: String, // "screen" | "app"
    pub private_app: String,
    pub auto_start_brain: bool,
    pub voice_local: bool,
    pub mic_device_id: Option<u32>,
    pub stt_model: String, // "" | "gemini:gemini-3.1-flash-lite" | "whisper-local" | "parakeet:v3" | "canary:180m-flash" | "whisper:small" | "whisper:turbo"
    pub voice_language: String,
    pub voice_on: bool,
    pub voice_engine: String, // "system" | "openai"
    pub voice_rate: f64,
    pub talk_shortcut: String,
    pub hub_shortcut: String,
    pub onboarded: bool,
    pub disclosure_accepted: Vec<String>,
    pub memory_enabled: bool,
    pub memory_text: String,
    pub app_notes_enabled: bool,
    pub theme: String, // "dark" | "light" | "system"
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            mode: "background".into(),
            brain_url: "ws://127.0.0.1:8765/v1/session".into(),
            provider: "Demo".into(),
            model: "demo".into(),
            decider: "local".into(),
            live_provider: "gemini-live:gemini-2.5-flash-native-audio-preview-12-2025".into(),
            drive_consent: false,
            confirm_risky: true,
            countdown_s: 8,
            show_buddy: true,
            follow_cursor: true,
            cursor_speed: "normal".into(),
            speed: 0.5,
            drawing_on: true,
            drawings_visible: true,
            let_model_see_freeup: false,
            capture_mode: "screen".into(),
            private_app: String::new(),
            auto_start_brain: true,
            voice_local: false,
            mic_device_id: None,
            stt_model: String::new(),
            voice_language: String::new(),
            voice_on: false,
            voice_engine: "system".into(),
            voice_rate: 1.0,
            talk_shortcut: "Ctrl+Space".into(),
            hub_shortcut: "Ctrl+Shift+U".into(),
            onboarded: false,
            disclosure_accepted: Vec::new(),
            memory_enabled: true,
            memory_text: String::new(),
            app_notes_enabled: true,
            theme: "dark".into(),
        }
    }
}

impl AppSettings {
    pub fn load() -> Self {
        let path = app_data_dir().join("settings.json");
        if let Ok(raw) = fs::read_to_string(&path)
            && let Ok(parsed) = serde_json::from_str::<AppSettings>(raw.trim_start_matches('\u{feff}'))
        {
            return parsed;
        }
        Self::default()
    }

    pub fn save(&self) -> Result<(), String> {
        let path = app_data_dir().join("settings.json");
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        fs::write(&path, text).map_err(|e| e.to_string())
    }

    pub fn provider_spec_string(&self) -> String {
        let p = provider_spec(&self.provider);
        let model = if self.model.trim().is_empty() {
            p.default_model
        } else {
            self.model.trim()
        };
        format!("{}:{model}", p.vendor)
    }

    pub fn stt_spec_string(&self) -> Option<String> {
        if !self.stt_model.trim().is_empty() {
            return Some(self.stt_model.trim().to_string());
        }
        if self.voice_local {
            return Some("whisper-local".into());
        }
        if provider_spec(&self.provider).vendor == "gemini" {
            return Some("gemini:gemini-3.1-flash-lite".into());
        }
        None
    }

    pub fn effective_mode(&self) -> &'static str {
        let p = provider_spec(&self.provider);
        if p.vendor == "fake" {
            return if self.mode == "guide" { "guide" } else { "dry-run" };
        }
        match self.mode.as_str() {
            "drive" if self.drive_consent => "drive",
            "drive" => "background",
            "background" => "background",
            "guide" => "guide",
            _ => "dry-run",
        }
    }

    pub fn recipients(&self, include_live: bool, has_openai_key: bool) -> Vec<String> {
        let p = provider_spec(&self.provider);
        let mut out: Vec<String> = Vec::new();
        let mut push = |name: String| {
            if !out.contains(&name) {
                out.push(name);
            }
        };
        let company = match p.vendor {
            "openrouter" => Some("OpenRouter"),
            "openai" | "chatgpt" => Some("OpenAI"),
            "anthropic" => Some("Anthropic"),
            "gemini" => Some("Google"),
            "deepseek" => Some("DeepSeek"),
            _ => None,
        };
        if let Some(c) = company {
            if p.vendor == "openrouter"
                && let Some((prefix, _)) = self.model.split_once('/')
            {
                let sub = match prefix.to_ascii_lowercase().as_str() {
                    "google" => Some("Google"),
                    "openai" => Some("OpenAI"),
                    "anthropic" => Some("Anthropic"),
                    "deepseek" => Some("DeepSeek"),
                    "meta-llama" | "meta" => Some("Meta"),
                    "qwen" => Some("Alibaba Cloud"),
                    _ => None,
                };
                if let Some(s) = sub {
                    push(format!("{c} ({s} model)"));
                } else {
                    push(c.into());
                }
            } else {
                push(c.into());
            }
        }
        if include_live
            && !self.voice_local
            && self.stt_model.is_empty()
            && let Some((lv, _)) = self.live_provider.split_once(':')
        {
            match lv.to_ascii_lowercase().as_str() {
                "gemini-live" | "gemini" => push("Google".into()),
                "openai-realtime" | "openai" => push("OpenAI".into()),
                _ => {}
            }
        }
        if has_openai_key && p.vendor != "fake" {
            push("OpenAI".into());
        }
        out
    }

    pub fn disclosure_covered(&self, include_live: bool, has_openai_key: bool) -> bool {
        let req: HashSet<String> = self
            .recipients(include_live, has_openai_key)
            .into_iter()
            .collect();
        if req.is_empty() {
            return self.disclosure_accepted.iter().any(|s| s == "__local__");
        }
        req.iter().all(|r| self.disclosure_accepted.contains(r))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StepRecord {
    pub id: String,
    pub line: String,
    pub text: String,
    pub status: String, // "done" | "active" | "waiting" | "failed"
    pub ok: bool,
    pub via: String,
    pub see: Option<f64>,
    pub send: Option<f64>,
    pub think: Option<f64>,
    pub act: Option<f64>,
    pub app: Option<f64>,
    pub check: Option<f64>,
    pub waited_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskRecord {
    pub id: String,
    pub run: String,
    pub title: String,
    pub state: String, // "active" | "queued" | "done" | "stopped"
    pub started_ms: u64,
    pub ended_ms: Option<u64>,
    pub mode: String,
    pub notes: Vec<String>,
    pub steps: Vec<StepRecord>,
    pub routine_candidate: Option<Value>,
}

pub fn load_history() -> Vec<TaskRecord> {
    let path = app_data_dir().join("history.json");
    if let Ok(raw) = fs::read_to_string(&path)
        && let Ok(mut list) = serde_json::from_str::<Vec<TaskRecord>>(&raw)
    {
        list.truncate(200);
        return list;
    }
    Vec::new()
}

pub fn save_history(tasks: &[TaskRecord]) {
    let path = app_data_dir().join("history.json");
    let kept: Vec<&TaskRecord> = tasks.iter().take(200).collect();
    if let Ok(text) = serde_json::to_string_pretty(&kept) {
        let _ = fs::write(path, text);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppNotesFile {
    pub version: u32,
    pub apps: BTreeMap<String, Vec<String>>,
}

impl Default for AppNotesFile {
    fn default() -> Self {
        Self {
            version: 1,
            apps: BTreeMap::new(),
        }
    }
}

pub fn load_app_notes() -> BTreeMap<String, Vec<String>> {
    let path = brain_data_dir().join("app-notes.json");
    if let Ok(raw) = fs::read_to_string(&path)
        && let Ok(parsed) = serde_json::from_str::<AppNotesFile>(&raw)
    {
        return parsed.apps;
    }
    BTreeMap::new()
}

pub fn save_app_notes(apps: &BTreeMap<String, Vec<String>>) -> Result<(), String> {
    let path = brain_data_dir().join("app-notes.json");
    let file = AppNotesFile {
        version: 1,
        apps: apps.clone(),
    };
    let text = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedRoutine {
    pub name: String,
    pub plan: Value,
}

pub fn load_routines() -> Vec<SavedRoutine> {
    let path = app_data_dir().join("routines.json");
    if let Ok(raw) = fs::read_to_string(&path)
        && let Ok(parsed) = serde_json::from_str::<Vec<SavedRoutine>>(&raw)
    {
        return parsed;
    }
    Vec::new()
}

pub fn save_routines(list: &[SavedRoutine]) -> Result<(), String> {
    let path = app_data_dir().join("routines.json");
    let text = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())
}

pub fn humanize_command(line: &str) -> String {
    let t = line.trim();
    if let Some(rest) = t.strip_prefix("say ") {
        return format!("Spoke {}", rest.trim());
    }
    if let Some(rest) = t.strip_prefix("done ") {
        return format!("Verified {}", rest.trim());
    }
    if let Some(rest) = t.strip_prefix("type ") {
        return format!("Typed {}", rest.trim());
    }
    if let Some(rest) = t.strip_prefix("open ") {
        return format!("Opened {}", rest.trim());
    }
    if let Some(rest) = t.strip_prefix("press ") {
        return format!("Pressed {}", rest.trim());
    }
    if t.starts_with("click ") {
        return format!("Clicked ({})", t.trim_start_matches("click "));
    }
    if t.starts_with("move ") {
        return format!("Moved to {}", t.trim_start_matches("move "));
    }
    if t.starts_with("scroll ") {
        return "Scrolled view".into();
    }
    t.to_string()
}
