import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  CornerDownLeft,
  Eye,
  EyeOff,
  History,
  Loader2,
  Mic,
  MicOff,
  Minus,
  MousePointer,
  PenTool,
  Play,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import type {
  AppSettings,
  BootstrapPayload,
  LiveTranscriptEvent,
  TaskRecord,
  UiStatusSnapshot,
} from "../types";
import { OrbitalLogo } from "./OrbitalLogo";

const MODES: Array<{
  id: AppSettings["mode"];
  label: string;
  hint: string;
}> = [
  { id: "dry-run", label: "Dry-run", hint: "Observe & plan without clicking" },
  { id: "background", label: "Safe", hint: "Click safely with confirmation on risky actions" },
  { id: "drive", label: "Drive", hint: "Unattended keyboard & mouse control" },
  { id: "guide", label: "Guide", hint: "Coach visually with overlays (no input)" },
];

export const CommandHub: React.FC = () => {
  const [boot, setBoot] = useState<BootstrapPayload | null>(null);
  const [snap, setSnap] = useState<UiStatusSnapshot | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [prompt, setPrompt] = useState("");
  const [busyAsk, setBusyAsk] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [driveConfirmOpen, setDriveConfirmOpen] = useState(false);
  const [liveCaptions, setLiveCaptions] = useState<LiveTranscriptEvent[]>([]);
  const holdingMicRef = useRef(false);
  const micDownAtRef = useRef(0);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await invoke<BootstrapPayload>("get_bootstrap_state");
      setBoot(data);
      setSnap(data.snapshot);
    } catch (e) {
      setLocalError(String(e));
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();

    const u1 = listen<BootstrapPayload>("freeup://bootstrap-updated", (ev) => {
      setBoot(ev.payload);
      setSnap(ev.payload.snapshot);
    });
    const u2 = listen<UiStatusSnapshot>("freeup://state-sync", (ev) => {
      setSnap(ev.payload);
    });
    const u3 = listen<number>("freeup://mic-level", (ev) => {
      setMicLevel(ev.payload || 0);
    });
    const u4 = listen<LiveTranscriptEvent>("freeup://live-transcript", (ev) => {
      const p = ev.payload;
      if (!p?.text) return;
      setLiveCaptions((prev) => {
        const next = [...prev.slice(-4), p];
        return next;
      });
    });

    return () => {
      void u1.then((f) => f());
      void u2.then((f) => f());
      void u3.then((f) => f());
      void u4.then((f) => f());
    };
  }, [loadBootstrap]);

  // Apply theme dynamically
  useEffect(() => {
    const theme = boot?.settings.theme ?? "dark";
    const resolved =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : theme;
    document.documentElement.setAttribute("data-theme", resolved);
  }, [boot?.settings.theme]);

  const settings = boot?.settings;
  const activeTask = snap?.currentTask ?? null;
  const isWorking = useMemo(() => {
    if (!snap) return false;
    return (
      Boolean(snap.currentTask) ||
      snap.buddyState === "working" ||
      snap.buddyState === "thinking" ||
      snap.buddyState === "waiting"
    );
  }, [snap]);

  const updateSettings = async (patch: Partial<AppSettings>, reconnect = false) => {
    if (!settings) return;
    setLocalError(null);
    try {
      const next = { ...settings, ...patch };
      const res = await invoke<BootstrapPayload>("save_settings", {
        settings: next,
        reconnect,
      });
      setBoot(res);
      setSnap(res.snapshot);
    } catch (e) {
      setLocalError(String(e));
    }
  };

  const handleModeSelect = async (mode: AppSettings["mode"]) => {
    if (!settings) return;
    if (mode === "drive" && !settings.driveConsent) {
      setDriveConfirmOpen(true);
      return;
    }
    setDriveConfirmOpen(false);
    await updateSettings({ mode }, true);
  };

  const handleAsk = async (textOverride?: string, replay = false, routineOnly = false) => {
    const txt = (textOverride ?? prompt).trim();
    if (!txt || busyAsk) return;
    setBusyAsk(true);
    setLocalError(null);
    try {
      await invoke("ask_task", { text: txt, replay, routineOnly });
      if (!textOverride) setPrompt("");
    } catch (e) {
      setLocalError(String(e));
    } finally {
      setBusyAsk(false);
    }
  };

  const handleTalkPointerDown = async (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    setLocalError(null);
    if (snap?.listening) {
      holdingMicRef.current = false;
      try {
        await invoke("stop_listening");
      } catch (err) {
        setLocalError(String(err));
      }
      return;
    }
    holdingMicRef.current = true;
    micDownAtRef.current = performance.now();
    try {
      await invoke("start_listening");
    } catch (err) {
      holdingMicRef.current = false;
      setLocalError(String(err));
      return;
    }
    const onRelease = () => {
      window.removeEventListener("pointerup", onRelease);
      window.removeEventListener("pointercancel", onRelease);
      if (!holdingMicRef.current) return;
      holdingMicRef.current = false;
      const elapsed = performance.now() - micDownAtRef.current;
      // Short click latches listening ON until next click; long hold stops on release
      if (elapsed >= 320) {
        void invoke("stop_listening").catch((err) => setLocalError(String(err)));
      }
    };
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("pointercancel", onRelease);
  };

  const refreshMics = async () => {
    try {
      const readiness = await invoke<BootstrapPayload["readiness"]>("get_readiness");
      setBoot((prev) => (prev ? { ...prev, readiness } : prev));
    } catch (err) {
      setLocalError(String(err));
    }
  };

  const autoDetectMic = async () => {
    setLocalError(null);
    try {
      const id = await invoke<number | null>("find_working_microphone");
      if (id === null || id === undefined) {
        setLocalError("No working microphone delivered audio frames. Check Windows Sound settings.");
        return;
      }
      await updateSettings({ micDeviceId: id }, false);
    } catch (err) {
      setLocalError(String(err));
    }
  };

  const toggleLive = async () => {
    if (!snap) return;
    setLocalError(null);
    try {
      await invoke("toggle_live", { on: !snap.live });
    } catch (e) {
      setLocalError(String(e));
    }
  };

  const handleCopyAnswer = async () => {
    if (!snap?.answer) return;
    try {
      await navigator.clipboard.writeText(snap.answer);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  };

  const statusColor =
    snap?.status === "connected"
      ? "#10B981"
      : snap?.status === "connecting"
        ? "#3B82F6"
        : snap?.status === "unreachable"
          ? "#EF4444"
          : "#64748B";

  const statusText =
    snap?.status === "connected"
      ? snap.label || "Ready"
      : snap?.status === "connecting"
        ? "Connecting..."
        : snap?.status === "unreachable"
          ? "Disconnected"
          : "Standby";

  return (
    <div style={{ width: "100%", height: "100%", padding: 8 }}>
      <div
        className="glass-shell"
        style={{
          width: "100%",
          height: "100%",
          borderRadius: 18,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Draggable Header */}
        <header
          data-tauri-drag-region
          style={{
            padding: "12px 14px 10px",
            borderBottom: "1px solid var(--border-subtle)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            cursor: "grab",
          }}
        >
          <div data-tauri-drag-region style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <OrbitalLogo state={snap?.buddyState ?? "idle"} size={34} micLevel={micLevel} />
            <div data-tauri-drag-region>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span className="font-display" style={{ fontSize: 16, fontWeight: 700 }}>
                  FreeUp
                </span>
                <span className="badge badge-cobalt" style={{ fontSize: 10, padding: "1px 6px" }}>
                  by Tufail Akram
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 1 }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    background: statusColor,
                    boxShadow: `0 0 8px ${statusColor}`,
                  }}
                />
                <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  {statusText}
                  {settings?.privateApp && settings.captureMode === "app"
                    ? ` · ${settings.privateApp}`
                    : ""}
                </span>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
            {snap?.status !== "connected" && (
              <button
                className="btn-icon"
                title="Connect to Brain"
                onClick={() => void invoke("connect_session").catch((e) => setLocalError(String(e)))}
              >
                <Power size={15} style={{ color: "#22D3EE" }} />
              </button>
            )}
            <button
              className="btn-icon"
              title="Open FreeUp Studio & Settings"
              onClick={() => void invoke("open_studio", { tab: "settings" })}
            >
              <Settings size={15} />
            </button>
            <button
              className="btn-icon"
              title="Hide to System Tray"
              onClick={() => void invoke("hide_main")}
            >
              <Minus size={15} />
            </button>
            <button
              className="btn-icon"
              title="Quit FreeUp"
              onClick={() => void invoke("quit_app")}
            >
              <XCircle size={15} />
            </button>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main
          className="scroll-y"
          style={{
            flex: 1,
            padding: "12px 14px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          {/* Disclosure Consent Gate */}
          {boot && !boot.disclosureCovered && (
            <div
              className="glass-card"
              style={{
                padding: "10px 12px",
                borderColor: "rgba(245, 158, 11, 0.5)",
                background: "rgba(245, 158, 11, 0.1)",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#FCD34D", fontWeight: 600, fontSize: 12 }}>
                <ShieldAlert size={15} />
                Review AI Privacy Disclosure to Connect
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                Before streaming screenshots or audio, confirm the recipients in Setup.
              </div>
              <button
                className="btn btn-primary"
                style={{ padding: "5px 10px", fontSize: 12, alignSelf: "flex-start" }}
                onClick={() => void invoke("open_studio", { tab: "onboarding" })}
              >
                Open Setup Wizard
              </button>
            </div>
          )}

          {/* Error Banner */}
          {(localError || snap?.lastError) && (
            <div
              className="glass-card"
              style={{
                padding: "8px 10px",
                borderColor: "rgba(239, 68, 68, 0.45)",
                background: "rgba(239, 68, 68, 0.12)",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                <div style={{ display: "flex", gap: 7, color: "#FCA5A5", fontSize: 11.5 }}>
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{localError || snap?.lastError}</span>
                </div>
                <button
                  className="btn-icon"
                  style={{ width: 22, height: 22 }}
                  onClick={() => setLocalError(null)}
                  title="Dismiss"
                >
                  <XCircle size={13} />
                </button>
              </div>
              {((localError || snap?.lastError || "").toLowerCase().includes("microphone") ||
                (localError || snap?.lastError || "").toLowerCase().includes("no audio")) && (
                <button
                  className="btn btn-primary"
                  style={{ padding: "4px 9px", fontSize: 11, alignSelf: "flex-start" }}
                  onClick={() => void autoDetectMic()}
                >
                  <Sparkles size={11} />
                  Switch to Working Mic Automatically
                </button>
              )}
            </div>
          )}

          {/* Push-to-Talk & Ask Card */}
          <section className="glass-card" style={{ padding: 11, display: "flex", flexDirection: "column", gap: 9 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <button
                className={snap?.listening ? "btn btn-primary" : "btn"}
                style={{
                  flex: 1,
                  position: "relative",
                  overflow: "hidden",
                  justifyContent: "space-between",
                  padding: "8px 12px",
                  borderColor: snap?.listening ? "rgba(34,211,238,0.8)" : undefined,
                  boxShadow: snap?.listening
                    ? `0 0 ${10 + micLevel * 22}px rgba(34,211,238,0.55)`
                    : undefined,
                }}
                onPointerDown={(e) => void handleTalkPointerDown(e)}
                title="Tap once to start & tap again to send — or press and hold to talk"
              >
                {snap?.listening && (
                  <span
                    style={{
                      position: "absolute",
                      left: 0,
                      bottom: 0,
                      height: 3,
                      width: `${Math.max(8, Math.round(micLevel * 100))}%`,
                      background: "linear-gradient(90deg, #22D3EE, #10B981)",
                      transition: "width 60ms linear",
                    }}
                  />
                )}
                <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  {snap?.listening ? <Mic size={15} /> : <MicOff size={15} style={{ color: "#22D3EE" }} />}
                  <span style={{ fontWeight: 600 }}>
                    {snap?.listening ? "Listening... tap or release to send" : "Click or Hold to Talk"}
                  </span>
                </span>
                <span className="kbd-pill">{settings?.talkShortcut || "Ctrl+Space"}</span>
              </button>

              <button
                className={snap?.live ? "btn btn-emerald" : "btn"}
                style={{ padding: "8px 10px" }}
                onClick={() => void toggleLive()}
                title="Toggle real-time Live screen & audio stream"
              >
                <Radio size={14} />
                Live
              </button>
            </div>

            {/* Microphone Selector Bar */}
            {boot && (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Mic size={12} style={{ color: "#22D3EE", flexShrink: 0 }} />
                <select
                  className="input-field"
                  style={{ padding: "4px 8px", fontSize: 11.5, flex: 1 }}
                  value={settings?.micDeviceId ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value;
                    void updateSettings(
                      { micDeviceId: raw === "" ? null : parseInt(raw, 10) },
                      false,
                    );
                  }}
                  title="Choose Windows Microphone Input"
                >
                  <option value="">Mic: System Default</option>
                  {boot.readiness.audioDevices.map((dev) => (
                    <option key={dev.id} value={dev.id}>
                      Mic #{dev.id}: {dev.name}
                    </option>
                  ))}
                </select>
                <button
                  className="btn-icon"
                  style={{ width: 24, height: 24 }}
                  onClick={() => void autoDetectMic()}
                  title="Auto-Detect Working Microphone"
                >
                  <Sparkles size={12} style={{ color: "#22D3EE" }} />
                </button>
                <button
                  className="btn-icon"
                  style={{ width: 24, height: 24 }}
                  onClick={() => void refreshMics()}
                  title="Refresh Microphones"
                >
                  <RefreshCw size={12} />
                </button>
              </div>
            )}

            {/* Whisper-local warning with 1-click Gemini Speech switch */}
            {boot && settings?.voiceLocal && !settings.sttModel && !boot.speechModels.runtimeAvailable && (
              <div
                style={{
                  padding: "6px 9px",
                  borderRadius: 8,
                  background: "rgba(245, 158, 11, 0.12)",
                  border: "1px solid rgba(245, 158, 11, 0.4)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  fontSize: 11,
                }}
              >
                <span style={{ color: "#FCD34D" }}>
                  Offline Whisper server isn&apos;t running — switch to Gemini Speech?
                </span>
                <button
                  className="btn btn-primary"
                  style={{ padding: "3px 8px", fontSize: 10.5 }}
                  onClick={() =>
                    void updateSettings(
                      { voiceLocal: false, sttModel: "gemini:gemini-3.1-flash-lite" },
                      true,
                    )
                  }
                >
                  Use Gemini STT
                </button>
              </div>
            )}

            <div style={{ position: "relative" }}>
              <textarea
                className="input-field"
                rows={2}
                placeholder="Ask FreeUp to help, guide, or act on your PC..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleAsk();
                  }
                }}
                style={{ resize: "none", paddingRight: 40 }}
              />
              <button
                className="btn-primary"
                disabled={!prompt.trim() || busyAsk}
                onClick={() => void handleAsk()}
                title="Send task (Enter)"
                style={{
                  position: "absolute",
                  right: 6,
                  bottom: 6,
                  width: 28,
                  height: 28,
                  borderRadius: 7,
                  border: "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: !prompt.trim() || busyAsk ? "not-allowed" : "pointer",
                  opacity: !prompt.trim() || busyAsk ? 0.45 : 1,
                }}
              >
                {busyAsk ? <Loader2 size={14} className="animate-spin-slow" /> : <Send size={14} />}
              </button>
            </div>

            {/* Mode Switcher */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, 1fr)",
                  gap: 4,
                  flex: 1,
                  background: "var(--bg-input)",
                  padding: 3,
                  borderRadius: 10,
                  border: "1px solid var(--border-subtle)",
                }}
              >
                {MODES.map((m) => {
                  const active = settings?.mode === m.id;
                  return (
                    <button
                      key={m.id}
                      title={m.hint}
                      onClick={() => void handleModeSelect(m.id)}
                      style={{
                        border: "none",
                        borderRadius: 7,
                        padding: "5px 4px",
                        fontSize: 11.5,
                        fontWeight: active ? 600 : 500,
                        cursor: "pointer",
                        background: active
                          ? m.id === "drive"
                            ? "linear-gradient(135deg, #D97706, #F59E0B)"
                            : "var(--gradient-brand)"
                          : "transparent",
                        color: active ? "#FFFFFF" : "var(--text-secondary)",
                        transition: "all 120ms ease",
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick inline Drive consent confirmation */}
            {driveConfirmOpen && (
              <div
                style={{
                  padding: "8px 10px",
                  borderRadius: 9,
                  background: "rgba(245, 158, 11, 0.14)",
                  border: "1px solid rgba(245, 158, 11, 0.42)",
                  fontSize: 11.5,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ color: "#FCD34D", fontWeight: 600 }}>
                  Enable unattended Drive mode?
                </div>
                <div style={{ color: "var(--text-secondary)" }}>
                  FreeUp will type and click without asking each step. Double-tap <span className="kbd-pill">Esc</span> anytime to stop.
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    className="btn"
                    style={{ padding: "4px 8px", fontSize: 11 }}
                    onClick={() => setDriveConfirmOpen(false)}
                  >
                    Keep Safe Mode
                  </button>
                  <button
                    className="btn btn-primary"
                    style={{ padding: "4px 10px", fontSize: 11, background: "#D97706" }}
                    onClick={() => {
                      setDriveConfirmOpen(false);
                      void updateSettings({ driveConsent: true, mode: "drive" }, true);
                    }}
                  >
                    Allow Drive Mode
                  </button>
                </div>
              </div>
            )}

            {/* Quick Utility Toggles */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, paddingTop: 2 }}>
              <button
                className="btn"
                style={{ flex: 1, padding: "4px 6px", fontSize: 11, borderColor: settings?.showBuddy ? "var(--border-cyan)" : undefined }}
                onClick={() => void updateSettings({ showBuddy: !settings?.showBuddy })}
                title="Show/Hide Orbital Cursor Overlay"
              >
                <MousePointer size={12} style={{ color: settings?.showBuddy ? "#22D3EE" : undefined }} />
                Cursor
              </button>
              <button
                className="btn"
                style={{ flex: 1, padding: "4px 6px", fontSize: 11, borderColor: settings?.drawingOn ? "var(--border-cyan)" : undefined }}
                onClick={() => void updateSettings({ drawingOn: !settings?.drawingOn })}
                title="Enable/Pause Visual Guide Annotations"
              >
                <PenTool size={12} style={{ color: settings?.drawingOn ? "#22D3EE" : undefined }} />
                Draw
              </button>
              <button
                className="btn"
                style={{ flex: 1, padding: "4px 6px", fontSize: 11, borderColor: settings?.voiceOn ? "var(--border-cyan)" : undefined }}
                onClick={() => void updateSettings({ voiceOn: !settings?.voiceOn })}
                title="Toggle Spoken Replies"
              >
                {settings?.voiceOn ? <Volume2 size={12} style={{ color: "#22D3EE" }} /> : <VolumeX size={12} />}
                Voice
              </button>
              <button
                className="btn"
                style={{ flex: 1, padding: "4px 6px", fontSize: 11, borderColor: settings?.captureMode === "app" ? "var(--border-cobalt)" : undefined }}
                onClick={() =>
                  void updateSettings(
                    { captureMode: settings?.captureMode === "app" ? "screen" : "app" },
                    true,
                  )
                }
                title="Switch between Full Screen and Private App capture"
              >
                {settings?.captureMode === "app" ? <EyeOff size={12} style={{ color: "#93C5FD" }} /> : <Eye size={12} />}
                {settings?.captureMode === "app" ? "Private" : "Screen"}
              </button>
            </div>
          </section>

          {/* Active Task & Emergency Stop */}
          {(activeTask || isWorking || settings?.mode === "guide") && (
            <section
              className="glass-card"
              style={{
                padding: 10,
                borderColor: activeTask ? "var(--border-cobalt)" : undefined,
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <Activity size={14} style={{ color: "#22D3EE", flexShrink: 0 }} />
                  <span style={{ fontWeight: 600, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {activeTask?.title || (settings?.mode === "guide" ? "Guide Annotations Active" : "Task Running")}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 5 }}>
                  {settings?.mode === "guide" && (
                    <button
                      className="btn"
                      style={{ padding: "4px 8px", fontSize: 11 }}
                      onClick={() => void invoke("clear_drawings")}
                    >
                      Clear Ink
                    </button>
                  )}
                  {(activeTask || isWorking || snap?.live) && (
                    <button
                      className="btn btn-danger"
                      style={{ padding: "4px 9px", fontSize: 11, fontWeight: 600 }}
                      onClick={() => void invoke("stop_task")}
                    >
                      <Square size={11} fill="currentColor" />
                      Stop (Esc×2)
                    </button>
                  )}
                </div>
              </div>

              {activeTask && activeTask.steps.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {activeTask.steps.slice(-4).map((st) => (
                    <div
                      key={st.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        fontSize: 11.5,
                        padding: "4px 7px",
                        borderRadius: 7,
                        background: "var(--bg-input)",
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        {st.status === "done" ? (
                          <CheckCircle2 size={13} style={{ color: "#10B981", flexShrink: 0 }} />
                        ) : st.status === "failed" ? (
                          <XCircle size={13} style={{ color: "#EF4444", flexShrink: 0 }} />
                        ) : (
                          <Loader2 size={13} className="animate-spin-slow" style={{ color: "#22D3EE", flexShrink: 0 }} />
                        )}
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {st.text}
                        </span>
                      </span>
                      {st.via && (
                        <span className="kbd-pill" style={{ fontSize: 9.5 }}>
                          {st.via}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Live Captions */}
          {snap?.live && liveCaptions.length > 0 && (
            <section className="glass-card" style={{ padding: 10, borderColor: "rgba(16,185,129,0.4)" }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: "#6EE7B7", textTransform: "uppercase", marginBottom: 4 }}>
                Live Audio Stream
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                {liveCaptions.slice(-3).map((c, idx) => (
                  <div key={idx} style={{ fontSize: 11.5, color: "var(--text-primary)" }}>
                    <strong style={{ color: c.role === "user" ? "#67E8F9" : "#93C5FD" }}>
                      {c.role === "user" ? "You: " : "FreeUp: "}
                    </strong>
                    {c.text}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Latest Answer Card */}
          {snap?.answer && (
            <section
              className="glass-card"
              style={{
                padding: 10,
                borderColor: "var(--border-cyan)",
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: "#67E8F9", display: "flex", alignItems: "center", gap: 5 }}>
                  <Sparkles size={13} />
                  FreeUp Reply
                </span>
                <div style={{ display: "flex", gap: 5 }}>
                  <button
                    className="btn"
                    style={{ padding: "3px 8px", fontSize: 11 }}
                    onClick={() => void handleCopyAnswer()}
                  >
                    <Clipboard size={11} />
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button
                    className="btn btn-primary"
                    style={{ padding: "3px 8px", fontSize: 11 }}
                    onClick={() => void invoke("insert_answer", { text: snap.answer })}
                    title="Type/insert answer into your focused window"
                  >
                    <CornerDownLeft size={11} />
                    Insert
                  </button>
                </div>
              </div>
              <div
                className="selectable"
                style={{
                  fontSize: 12,
                  color: "var(--text-primary)",
                  whiteSpace: "pre-wrap",
                  maxHeight: 110,
                  overflowY: "auto",
                  lineHeight: 1.48,
                }}
              >
                {snap.answer}
              </div>
            </section>
          )}

          {/* Quick Demo Suggestions when fresh */}
          {(!snap?.history || snap.history.length === 0) && !activeTask && (
            <section className="glass-card" style={{ padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
                Try FreeUp on Windows
              </div>
              {[
                "Describe what is currently on my screen",
                "Run safe demo walkthrough",
              ].map((s) => (
                <button
                  key={s}
                  className="btn"
                  style={{ justifyContent: "space-between", fontSize: 11.5, padding: "6px 9px" }}
                  onClick={() => void handleAsk(s)}
                >
                  <span>{s}</span>
                  <Play size={11} style={{ color: "#22D3EE" }} />
                </button>
              ))}
            </section>
          )}

          {/* Saved Routines */}
          {boot && boot.routines.length > 0 && (
            <section style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
                Saved Routines
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {boot.routines.slice(0, 4).map((rt) => (
                  <button
                    key={rt.name}
                    className="btn"
                    style={{ padding: "4px 9px", fontSize: 11 }}
                    onClick={() => void handleAsk(rt.name, true, true)}
                  >
                    <Play size={10} style={{ color: "#10B981" }} />
                    {rt.name}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Recent Tasks */}
          {snap && snap.history.length > 0 && (
            <section style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
                  Recent Runs
                </span>
                <button
                  className="btn-icon"
                  style={{ width: "auto", padding: "0 4px", fontSize: 11 }}
                  onClick={() => void invoke("open_studio", { tab: "history" })}
                >
                  View all →
                </button>
              </div>
              {snap.history.slice(0, 3).map((t: TaskRecord) => (
                <div
                  key={t.id}
                  className="glass-card"
                  style={{
                    padding: "7px 9px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 500,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {t.title}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                      {t.mode} · {t.steps.length} step{t.steps.length === 1 ? "" : "s"} · {t.state}
                    </div>
                  </div>
                  <button
                    className="btn-icon"
                    title="Replay task"
                    onClick={() => void handleAsk(t.title, true, false)}
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              ))}
            </section>
          )}
        </main>

        {/* Footer Bar */}
        <footer
          style={{
            padding: "9px 14px",
            borderTop: "1px solid var(--border-subtle)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            background: "rgba(7, 11, 20, 0.35)",
          }}
        >
          <button
            className="btn"
            style={{ padding: "4px 8px", fontSize: 11, maxWidth: 165, overflow: "hidden" }}
            onClick={() => void invoke("open_studio", { tab: "settings" })}
            title="Switch Model or Provider"
          >
            <ShieldCheck size={12} style={{ color: "#22D3EE", flexShrink: 0 }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {settings?.provider || "Demo"} · {settings?.model || "demo"}
            </span>
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              className="btn"
              style={{ padding: "4px 8px", fontSize: 11 }}
              onClick={() => void invoke("open_studio", { tab: "history" })}
            >
              <History size={12} />
              Clocks
            </button>
            <button
              className="btn"
              style={{ padding: "4px 8px", fontSize: 11 }}
              onClick={() => void invoke("open_studio", { tab: "onboarding" })}
            >
              Setup
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
