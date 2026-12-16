mod brain_mgr;
mod crypto_hmac;
mod session_mgr;
mod state;

use std::collections::BTreeMap;
use std::sync::Mutex;

use freeup_windows::win::{audio, creds, desktop};
use serde::Serialize;
use serde_json::{Value, json};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::brain_mgr::{BrainSupervisor, SpeechModelsStatus};
use crate::session_mgr::{SessionCmd, SessionManager, UiStatusSnapshot};
use crate::state::{
    ALL_KEY_ACCOUNTS, AppSettings, PROVIDERS, ProviderSpec, SavedRoutine, load_app_notes, load_routines,
    provider_spec, save_app_notes, save_history, save_routines,
};

pub struct AppState {
    pub settings: Mutex<AppSettings>,
    pub brain: BrainSupervisor,
    pub session: SessionManager,
}

impl AppState {
    fn new() -> Self {
        let mut settings = AppSettings::load();
        if !settings.onboarded && settings.provider.eq_ignore_ascii_case("Demo") {
            let preferred = [
                ("Gemini", "GEMINI_API_KEY"),
                ("OpenRouter", "OPENROUTER_API_KEY"),
                ("OpenAI", "OPENAI_API_KEY"),
                ("Anthropic", "ANTHROPIC_API_KEY"),
                ("DeepSeek", "DEEPSEEK_API_KEY"),
            ];
            for (name, acc) in preferred {
                if brain_mgr::has_effective_key(acc) {
                    settings.provider = name.into();
                    settings.model = provider_spec(name).default_model.into();
                    break;
                }
            }
        }
        Self {
            settings: Mutex::new(settings),
            brain: BrainSupervisor::default(),
            session: SessionManager::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadinessReport {
    pub system: desktop::SystemReadiness,
    pub mic_available: bool,
    pub audio_devices: Vec<audio::AudioInputDevice>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapPayload {
    pub settings: AppSettings,
    pub snapshot: UiStatusSnapshot,
    pub providers: Vec<ProviderSpec>,
    pub saved_keys: Vec<String>,
    pub all_key_accounts: Vec<&'static str>,
    pub speech_models: SpeechModelsStatus,
    pub readiness: ReadinessReport,
    pub running_apps: Vec<desktop::RunningApp>,
    pub app_notes: BTreeMap<String, Vec<String>>,
    pub routines: Vec<SavedRoutine>,
    pub recipients: Vec<String>,
    pub disclosure_covered: bool,
}

fn current_readiness() -> ReadinessReport {
    ReadinessReport {
        system: desktop::system_readiness(),
        mic_available: audio::mic_available(),
        audio_devices: audio::list_input_devices(),
    }
}

fn compute_bootstrap(app_state: &AppState) -> BootstrapPayload {
    let settings = app_state
        .settings
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    let has_openai = brain_mgr::has_effective_key("OPENAI_API_KEY");
    let recipients = settings.recipients(false, has_openai);
    let disclosure_covered = settings.disclosure_covered(false, has_openai);
    BootstrapPayload {
        settings,
        snapshot: app_state.session.snapshot(),
        providers: PROVIDERS.to_vec(),
        saved_keys: brain_mgr::saved_accounts_effective(ALL_KEY_ACCOUNTS),
        all_key_accounts: ALL_KEY_ACCOUNTS.to_vec(),
        speech_models: brain_mgr::speech_models_status(),
        readiness: current_readiness(),
        running_apps: desktop::running_apps(),
        app_notes: load_app_notes(),
        routines: load_routines(),
        recipients,
        disclosure_covered,
    }
}

fn apply_capture_exclusion(app: &AppHandle, let_model_see_freeup: bool) {
    let exclude = !let_model_see_freeup;
    for label in ["main", "overlay", "confirm", "studio"] {
        if let Some(win) = app.get_webview_window(label)
            && let Ok(hwnd) = win.hwnd()
        {
            // Confirm pill and overlay follow privacy preference; confirm is always excluded
            let flag = if label == "confirm" { true } else { exclude };
            let _ = desktop::set_exclude_from_capture(hwnd.0 as isize, flag);
        }
    }
}

fn position_main_near_tray(win: &WebviewWindow) {
    if let Ok(Some(mon)) = win.primary_monitor() {
        let size = mon.size();
        let pos = mon.position();
        if let Ok(wsize) = win.outer_size() {
            let x = pos.x + size.width as i32 - wsize.width as i32 - 18;
            let y = pos.y + size.height as i32 - wsize.height as i32 - 64;
            let _ = win.set_position(PhysicalPosition::new(x.max(12), y.max(12)));
        }
    }
}

fn configure_overlay_windows(app: &AppHandle, let_model_see_freeup: bool) {
    if let Some(ov) = app.get_webview_window("overlay") {
        let _ = ov.set_ignore_cursor_events(true);
        if let Ok(hwnd) = ov.hwnd() {
            let _ = desktop::make_non_activating(hwnd.0 as isize);
        }
        if let Ok(Some(mon)) = ov.primary_monitor() {
            let p = mon.position();
            let s = mon.size();
            let _ = ov.set_position(PhysicalPosition::new(p.x, p.y));
            let _ = ov.set_size(PhysicalSize::new(s.width, s.height));
        }
    }
    if let Some(cf) = app.get_webview_window("confirm")
        && let Ok(hwnd) = cf.hwnd()
    {
        let _ = desktop::make_non_activating(hwnd.0 as isize);
    }
    apply_capture_exclusion(app, let_model_see_freeup);
}

fn ensure_connected_inner(app: &AppHandle, state: &AppState) -> Result<(), String> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| "settings poisoned")?
        .clone();
    let has_openai = brain_mgr::has_effective_key("OPENAI_API_KEY");
    if !settings.disclosure_covered(false, has_openai) {
        return Err("Please review and accept the data disclosure in Onboarding before connecting.".into());
    }
    let (owner_token, note) = state.brain.ensure_running(&settings)?;
    state.session.connect(app.clone(), settings, owner_token, note)
}

#[tauri::command]
fn get_bootstrap_state(state: State<'_, AppState>) -> BootstrapPayload {
    compute_bootstrap(&state)
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
    reconnect: bool,
) -> Result<BootstrapPayload, String> {
    let prev = state
        .settings
        .lock()
        .map_err(|_| "settings poisoned")?
        .clone();
    settings.save()?;
    {
        let mut guard = state.settings.lock().map_err(|_| "settings poisoned")?;
        *guard = settings.clone();
    }
    apply_capture_exclusion(&app, settings.let_model_see_freeup);
    if prev.talk_shortcut != settings.talk_shortcut || prev.hub_shortcut != settings.hub_shortcut {
        setup_shortcuts(&app, &settings.talk_shortcut, &settings.hub_shortcut);
    }

    let needs_brain_restart = prev.provider != settings.provider
        || prev.model != settings.model
        || prev.decider != settings.decider
        || prev.stt_model != settings.stt_model
        || prev.voice_local != settings.voice_local
        || prev.voice_language != settings.voice_language
        || prev.brain_url != settings.brain_url
        || prev.auto_start_brain != settings.auto_start_brain;

    let needs_reconnect = reconnect
        || needs_brain_restart
        || prev.mode != settings.mode
        || prev.drive_consent != settings.drive_consent
        || prev.confirm_risky != settings.confirm_risky
        || prev.capture_mode != settings.capture_mode
        || prev.private_app != settings.private_app
        || prev.drawings_visible != settings.drawings_visible;

    if needs_reconnect {
        let has_openai = brain_mgr::has_effective_key("OPENAI_API_KEY");
        if settings.disclosure_covered(false, has_openai) {
            let _ = ensure_connected_inner(&app, &state);
        } else {
            state.session.disconnect();
        }
    } else {
        let _ = state.session.send(SessionCmd::SyncSettings(Box::new(settings)));
    }
    let payload = compute_bootstrap(&state);
    let _ = app.emit("freeup://bootstrap-updated", payload.clone());
    Ok(payload)
}

#[tauri::command]
fn connect_session(app: AppHandle, state: State<'_, AppState>) -> Result<UiStatusSnapshot, String> {
    ensure_connected_inner(&app, &state)?;
    Ok(state.session.snapshot())
}

#[tauri::command]
fn disconnect_session(state: State<'_, AppState>) {
    state.session.disconnect();
}

#[tauri::command]
fn ask_task(
    app: AppHandle,
    state: State<'_, AppState>,
    text: String,
    replay: bool,
    routine_only: bool,
) -> Result<(), String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Enter a request first.".into());
    }
    if state.session.snapshot().status != "connected" {
        ensure_connected_inner(&app, &state)?;
        // Wait briefly for session handshake
        for _ in 0..40 {
            if state.session.snapshot().status == "connected" {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
    }
    state.session.send(SessionCmd::Ask {
        text: trimmed.to_string(),
        replay,
        routine_only,
    })
}

#[tauri::command]
fn start_listening(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if state.session.snapshot().status != "connected" {
        ensure_connected_inner(&app, &state)?;
        for _ in 0..30 {
            if state.session.snapshot().status == "connected" {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
    }
    state.session.send(SessionCmd::StartListening)
}

#[tauri::command]
fn stop_listening(state: State<'_, AppState>) -> Result<(), String> {
    state.session.send(SessionCmd::StopListening)
}

#[tauri::command]
fn toggle_live(app: AppHandle, state: State<'_, AppState>, on: bool) -> Result<(), String> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| "settings poisoned")?
        .clone();
    if on {
        let has_openai = brain_mgr::has_effective_key("OPENAI_API_KEY");
        if !settings.disclosure_covered(true, has_openai) {
            return Err("Live mode sends audio/screen to the Live provider. Accept Live disclosure in Settings/Onboarding first.".into());
        }
        if state.session.snapshot().status != "connected" {
            ensure_connected_inner(&app, &state)?;
        }
    }
    state.session.send(SessionCmd::SetLive {
        on,
        speak: settings.voice_on,
        provider: Some(settings.live_provider),
    })
}

#[tauri::command]
fn reply_confirm(state: State<'_, AppState>, confirm_id: String, approved: bool) -> Result<(), String> {
    state.session.send(SessionCmd::ConfirmReply {
        confirm_id,
        approved,
    })
}

#[tauri::command]
fn stop_task(state: State<'_, AppState>) -> Result<(), String> {
    state.session.send(SessionCmd::StopTask)
}

#[tauri::command]
fn insert_answer(state: State<'_, AppState>, text: String) -> Result<(), String> {
    state.session.send(SessionCmd::InsertAnswer(text))
}

#[tauri::command]
fn clear_drawings(state: State<'_, AppState>) -> Result<(), String> {
    state.session.send(SessionCmd::ClearDrawings)
}

#[tauri::command]
fn test_voice(rate: f64) {
    desktop::speak_local("FreeUp by Tufail Akram is ready on your Windows PC.", rate);
}

#[tauri::command]
async fn test_microphone(app: AppHandle, device_id: Option<u32>) -> Result<audio::MicTestReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let report = audio::test_input_device(device_id, 1400, |lvl| {
            let _ = app.emit("freeup://mic-level", lvl);
        });
        let _ = app.emit("freeup://mic-level", 0.0f64);
        report
    })
    .await
    .map_err(|e| format!("Mic test failed: {e}"))
}

#[tauri::command]
async fn find_working_microphone() -> Result<Option<u32>, String> {
    tauri::async_runtime::spawn_blocking(audio::find_working_input_device)
        .await
        .map_err(|e| format!("Mic scan failed: {e}"))
}

#[tauri::command]
fn save_api_key(
    app: AppHandle,
    state: State<'_, AppState>,
    account: String,
    value: String,
) -> Result<BootstrapPayload, String> {
    creds::save_key(&account, &value)?;
    // If Demo was selected and the user just saved a real provider key, switch to that provider!
    let mut should_reconnect = false;
    {
        let mut settings = state.settings.lock().map_err(|_| "settings poisoned")?;
        if provider_spec(&settings.provider).vendor == "fake"
            && let Some(p) = PROVIDERS.iter().find(|p| p.key_account == Some(account.as_str()))
        {
            settings.provider = p.name.to_string();
            settings.model = p.default_model.to_string();
            let _ = settings.save();
            should_reconnect = true;
        }
    }
    let settings = state
        .settings
        .lock()
        .map_err(|_| "settings poisoned")?
        .clone();
    let has_openai = brain_mgr::has_effective_key("OPENAI_API_KEY");
    if (should_reconnect || state.session.snapshot().status == "connected")
        && settings.disclosure_covered(false, has_openai)
    {
        let _ = ensure_connected_inner(&app, &state);
    }
    let payload = compute_bootstrap(&state);
    let _ = app.emit("freeup://bootstrap-updated", payload.clone());
    Ok(payload)
}

#[tauri::command]
fn delete_api_key(app: AppHandle, state: State<'_, AppState>, account: String) -> Result<BootstrapPayload, String> {
    creds::delete_key(&account)?;
    let payload = compute_bootstrap(&state);
    let _ = app.emit("freeup://bootstrap-updated", payload.clone());
    Ok(payload)
}

#[tauri::command]
fn check_api_key(
    provider: String,
    model: String,
    account: String,
    value: String,
) -> Result<String, String> {
    let val = if value.trim().is_empty() {
        brain_mgr::read_effective_key(&account).unwrap_or_default()
    } else {
        value
    };
    brain_mgr::check_api_key_live(&provider, &model, &account, &val)
}

#[tauri::command]
fn list_running_apps() -> Vec<desktop::RunningApp> {
    desktop::running_apps()
}

#[tauri::command]
fn get_readiness() -> ReadinessReport {
    current_readiness()
}

#[tauri::command]
fn detect_agent_clis() -> Vec<Value> {
    brain_mgr::detect_agent_clis()
}

#[tauri::command]
fn run_doctor() -> Result<String, String> {
    brain_mgr::run_doctor_text()
}

#[tauri::command]
fn get_speech_models() -> SpeechModelsStatus {
    brain_mgr::speech_models_status()
}

#[tauri::command]
fn install_speech_model(spec: String) -> Result<SpeechModelsStatus, String> {
    brain_mgr::run_speech_model_cli("install", &spec)?;
    Ok(brain_mgr::speech_models_status())
}

#[tauri::command]
fn remove_speech_model(spec: String) -> Result<SpeechModelsStatus, String> {
    brain_mgr::run_speech_model_cli("remove", &spec)?;
    Ok(brain_mgr::speech_models_status())
}

#[tauri::command]
fn save_app_note(
    app: AppHandle,
    state: State<'_, AppState>,
    app_name: String,
    note: String,
) -> Result<BTreeMap<String, Vec<String>>, String> {
    let clean_app = app_name.trim().to_string();
    let clean_note = note.trim().to_string();
    if clean_app.is_empty() || clean_note.is_empty() {
        return Err("App name and note are required.".into());
    }
    let mut notes = load_app_notes();
    let list = notes.entry(clean_app).or_default();
    if list.len() >= 5 {
        return Err("Maximum 5 notes per app.".into());
    }
    if !list.contains(&clean_note) {
        list.push(clean_note);
    }
    save_app_notes(&notes)?;
    let _ = app.emit("freeup://bootstrap-updated", compute_bootstrap(&state));
    Ok(notes)
}

#[tauri::command]
fn remove_app_notes(
    app: AppHandle,
    state: State<'_, AppState>,
    app_name: String,
) -> Result<BTreeMap<String, Vec<String>>, String> {
    let mut notes = load_app_notes();
    notes.remove(app_name.trim());
    save_app_notes(&notes)?;
    let _ = app.emit("freeup://bootstrap-updated", compute_bootstrap(&state));
    Ok(notes)
}

#[tauri::command]
fn save_routine(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    plan: Value,
) -> Result<Vec<SavedRoutine>, String> {
    let clean = name.trim().to_string();
    if clean.is_empty() {
        return Err("Routine name is required.".into());
    }
    let mut list = load_routines();
    list.retain(|r| !r.name.eq_ignore_ascii_case(&clean));
    list.insert(0, SavedRoutine { name: clean, plan });
    list.truncate(32);
    save_routines(&list)?;
    let _ = app.emit("freeup://bootstrap-updated", compute_bootstrap(&state));
    Ok(list)
}

#[tauri::command]
fn delete_routine(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> Result<Vec<SavedRoutine>, String> {
    let mut list = load_routines();
    list.retain(|r| r.name != name);
    save_routines(&list)?;
    let _ = app.emit("freeup://bootstrap-updated", compute_bootstrap(&state));
    Ok(list)
}

#[tauri::command]
fn clear_history(app: AppHandle, state: State<'_, AppState>) -> UiStatusSnapshot {
    if let Ok(mut s) = state.session.snapshot.lock() {
        s.history.clear();
        save_history(&s.history);
    }
    let snap = state.session.snapshot();
    let _ = app.emit("freeup://state-sync", snap.clone());
    snap
}

#[tauri::command]
fn open_studio(app: AppHandle, tab: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("studio") {
        let _ = win.show();
        let _ = win.set_focus();
        let _ = app.emit("freeup://studio-tab", json!({ "tab": tab }));
    }
    Ok(())
}

#[tauri::command]
fn show_main(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        position_main_near_tray(&win);
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn hide_main(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

#[tauri::command]
fn quit_app(app: AppHandle, state: State<'_, AppState>) {
    state.session.disconnect();
    state.brain.stop();
    app.exit(0);
}

fn setup_tray(app: &AppHandle) -> Result<(), String> {
    let open_hub = MenuItem::with_id(app, "open_hub", "Open FreeUp Hub", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let stop_item = MenuItem::with_id(app, "stop_task", "Stop Current Task", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep1 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let settings_item = MenuItem::with_id(app, "open_settings", "Settings & Models...", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let history_item = MenuItem::with_id(app, "open_history", "History & 6-Clock Telemetry", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let onboard_item = MenuItem::with_id(app, "open_onboarding", "Run Onboarding Wizard", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit FreeUp", true, None::<&str>)
        .map_err(|e| e.to_string())?;

    let menu = Menu::with_items(
        app,
        &[
            &open_hub,
            &stop_item,
            &sep1,
            &settings_item,
            &history_item,
            &onboard_item,
            &sep2,
            &quit_item,
        ],
    )
    .map_err(|e| e.to_string())?;

    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| "missing default window icon".to_string())?;

    TrayIconBuilder::with_id("freeup-tray")
        .icon(icon)
        .tooltip("FreeUp by Tufail Akram — Ready")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let state = app.state::<AppState>();
            match event.id.as_ref() {
                "open_hub" => {
                    if let Some(win) = app.get_webview_window("main") {
                        position_main_near_tray(&win);
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
                "stop_task" => {
                    let _ = state.session.send(SessionCmd::StopTask);
                }
                "open_settings" => {
                    let _ = open_studio(app.clone(), "settings".into());
                }
                "open_history" => {
                    let _ = open_studio(app.clone(), "history".into());
                }
                "open_onboarding" => {
                    let _ = open_studio(app.clone(), "onboarding".into());
                }
                "quit" => {
                    state.session.disconnect();
                    state.brain.stop();
                    app.exit(0);
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.hide();
                    } else {
                        position_main_near_tray(&win);
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
            }
        })
        .build(app)
        .map_err(|e| e.to_string())?;

    Ok(())
}

fn setup_shortcuts(app: &AppHandle, talk_key: &str, hub_key: &str) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let talk_str = talk_key.to_string();
    let talk_fallback = "Ctrl+Shift+Space".to_string();
    let chosen_talk = if gs.register(talk_str.as_str()).is_ok() {
        talk_str
    } else if gs.register(talk_fallback.as_str()).is_ok() {
        talk_fallback
    } else {
        String::new()
    };

    let hub_str = hub_key.to_string();
    let _ = gs.register(hub_str.as_str());

    // Handler registered once in plugin builder below using app settings
    let _ = chosen_talk;
}

#[cfg(windows)]
struct SingleInstanceGuard(windows::Win32::Foundation::HANDLE);

#[cfg(windows)]
impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            unsafe {
                let _ = windows::Win32::Foundation::CloseHandle(self.0);
            }
        }
    }
}

#[cfg(windows)]
fn acquire_single_instance() -> Option<SingleInstanceGuard> {
    use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError};
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, SW_SHOW, SetForegroundWindow, ShowWindow};
    use windows::core::w;
    unsafe {
        let Ok(handle) = CreateMutexW(None, false, w!("Local\\FreeUpDesktopSingletonByTufailAkram")) else {
            return Some(SingleInstanceGuard(windows::Win32::Foundation::HANDLE::default()));
        };
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let _ = windows::Win32::Foundation::CloseHandle(handle);
            if let Ok(hwnd) = FindWindowW(None, w!("FreeUp"))
                && !hwnd.0.is_null()
            {
                let _ = ShowWindow(hwnd, SW_SHOW);
                let _ = SetForegroundWindow(hwnd);
            }
            return None;
        }
        Some(SingleInstanceGuard(handle))
    }
}

pub fn run() {
    #[cfg(windows)]
    let _instance_guard = match acquire_single_instance() {
        Some(g) => g,
        None => return,
    };

    let app_state = AppState::new();
    let init_settings = app_state
        .settings
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();

    tauri::Builder::default()
        .manage(app_state)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let lbl = window.label();
                if lbl == "studio" || lbl == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    let state = app.state::<AppState>();
                    let (talk_sc, hub_sc) = state
                        .settings
                        .lock()
                        .map(|s| (s.talk_shortcut.clone(), s.hub_shortcut.clone()))
                        .unwrap_or_else(|_| ("Ctrl+Space".into(), "Ctrl+Shift+U".into()));
                    let pressed_str = shortcut.to_string();
                    if pressed_str.eq_ignore_ascii_case(&hub_sc)
                        || pressed_str.eq_ignore_ascii_case("Control+Shift+KeyU")
                    {
                        if event.state == ShortcutState::Pressed
                            && let Some(win) = app.get_webview_window("main")
                        {
                            if win.is_visible().unwrap_or(false) {
                                let _ = win.hide();
                            } else {
                                position_main_near_tray(&win);
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                        return;
                    }
                    let _ = talk_sc;
                    match event.state {
                        ShortcutState::Pressed => {
                            let _ = state.session.send(SessionCmd::StartListening);
                        }
                        ShortcutState::Released => {
                            let _ = state.session.send(SessionCmd::StopListening);
                        }
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let handle = app.handle();
            configure_overlay_windows(handle, init_settings.let_model_see_freeup);
            if let Some(main_win) = handle.get_webview_window("main") {
                position_main_near_tray(&main_win);
            }
            let _ = setup_tray(handle);
            setup_shortcuts(handle, &init_settings.talk_shortcut, &init_settings.hub_shortcut);

            let state = handle.state::<AppState>();
            let has_openai = brain_mgr::has_effective_key("OPENAI_API_KEY");
            if !init_settings.onboarded {
                if let Some(studio) = handle.get_webview_window("studio") {
                    let _ = studio.show();
                    let _ = studio.set_focus();
                }
            } else if init_settings.disclosure_covered(false, has_openai) {
                let h = handle.clone();
                std::thread::spawn(move || {
                    let st = h.state::<AppState>();
                    let _ = ensure_connected_inner(&h, &st);
                });
            }
            let _ = state;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_bootstrap_state,
            save_settings,
            connect_session,
            disconnect_session,
            ask_task,
            start_listening,
            stop_listening,
            toggle_live,
            reply_confirm,
            stop_task,
            insert_answer,
            clear_drawings,
            test_voice,
            test_microphone,
            find_working_microphone,
            save_api_key,
            delete_api_key,
            check_api_key,
            list_running_apps,
            get_readiness,
            detect_agent_clis,
            run_doctor,
            get_speech_models,
            install_speech_model,
            remove_speech_model,
            save_app_note,
            remove_app_notes,
            save_routine,
            delete_routine,
            clear_history,
            open_studio,
            show_main,
            hide_main,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FreeUp Desktop");
}
