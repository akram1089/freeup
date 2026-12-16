//! Persistent Windows desktop session manager: connects to the local FreeUp
//! brain WebSocket, streams Windows.Graphics.Capture frames & UIA element tables,
//! runs Push-to-Talk WASAPI/WinMM mic capture, drives the Orbital Cursor & Guide
//! overlay, handles non-activating Confirmation Pills, and logs 6-clock telemetry.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use freeup_client_core::plan::Mapping;
use freeup_client_core::privacy::{CaptureScope, TargetBinding, private_display};
use freeup_client_core::protocol::{DESKTOP_CAPABILITIES, Mode, Point};
use freeup_client_core::safety::ConfirmPolicy;
use freeup_client_core::session::{Client, ClientConfig, SessionNotification};
use freeup_client_core::transport::WsTransport;
use freeup_lines::commands::{Parsed, parse_line};
use freeup_windows::win;
use freeup_windows::win::audio::{AudioPlayer, MicCapture};
use freeup_windows::win::desktop;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};
use windows::Win32::Foundation::POINT;
use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

use crate::crypto_hmac;
use crate::state::{
    AppSettings, StepRecord, TaskRecord, humanize_command, load_history, load_routines,
    now_epoch_ms, save_history,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiStatusSnapshot {
    pub status: String,         // "off" | "connecting" | "connected" | "unreachable"
    pub buddy_state: String,    // "idle" | "listening" | "thinking" | "working" | "waiting" | "paused" | "error" | "done"
    pub label: String,
    pub detail: Option<String>,
    pub brain_note: Option<String>,
    pub session_id: Option<String>,
    pub provider: Option<String>,
    pub decider: Option<String>,
    pub voice_local: bool,
    pub live: bool,
    pub live_detail: Option<String>,
    pub listening: bool,
    pub answer: Option<String>,
    pub last_error: Option<String>,
    pub current_task: Option<TaskRecord>,
    pub history: Vec<TaskRecord>,
}

impl Default for UiStatusSnapshot {
    fn default() -> Self {
        Self {
            status: "off".into(),
            buddy_state: "idle".into(),
            label: "Idle".into(),
            detail: None,
            brain_note: None,
            session_id: None,
            provider: None,
            decider: None,
            voice_local: false,
            live: false,
            live_detail: None,
            listening: false,
            answer: None,
            last_error: None,
            current_task: None,
            history: load_history(),
        }
    }
}

pub enum SessionCmd {
    Ask {
        text: String,
        replay: bool,
        routine_only: bool,
    },
    StartListening,
    StopListening,
    SetLive {
        on: bool,
        speak: bool,
        provider: Option<String>,
    },
    ConfirmReply {
        confirm_id: String,
        approved: bool,
    },
    StopTask,
    InsertAnswer(String),
    ClearDrawings,
    TaskAction {
        kind: String,
        task_id: Value,
    },
    SyncSettings(Box<AppSettings>),
    Disconnect,
}

pub struct SessionManager {
    tx: Mutex<Option<Sender<SessionCmd>>>,
    stop_flag: Mutex<Option<Arc<AtomicBool>>>,
    pub snapshot: Arc<Mutex<UiStatusSnapshot>>,
}

impl Default for SessionManager {
    fn default() -> Self {
        Self {
            tx: Mutex::new(None),
            stop_flag: Mutex::new(None),
            snapshot: Arc::new(Mutex::new(UiStatusSnapshot::default())),
        }
    }
}

impl SessionManager {
    pub fn snapshot(&self) -> UiStatusSnapshot {
        self.snapshot.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn send(&self, cmd: SessionCmd) -> Result<(), String> {
        let guard = self.tx.lock().map_err(|_| "session lock poisoned")?;
        if let Some(tx) = guard.as_ref() {
            tx.send(cmd).map_err(|_| "session is offline".to_string())
        } else {
            Err("Not connected to FreeUp brain.".into())
        }
    }

    pub fn disconnect(&self) {
        if let Ok(mut flag) = self.stop_flag.lock()
            && let Some(f) = flag.take()
        {
            f.store(true, Ordering::SeqCst);
        }
        if let Ok(mut guard) = self.tx.lock()
            && let Some(tx) = guard.take()
        {
            let _ = tx.send(SessionCmd::Disconnect);
        }
        if let Ok(mut s) = self.snapshot.lock() {
            s.status = "off".into();
            s.buddy_state = "idle".into();
            s.listening = false;
            s.live = false;
            s.session_id = None;
        }
    }

    pub fn connect(
        &self,
        app: AppHandle,
        settings: AppSettings,
        owner_token: Option<String>,
        brain_note: Option<String>,
    ) -> Result<(), String> {
        self.disconnect();

        let (cmd_tx, cmd_rx) = channel::<SessionCmd>();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_clone = Arc::clone(&stop_flag);
        let snap = Arc::clone(&self.snapshot);

        {
            let mut s = snap.lock().map_err(|_| "snapshot poisoned")?;
            s.status = "connecting".into();
            s.brain_note = brain_note;
            s.last_error = None;
        }
        let _ = app.emit("freeup://state-sync", self.snapshot());

        *self.tx.lock().map_err(|_| "tx poisoned")? = Some(cmd_tx);
        *self.stop_flag.lock().map_err(|_| "flag poisoned")? = Some(stop_flag);

        std::thread::Builder::new()
            .name("freeup-session".into())
            .spawn(move || {
                run_session_thread(app, settings, owner_token, cmd_rx, stop_clone, snap);
            })
            .map_err(|e| format!("Failed to start session thread: {e}"))?;

        Ok(())
    }
}

fn current_cursor() -> Point {
    let mut pt = POINT::default();
    // SAFETY: GetCursorPos writes current physical cursor coordinates.
    unsafe {
        let _ = GetCursorPos(&mut pt);
    }
    Point {
        x: pt.x as f64,
        y: pt.y as f64,
    }
}

fn map_label_to_buddy(label: &str) -> &'static str {
    match label {
        "Listening" => "listening",
        "Thinking" => "thinking",
        "Working" => "working",
        "Waiting for you" => "waiting",
        "Paused" => "paused",
        "Error" => "error",
        "Done" => "done",
        _ => "idle",
    }
}

fn map_frame_val(val: f64, origin: f64, span: f64, px_total: u32) -> f64 {
    if px_total == 0 {
        return val;
    }
    origin + (val / px_total as f64) * span
}

fn run_session_thread(
    app: AppHandle,
    mut settings: AppSettings,
    owner_token: Option<String>,
    cmd_rx: Receiver<SessionCmd>,
    stop_flag: Arc<AtomicBool>,
    snap: Arc<Mutex<UiStatusSnapshot>>,
) {
    let emit_sync = |snap: &Arc<Mutex<UiStatusSnapshot>>| {
        if let Ok(s) = snap.lock() {
            let _ = app.emit("freeup://state-sync", s.clone());
        }
    };

    if let Err(e) = win::init() {
        // RPC_E_CHANGED_MODE is fine if COM already exists on thread, otherwise report
        if !e.contains("0x80010106") {
            if let Ok(mut s) = snap.lock() {
                s.status = "unreachable".into();
                s.brain_note = Some(e);
            }
            emit_sync(&snap);
            return;
        }
    }

    let target: Option<TargetBinding> = if settings.capture_mode == "app" && !settings.private_app.trim().is_empty() {
        match win::find_target(settings.private_app.trim()) {
            Ok(t) => Some(t),
            Err(e) => {
                if let Ok(mut s) = snap.lock() {
                    s.status = "unreachable".into();
                    s.brain_note = Some(format!("Private mode target unavailable: {e}"));
                }
                emit_sync(&snap);
                return;
            }
        }
    } else {
        None
    };

    let effective_mode = Mode::parse(settings.effective_mode()).unwrap_or(Mode::DryRun);
    let backends = match win::backends(target, effective_mode == Mode::Background) {
        Ok(b) => b,
        Err(e) => {
            if let Ok(mut s) = snap.lock() {
                s.status = "unreachable".into();
                s.brain_note = Some(e);
            }
            emit_sync(&snap);
            return;
        }
    };

    let monitor = match win::monitor::Monitor::start() {
        Ok(m) => m,
        Err(e) => {
            if let Ok(mut s) = snap.lock() {
                s.status = "unreachable".into();
                s.brain_note = Some(e);
            }
            emit_sync(&snap);
            return;
        }
    };

    let mut cfg = ClientConfig::new("freeup-desktop/0.1");
    cfg.mode = effective_mode;
    cfg.drive_consent = settings.drive_consent;
    cfg.confirm = if settings.confirm_risky {
        ConfirmPolicy::Interactive
    } else {
        ConfirmPolicy::Approve
    };
    cfg.confirmations = Some(settings.confirm_risky);
    cfg.app_notes = Some(settings.app_notes_enabled);
    cfg.capture = Some(if target.is_some() { "app" } else { "screen" }.into());
    cfg.persistent = true;

    let mut caps: Vec<String> = DESKTOP_CAPABILITIES
        .iter()
        .filter(|c| **c != "draw.visible" || settings.drawings_visible)
        .map(|s| (*s).to_string())
        .collect();
    if target.is_none() {
        caps.retain(|c| c != "ax.elements");
    }
    cfg.capabilities = caps;

    let mut modes = vec![Mode::DryRun, Mode::Background, Mode::Guide];
    if settings.drive_consent {
        modes.push(Mode::Drive);
    }
    cfg.available_modes = Some(modes);

    if let Some(binding) = target {
        let display = match backends.capture.displays().as_slice() {
            [] => 1,
            [only] => only.id,
            displays => private_display(binding, displays, &backends.capture.windows()).unwrap_or(1),
        };
        cfg.scope = CaptureScope::Private {
            display,
            binding,
            name: settings.private_app.trim().to_string(),
        };
    }

    let owner_nonce = owner_token.as_ref().map(|_| crypto_hmac::random_hex(24));
    if let (Some(tok), Some(nonce)) = (owner_token.as_ref(), owner_nonce.as_ref()) {
        cfg.owner_nonce = Some(nonce.clone());
        cfg.owner_proof = Some(crypto_hmac::owner_proof(tok, "freeup owner app\n", nonce));
    }

    let transport = match WsTransport::connect(&settings.brain_url, Duration::from_secs(5)) {
        Ok(t) => t,
        Err(e) => {
            if let Ok(mut s) = snap.lock() {
                s.status = "unreachable".into();
                s.brain_note = Some(e);
            }
            emit_sync(&snap);
            return;
        }
    };

    let (notif_tx, notif_rx) = channel::<SessionNotification>();
    let mut client = Client::new(cfg, transport, backends);
    client.draw_paused = !settings.drawing_on;
    client.set_user_monitor(Box::new(move || monitor.drain()));
    client.set_observer(move |n| {
        let _ = notif_tx.send(n);
    });

    let created = match client.start(Duration::from_secs(6)) {
        Ok(c) => c,
        Err(e) => {
            if let Ok(mut s) = snap.lock() {
                s.status = "unreachable".into();
                s.brain_note = Some(e);
            }
            emit_sync(&snap);
            return;
        }
    };

    // Verify brain owner proof if FreeUp started the brain
    if let (Some(tok), Some(nonce)) = (owner_token.as_ref(), owner_nonce.as_ref()) {
        let expected = crypto_hmac::owner_proof(tok, "freeup owner brain\n", nonce);
        let ok = created
            .owner_proof
            .as_deref()
            .is_some_and(|got| crypto_hmac::constant_time_eq(got, &expected));
        if !ok {
            if let Ok(mut s) = snap.lock() {
                s.status = "unreachable".into();
                s.brain_note = Some("Brain owner proof mismatch — refused unverified endpoint.".into());
            }
            emit_sync(&snap);
            return;
        }
    }

    // Push memory & routines if supported
    if settings.memory_enabled && !settings.memory_text.trim().is_empty() {
        let _ = client.send_memory(settings.memory_text.trim());
    }
    if created.routines == Some(true) {
        let routines = load_routines();
        if !routines.is_empty()
            && let Ok(val) = serde_json::to_value(&routines)
        {
            let _ = client.send_routines(val);
        }
    }

    let _ = client.capture_once();

    {
        if let Ok(mut s) = snap.lock() {
            s.status = "connected".into();
            s.buddy_state = "idle".into();
            s.label = "Ready".into();
            s.session_id = Some(created.session.clone());
            s.provider = created.provider.clone();
            s.decider = created.decider.clone();
            s.voice_local = created.voice_local.unwrap_or(false);
            s.brain_note = None;
        }
    }
    emit_sync(&snap);
    let _ = app.emit(
        "freeup://overlay-state",
        json!({ "state": "idle", "visible": settings.show_buddy, "followCursor": settings.follow_cursor }),
    );

    let audio_player = AudioPlayer::start().ok();
    let mut active_mic: Option<(MicCapture, Receiver<win::audio::AudioChunkEvent>)> = None;
    let mut mic_bytes_sent: usize = 0;
    let mut mic_started_at: Option<Instant> = None;
    let mut last_frame_at = Instant::now();
    let mut last_cursor = current_cursor();
    let mut last_cursor_emit = Instant::now();
    let mut last_frame_mapping: Option<Mapping> = client.mapping_for(None);

    while !stop_flag.load(Ordering::SeqCst) {
        // 1. Drain commands from Desktop UI / global hotkeys
        while let Ok(cmd) = cmd_rx.try_recv() {
            match cmd {
                SessionCmd::Disconnect => {
                    stop_flag.store(true, Ordering::SeqCst);
                    break;
                }
                SessionCmd::Ask {
                    text,
                    replay,
                    routine_only,
                } => {
                    let _ = client.capture_once();
                    last_frame_at = Instant::now();
                    if let Err(e) = client.send_text_opts(&text, replay, routine_only) {
                        if let Ok(mut s) = snap.lock() {
                            s.last_error = Some(e);
                        }
                        emit_sync(&snap);
                    }
                }
                SessionCmd::StartListening => {
                    if active_mic.is_none() {
                        desktop::stop_speaking();
                        match MicCapture::start(settings.mic_device_id) {
                            Ok(pair) => {
                                active_mic = Some(pair);
                                mic_bytes_sent = 0;
                                mic_started_at = Some(Instant::now());
                                if let Ok(mut s) = snap.lock() {
                                    s.listening = true;
                                    s.buddy_state = "listening".into();
                                    s.label = "Listening".into();
                                    s.last_error = None;
                                }
                                emit_sync(&snap);
                                let _ = app.emit(
                                    "freeup://overlay-state",
                                    json!({ "state": "listening", "visible": settings.show_buddy }),
                                );
                            }
                            Err(e) => {
                                if let Ok(mut s) = snap.lock() {
                                    s.last_error = Some(e);
                                    s.buddy_state = "error".into();
                                    s.label = "Mic Error".into();
                                }
                                emit_sync(&snap);
                            }
                        }
                    }
                }
                SessionCmd::StopListening => {
                    if let Some((cap, rx)) = active_mic.take() {
                        while let Ok(chunk) = rx.try_recv() {
                            mic_bytes_sent += chunk.pcm16.len();
                            let _ = client.send_audio_chunk(&chunk.pcm16);
                        }
                        drop(cap);
                        while let Ok(chunk) = rx.try_recv() {
                            mic_bytes_sent += chunk.pcm16.len();
                            let _ = client.send_audio_chunk(&chunk.pcm16);
                        }
                        let held_ms = mic_started_at.take().map(|t| t.elapsed().as_millis()).unwrap_or(0);
                        let _ = app.emit("freeup://mic-level", 0.0f64);

                        if mic_bytes_sent == 0 {
                            let msg = if held_ms >= 280 {
                                "Selected microphone sent no audio frames (it may be disconnected, sleeping, or muted). Switch to 'Microphone Array (Realtek)' or click Auto-Detect Mic."
                            } else {
                                "Tap was too brief for audio capture — tap once to start & tap again to finish, or hold Ctrl+Space longer."
                            };
                            if let Ok(mut s) = snap.lock() {
                                s.listening = false;
                                s.buddy_state = "error".into();
                                s.label = "No Mic Audio".into();
                                s.last_error = Some(msg.into());
                            }
                            emit_sync(&snap);
                            let _ = app.emit(
                                "freeup://overlay-state",
                                json!({ "state": "error", "error": msg, "visible": settings.show_buddy }),
                            );
                        } else {
                            // Kick off speech-to-text immediately, then capture latest frame in parallel
                            let _ = client.send_audio_end();
                            if client.capture_once().is_ok() {
                                last_frame_mapping = client.mapping_for(None);
                                last_frame_at = Instant::now();
                            }
                            if let Ok(mut s) = snap.lock() {
                                s.listening = false;
                                s.buddy_state = "thinking".into();
                                s.label = "Thinking".into();
                            }
                            emit_sync(&snap);
                            let _ = app.emit(
                                "freeup://overlay-state",
                                json!({ "state": "thinking", "visible": settings.show_buddy }),
                            );
                        }
                        mic_bytes_sent = 0;
                    }
                }
                SessionCmd::SetLive { on, speak, provider } => {
                    if on {
                        let _ = client.capture_once();
                        let _ = client.send_live_start(provider.as_deref(), speak);
                    } else {
                        let _ = client.send_live_stop();
                    }
                }
                SessionCmd::ConfirmReply { confirm_id, approved } => {
                    let _ = client.send_confirm_reply(&confirm_id, approved);
                    if let Some(win) = app.get_webview_window("confirm") {
                        let _ = win.hide();
                    }
                }
                SessionCmd::StopTask => {
                    active_mic.take();
                    desktop::stop_speaking();
                    if let Some(p) = audio_player.as_ref() {
                        p.clear();
                    }
                    let _ = client.stop_now();
                    let _ = client.send_live_stop();
                    if let Some(win) = app.get_webview_window("confirm") {
                        let _ = win.hide();
                    }
                    if let Ok(mut s) = snap.lock() {
                        s.listening = false;
                        s.live = false;
                        s.buddy_state = "paused".into();
                        s.label = "Paused".into();
                    }
                    emit_sync(&snap);
                }
                SessionCmd::InsertAnswer(text) => {
                    let _ = client.send_answer_insert(&text);
                }
                SessionCmd::ClearDrawings => {
                    let _ = client.send_draw_event("cleared", Vec::new(), "user");
                    let _ = app.emit("freeup://overlay-draw", json!({ "verb": "clear" }));
                }
                SessionCmd::TaskAction { kind, task_id } => {
                    let _ = client.send_task_action(&kind, task_id);
                }
                SessionCmd::SyncSettings(next) => {
                    let next = *next;
                    client.draw_paused = !next.drawing_on;
                    settings = next;
                    let _ = app.emit(
                        "freeup://overlay-state",
                        json!({ "visible": settings.show_buddy, "followCursor": settings.follow_cursor }),
                    );
                }
            }
        }
        if stop_flag.load(Ordering::SeqCst) {
            break;
        }

        // 2. Stream audio chunks from active microphone
        if let Some((_, rx)) = active_mic.as_ref() {
            let mut latest_level = None;
            while let Ok(chunk) = rx.try_recv() {
                mic_bytes_sent += chunk.pcm16.len();
                latest_level = Some(chunk.level);
                let _ = client.send_audio_chunk(&chunk.pcm16);
            }
            if let Some(lvl) = latest_level {
                let _ = app.emit("freeup://mic-level", lvl);
            }
        }

        // 3. Poll low-level Windows input hooks (Esc twice + takeover)
        if let Err(e) = client.poll_user() {
            if let Ok(mut s) = snap.lock() {
                s.last_error = Some(e);
            }
            emit_sync(&snap);
            break;
        }

        // 4. Pump WebSocket events (8 ms keeps UI/mic responsive with minimal CPU)
        match client.pump(Duration::from_millis(8)) {
            Ok(_) => {}
            Err(e) => {
                if let Ok(mut s) = snap.lock() {
                    s.status = "unreachable".into();
                    s.brain_note = Some(e);
                    s.buddy_state = "error".into();
                }
                emit_sync(&snap);
                break;
            }
        }

        // 5. Process all SessionNotifications for UI & Overlay
        let mut needs_sync = false;
        while let Ok(n) = notif_rx.try_recv() {
            match n {
                SessionNotification::Label(l) => {
                    let buddy = map_label_to_buddy(&l.label);
                    if let Ok(mut s) = snap.lock() {
                        let display_buddy = if s.listening && (buddy == "idle" || buddy == "listening") {
                            "listening"
                        } else if !s.listening && buddy == "listening" {
                            "idle"
                        } else {
                            buddy
                        };
                        s.buddy_state = display_buddy.into();
                        s.label = if display_buddy == "idle" {
                            "Ready".into()
                        } else {
                            l.label.clone()
                        };
                        s.detail = l.detail.clone();
                        let _ = app.emit(
                            "freeup://overlay-state",
                            json!({ "state": display_buddy, "label": s.label, "visible": settings.show_buddy }),
                        );
                    }
                    needs_sync = true;
                }
                SessionNotification::Say(text) => {
                    if let Ok(mut s) = snap.lock() {
                        s.answer = Some(text.clone());
                    }
                    let _ = app.emit("freeup://overlay-bubble", json!({ "text": text }));
                    if settings.voice_on && settings.voice_engine == "system" {
                        desktop::speak_local(&text, settings.voice_rate);
                    }
                    needs_sync = true;
                }
                SessionNotification::Error(err) => {
                    if let Ok(mut s) = snap.lock() {
                        s.last_error = Some(err.message.clone());
                        s.buddy_state = "error".into();
                        s.label = "Error".into();
                    }
                    let _ = app.emit(
                        "freeup://overlay-state",
                        json!({ "state": "error", "error": err.message, "visible": settings.show_buddy }),
                    );
                    needs_sync = true;
                }
                SessionNotification::SafetyStarted { event, global_target } => {
                    if let Some([x, y]) = global_target {
                        let _ = app.emit(
                            "freeup://overlay-target",
                            json!({ "x": x, "y": y, "state": "working", "cmdId": event.cmd_id }),
                        );
                    }
                }
                SessionNotification::SafetyFinished(ev) => {
                    if ev.withdrawn == Some(true) {
                        let _ = app.emit("freeup://overlay-target", json!({ "withdrawn": true }));
                    }
                }
                SessionNotification::CommandQueued { cmd, global_target } => {
                    if let Some([x, y]) = global_target {
                        let _ = app.emit(
                            "freeup://overlay-target",
                            json!({ "x": x, "y": y, "state": "working", "cmdId": cmd.cmd_id }),
                        );
                    }
                    if let Ok(mut s) = snap.lock()
                        && let Some(t) = s.current_task.as_mut()
                    {
                        let step = StepRecord {
                            id: cmd.cmd_id.clone(),
                            line: cmd.line.clone(),
                            text: humanize_command(&cmd.line),
                            status: "active".into(),
                            ok: true,
                            via: String::new(),
                            ..Default::default()
                        };
                        t.steps.push(step);
                    }
                    needs_sync = true;
                }
                SessionNotification::CommandFinished(res) => {
                    if let Ok(mut s) = snap.lock() {
                        let via = res
                            .observed
                            .as_ref()
                            .and_then(|v| v.get("via"))
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string();
                        if let Some(t) = s.current_task.as_mut()
                            && let Some(step) = t.steps.iter_mut().find(|st| st.id == res.cmd_id)
                        {
                            step.ok = res.ok;
                            step.via = via;
                            step.status = if res.ok { "done".into() } else { "failed".into() };
                        }
                    }
                    needs_sync = true;
                }
                SessionNotification::ConfirmRequest { request, global_target } => {
                    let _ = app.emit(
                        "freeup://confirm-request",
                        json!({
                            "confirmId": request.confirm_id,
                            "cmdId": request.cmd_id,
                            "summary": request.summary,
                            "countdownS": settings.countdown_s.max(1),
                            "target": global_target,
                        }),
                    );
                    if let Some(win) = app.get_webview_window("confirm") {
                        if let Some([tx, ty]) = global_target {
                            let px = (tx as i32 - 220).max(20);
                            let py = (ty as i32 + 34).max(20);
                            let _ = win.set_position(PhysicalPosition::new(px, py));
                        }
                        let _ = win.show();
                    }
                    if let Ok(mut s) = snap.lock() {
                        s.buddy_state = "waiting".into();
                        s.label = "Waiting for you".into();
                    }
                    needs_sync = true;
                }
                SessionNotification::InkDraw { draw, mapping } => {
                    let m = mapping.or(last_frame_mapping);
                    let mapped = map_ink_draw(&draw, m);
                    let _ = app.emit("freeup://overlay-draw", mapped);
                }
                SessionNotification::DrawLine {
                    raw, mapping, ..
                } => {
                    let m = mapping.or(last_frame_mapping);
                    let w = m.map(|mp| mp.frame[0] as i64);
                    let h = m.map(|mp| mp.frame[1] as i64);
                    if let Some(Parsed::Command(c)) = parse_line(&raw, w, h, 0, None, true) {
                        let mapped = map_parsed_draw(&c.verb, &c.args, m);
                        let _ = app.emit("freeup://overlay-draw", mapped);
                    }
                }
                SessionNotification::TaskUpdated(tu) => {
                    let run_id = format!("{}/{}", created.session, tu.task_id);
                    if let Ok(mut s) = snap.lock() {
                        let notes: Vec<String> = match &tu.notes {
                            Some(Value::Array(arr)) => arr
                                .iter()
                                .filter_map(|v| v.as_str().map(str::to_string))
                                .collect(),
                            Some(Value::String(st)) if !st.is_empty() => vec![st.clone()],
                            _ => Vec::new(),
                        };
                        let finished = tu.state == "done" || tu.state == "stopped";
                        if s.current_task.as_ref().is_some_and(|t| t.run == run_id) {
                            if let Some(t) = s.current_task.as_mut() {
                                t.state = tu.state.clone();
                                t.title = tu.title.clone();
                                if !notes.is_empty() {
                                    t.notes = notes.clone();
                                }
                                if let Some(r) = &tu.routine {
                                    t.routine_candidate = serde_json::to_value(r).ok();
                                }
                                if finished {
                                    t.ended_ms.get_or_insert_with(now_epoch_ms);
                                }
                            }
                            if finished {
                                if let Some(done_task) = s.current_task.take() {
                                    if let Some(existing) = s.history.iter_mut().find(|h| h.run == done_task.run) {
                                        *existing = done_task;
                                    } else {
                                        s.history.insert(0, done_task);
                                    }
                                    s.history.truncate(200);
                                    save_history(&s.history);
                                }
                                if tu.state == "done" {
                                    s.buddy_state = "done".into();
                                    let _ = app.emit(
                                        "freeup://overlay-state",
                                        json!({ "state": "done", "visible": settings.show_buddy }),
                                    );
                                }
                            }
                        } else {
                            let rec = TaskRecord {
                                id: format!("task-{}", now_epoch_ms()),
                                run: run_id.clone(),
                                title: tu.title.clone(),
                                state: tu.state.clone(),
                                started_ms: now_epoch_ms(),
                                ended_ms: finished.then(now_epoch_ms),
                                mode: effective_mode.as_str().to_string(),
                                notes,
                                steps: Vec::new(),
                                routine_candidate: tu.routine.as_ref().and_then(|r| serde_json::to_value(r).ok()),
                            };
                            if finished {
                                s.history.insert(0, rec);
                                s.history.truncate(200);
                                save_history(&s.history);
                            } else {
                                s.current_task = Some(rec);
                            }
                        }
                    }
                    needs_sync = true;
                }
                SessionNotification::ClockReport(cr) => {
                    if let Ok(mut s) = snap.lock() {
                        let apply_clock = |step: &mut StepRecord| {
                            step.see = cr.obs;
                            step.send = cr.net;
                            step.think = cr.inf;
                            step.act = cr.disp;
                            step.app = cr.app;
                            step.check = cr.fb;
                        };
                        if let Some(t) = s.current_task.as_mut()
                            && let Some(step) = t.steps.iter_mut().find(|st| st.id == cr.cmd_id)
                        {
                            apply_clock(step);
                        } else {
                            for t in &mut s.history {
                                if let Some(step) = t.steps.iter_mut().find(|st| st.id == cr.cmd_id) {
                                    apply_clock(step);
                                    break;
                                }
                            }
                            save_history(&s.history);
                        }
                    }
                    needs_sync = true;
                }
                SessionNotification::LiveState(ls) => {
                    if let Ok(mut s) = snap.lock() {
                        s.live = ls.on;
                        s.live_detail = ls.error.clone().or(ls.provider.clone());
                        if let Some(err) = ls.error {
                            s.last_error = Some(err);
                        }
                    }
                    needs_sync = true;
                }
                SessionNotification::LiveTranscript(lt) => {
                    let _ = app.emit("freeup://live-transcript", lt);
                }
                SessionNotification::LiveActivity(la) => {
                    let _ = app.emit("freeup://live-activity", la);
                }
                SessionNotification::VoiceOut(pcm) => {
                    if settings.voice_on
                        && let Some(player) = audio_player.as_ref()
                    {
                        player.push(pcm);
                    }
                }
                SessionNotification::InputNack(_) => {
                    if let Some(win) = app.get_webview_window("confirm") {
                        let _ = win.hide();
                    }
                    active_mic.take();
                    desktop::stop_speaking();
                    needs_sync = true;
                }
                SessionNotification::SessionCreated(_) => {}
            }
        }
        if needs_sync {
            emit_sync(&snap);
        }

        // 6. Track pointer for Orbital Cursor & periodic capture refresh
        let cur = current_cursor();
        if (cur.x - last_cursor.x).abs() > 1.5 || (cur.y - last_cursor.y).abs() > 1.5 {
            last_cursor = cur;
            if settings.follow_cursor && last_cursor_emit.elapsed() >= Duration::from_millis(16) {
                last_cursor_emit = Instant::now();
                let _ = app.emit("freeup://cursor-move", json!({ "x": cur.x, "y": cur.y }));
            }
        }

        let active_now = snap
            .lock()
            .ok()
            .is_some_and(|s| s.current_task.is_some() || s.live);
        let interval = if active_now {
            Duration::from_millis(400)
        } else {
            Duration::from_millis(2500)
        };
        // Skip background capture while mic is streaming audio so STT chunks never stall
        if active_mic.is_none() && last_frame_at.elapsed() >= interval {
            if client.capture_once().is_ok() {
                last_frame_mapping = client.mapping_for(None);
            }
            last_frame_at = Instant::now();
        }
    }

    let _ = client.release_input();
    if let Ok(mut s) = snap.lock() {
        if s.status == "connected" {
            s.status = "off".into();
        }
        s.listening = false;
        s.live = false;
    }
    emit_sync(&snap);
}

fn map_ink_draw(draw: &freeup_protocol::brain::InkDraw, mapping: Option<Mapping>) -> Value {
    let mut obj = draw.params.clone();
    if let Some(m) = mapping {
        let map_x = |v: f64| map_frame_val(v, m.region[0], m.region[2], m.frame[0]);
        let map_y = |v: f64| map_frame_val(v, m.region[1], m.region[3], m.frame[1]);
        for key in ["x", "x1", "x2"] {
            if let Some(v) = obj.get(key).and_then(Value::as_f64) {
                obj.insert(key.into(), json!(map_x(v)));
            }
        }
        for key in ["y", "y1", "y2"] {
            if let Some(v) = obj.get(key).and_then(Value::as_f64) {
                obj.insert(key.into(), json!(map_y(v)));
            }
        }
        if let Some(v) = obj.get("w").and_then(Value::as_f64)
            && m.frame[0] > 0
        {
            obj.insert("w".into(), json!(v * m.region[2] / m.frame[0] as f64));
        }
        if let Some(v) = obj.get("h").and_then(Value::as_f64)
            && m.frame[1] > 0
        {
            obj.insert("h".into(), json!(v * m.region[3] / m.frame[1] as f64));
        }
        if let Some(v) = obj.get("r").and_then(Value::as_f64)
            && m.frame[0] > 0
        {
            obj.insert("r".into(), json!(v * m.region[2] / m.frame[0] as f64));
        }
    }
    json!({
        "verb": serde_json::to_value(draw.shape).unwrap_or(json!("rect")),
        "args": obj,
        "color": draw.color,
        "ttlMs": draw.ttl_ms,
    })
}

fn map_parsed_draw(verb: &str, args: &serde_json::Map<String, Value>, mapping: Option<Mapping>) -> Value {
    let mut obj = args.clone();
    if let Some(m) = mapping {
        let map_x = |v: f64| map_frame_val(v, m.region[0], m.region[2], m.frame[0]);
        let map_y = |v: f64| map_frame_val(v, m.region[1], m.region[3], m.frame[1]);
        for key in ["x", "x1", "x2"] {
            if let Some(v) = obj.get(key).and_then(Value::as_f64) {
                obj.insert(key.into(), json!(map_x(v)));
            }
        }
        for key in ["y", "y1", "y2"] {
            if let Some(v) = obj.get(key).and_then(Value::as_f64) {
                obj.insert(key.into(), json!(map_y(v)));
            }
        }
        if let Some(v) = obj.get("w").and_then(Value::as_f64)
            && m.frame[0] > 0
        {
            obj.insert("w".into(), json!(v * m.region[2] / m.frame[0] as f64));
        }
        if let Some(v) = obj.get("h").and_then(Value::as_f64)
            && m.frame[1] > 0
        {
            obj.insert("h".into(), json!(v * m.region[3] / m.frame[1] as f64));
        }
        if let Some(v) = obj.get("r").and_then(Value::as_f64)
            && m.frame[0] > 0
        {
            obj.insert("r".into(), json!(v * m.region[2] / m.frame[0] as f64));
        }
        if let Some(pts) = obj.get("points").and_then(Value::as_array) {
            let mapped: Vec<Value> = pts
                .iter()
                .filter_map(|p| {
                    let arr = p.as_array()?;
                    let x = arr.first()?.as_f64()?;
                    let y = arr.get(1)?.as_f64()?;
                    Some(json!([map_x(x), map_y(y)]))
                })
                .collect();
            obj.insert("points".into(), Value::Array(mapped));
        }
    }
    json!({
        "verb": verb,
        "args": obj,
    })
}
