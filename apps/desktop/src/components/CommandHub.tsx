import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  ArrowUp,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clipboard,
  CornerDownLeft,
  Eye,
  EyeOff,
  History,
  Loader2,
  Mic,
  Minus,
  MousePointer,
  PenTool,
  Play,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Wand2,
  X,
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
  { id: "dry-run", label: "Dry-run", hint: "Observe & plan without posting input" },
  { id: "background", label: "Safe", hint: "Click safely with confirmation on risky actions" },
  { id: "drive", label: "Drive", hint: "Unattended keyboard & mouse control (Esc × 2 stops)" },
  { id: "guide", label: "Guide", hint: "Coach visually with overlays (zero input)" },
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
      setLiveCaptions((prev) => [...prev.slice(-4), p]);
    });

    return () => {
      void u1.then((f) => f());
      void u2.then((f) => f());
      void u3.then((f) => f());
      void u4.then((f) => f());
    };
  }, [loadBootstrap]);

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
      ? snap.listening
        ? "#38BDF8"
        : snap.buddyState === "error"
          ? "#EF4444"
          : "#10B981"
      : snap?.status === "connecting"
        ? "#A1A1AA"
        : snap?.status === "unreachable"
          ? "#EF4444"
          : "#71717A";

  const statusText =
    snap?.status === "connected"
      ? snap.label || "Ready"
      : snap?.status === "connecting"
        ? "Connecting"
        : snap?.status === "unreachable"
          ? "Disconnected"
          : "Standby";

  const errText = localError || snap?.lastError || "";
  const showMicRecovery =
    errText.toLowerCase().includes("microphone") || errText.toLowerCase().includes("no audio");

  return (
    <div style={{ width: "100%", height: "100%", padding: 10 }}>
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
        {/* Minimal Skydive Top Bar */}
        <header
          data-tauri-drag-region
          style={{
            height: 46,
            padding: "0 12px 0 14px",
            borderBottom: "1px solid var(--border-hairline)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            cursor: "grab",
            flexShrink: 0,
          }}
        >
          <div data-tauri-drag-region style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
            <OrbitalLogo state={snap?.buddyState ?? "idle"} size={25} micLevel={micLevel} />
            <div data-tauri-drag-region style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
              <span
                className="font-display"
                style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: "-0.015em" }}
                title="FreeUp by Tufail Akram"
              >
                FreeUp
              </span>
              <span style={{ color: "var(--text-muted)", fontSize: 12 }}>·</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                <span
                  className={snap?.listening || isWorking ? "pulse-dot" : undefined}
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: statusColor,
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontSize: 11.5,
                    color: "var(--text-secondary)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {statusText}
                  {settings?.privateApp && settings.captureMode === "app"
                    ? ` (${settings.privateApp})`
                    : ""}
                </span>
              </span>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
            {snap?.status !== "connected" && (
              <button
                className="btn-icon"
                title="Connect to Brain"
                onClick={() => void invoke("connect_session").catch((e) => setLocalError(String(e)))}
              >
                <Power size={14} style={{ color: "var(--accent-sky)" }} />
              </button>
            )}
            <button
              className="btn-icon"
              title="Open FreeUp Studio & Settings"
              onClick={() => void invoke("open_studio", { tab: "settings" })}
            >
              <Settings size={14} strokeWidth={1.75} />
            </button>
            <button
              className="btn-icon"
              title="Hide to System Tray"
              onClick={() => void invoke("hide_main")}
            >
              <Minus size={14} strokeWidth={1.75} />
            </button>
            <button
              className="btn-icon"
              title="Quit FreeUp"
              onClick={() => void invoke("quit_app")}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main
          className="scroll-y"
          style={{
            flex: 1,
            padding: "12px 13px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          {/* Compact Segmented Mode Switcher */}
          <div className="segmented-track" role="tablist" aria-label="Execution Mode">
            {MODES.map((m) => {
              const active = settings?.mode === m.id;
              return (
                <button
                  key={m.id}
                  role="tab"
                  aria-selected={active}
                  title={m.hint}
                  className={`segmented-item ${active ? "active" : ""}`}
                  onClick={() => void handleModeSelect(m.id)}
                >
                  {m.id === "drive" && (
                    <span
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: "50%",
                        background: active ? "var(--amber)" : "var(--text-muted)",
                      }}
                    />
                  )}
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* Inline Drive Consent Prompt */}
          {driveConfirmOpen && (
            <div
              className="surface-card"
              style={{
                padding: "10px 12px",
                borderColor: "rgba(245, 158, 11, 0.38)",
                background: "rgba(245, 158, 11, 0.08)",
                display: "flex",
                flexDirection: "column",
                gap: 7,
                fontSize: 11.5,
              }}
            >
              <div style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                Enable unattended Drive mode?
              </div>
              <div style={{ color: "var(--text-secondary)" }}>
                FreeUp executes mouse and keyboard actions continuously. Double-tap{" "}
                <span className="kbd-pill">Esc</span> anytime to stop.
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                <button
                  className="btn btn-ghost"
                  style={{ padding: "4px 9px", fontSize: 11.5 }}
                  onClick={() => setDriveConfirmOpen(false)}
                >
                  Keep Safe
                </button>
                <button
                  className="btn btn-primary"
                  style={{ padding: "4px 10px", fontSize: 11.5 }}
                  onClick={() => {
                    setDriveConfirmOpen(false);
                    void updateSettings({ driveConsent: true, mode: "drive" }, true);
                  }}
                >
                  Allow Drive
                </button>
              </div>
            </div>
          )}

          {/* Disclosure Consent Gate */}
          {boot && !boot.disclosureCovered && (
            <div
              className="surface-card"
              style={{
                padding: "10px 12px",
                borderColor: "rgba(245, 158, 11, 0.35)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                <ShieldAlert size={15} style={{ color: "var(--amber)", flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>Confirm AI Privacy Disclosure</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                    Review screen &amp; voice recipients before connecting.
                  </div>
                </div>
              </div>
              <button
                className="btn btn-primary"
                style={{ padding: "5px 10px", fontSize: 11.5 }}
                onClick={() => void invoke("open_studio", { tab: "onboarding" })}
              >
                Setup
              </button>
            </div>
          )}

          {/* Error Banner */}
          {errText && (
            <div
              className="surface-card"
              style={{
                padding: "9px 11px",
                borderColor: "rgba(239, 68, 68, 0.34)",
                background: "rgba(239, 68, 68, 0.08)",
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                <div style={{ display: "flex", gap: 7, color: "#FCA5A5", fontSize: 11.5, lineHeight: 1.4 }}>
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1, color: "var(--crimson)" }} />
                  <span>{errText}</span>
                </div>
                <button
                  className="btn-icon"
                  style={{ width: 20, height: 20 }}
                  onClick={() => setLocalError(null)}
                  title="Dismiss"
                >
                  <X size={12} />
                </button>
              </div>
              {showMicRecovery && (
                <button
                  className="btn btn-primary"
                  style={{ padding: "4px 10px", fontSize: 11, alignSelf: "flex-start" }}
                  onClick={() => void autoDetectMic()}
                >
                  <Wand2 size={11} />
                  Switch to Working Mic Automatically
                </button>
              )}
            </div>
          )}

          {/* Unified Skydive Composer Card (Text + Voice + Live + Mic Bar) */}
          <section className="composer-card" style={{ padding: "10px 10px 8px", display: "flex", flexDirection: "column", gap: 8 }}>
            {/* Live listening or stream indicator strip */}
            {(snap?.listening || (snap?.live && liveCaptions.length > 0)) && (
              <div
                style={{
                  padding: "6px 8px",
                  borderRadius: 10,
                  background: "var(--bg-recessed)",
                  border: "1px solid var(--border-hairline)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                }}
              >
                {snap?.listening && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      {/* Compact 5-bar voice level equalizer */}
                      <div style={{ display: "flex", alignItems: "center", gap: 2, height: 14 }}>
                        {[0.55, 0.85, 1.0, 0.8, 0.5].map((scale, i) => {
                          const h = Math.max(3, Math.round(3 + micLevel * 11 * scale));
                          return (
                            <span
                              key={i}
                              style={{
                                width: 2.5,
                                height: h,
                                borderRadius: 99,
                                background: "var(--accent-sky)",
                                transition: "height 55ms linear",
                              }}
                            />
                          );
                        })}
                      </div>
                      <span style={{ fontSize: 11.5, fontWeight: 500, color: "var(--accent-sky)" }}>
                        Listening… release or tap mic to send
                      </span>
                    </div>
                    <span className="kbd-pill">{settings?.talkShortcut || "Ctrl+Space"}</span>
                  </div>
                )}

                {snap?.live && liveCaptions.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
                    {liveCaptions.slice(-3).map((c, idx) => (
                      <div key={idx} style={{ fontSize: 11.5, color: "var(--text-primary)", lineHeight: 1.38 }}>
                        <span style={{ color: "var(--text-muted)", fontWeight: 600, marginRight: 5 }}>
                          {c.role === "user" ? "You" : "FreeUp"}
                        </span>
                        <span>{c.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Borderless OpenAI-style Prompt Input */}
            <textarea
              rows={2}
              placeholder={
                snap?.listening
                  ? "Listening to your voice..."
                  : `Ask FreeUp anything, or hold ${settings?.talkShortcut || "Ctrl+Space"} to speak...`
              }
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleAsk();
                }
              }}
              style={{
                width: "100%",
                background: "transparent",
                border: "none",
                outline: "none",
                resize: "none",
                color: "var(--text-primary)",
                fontFamily: "inherit",
                fontSize: 13,
                lineHeight: 1.45,
                padding: "2px 4px",
              }}
            />

            {/* Whisper-local warning with 1-click Gemini Speech switch */}
            {boot && settings?.voiceLocal && !settings.sttModel && !boot.speechModels.runtimeAvailable && (
              <div
                style={{
                  padding: "6px 8px",
                  borderRadius: 8,
                  background: "rgba(245, 158, 11, 0.1)",
                  border: "1px solid rgba(245, 158, 11, 0.3)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  fontSize: 11,
                }}
              >
                <span style={{ color: "#FBBF24" }}>
                  Offline Whisper server isn&apos;t running — use Gemini STT?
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
                  Enable
                </button>
              </div>
            )}

            {/* Composer Action Toolbar */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, paddingTop: 2 }}>
              {/* Quiet Left Mic Selector Cluster */}
              {boot ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 2,
                    minWidth: 0,
                    flex: 1,
                    background: "var(--bg-recessed)",
                    borderRadius: 8,
                    padding: "2px 4px 2px 7px",
                    border: "1px solid var(--border-hairline)",
                  }}
                >
                  <Mic size={11.5} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                  <select
                    value={settings?.micDeviceId ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      void updateSettings(
                        { micDeviceId: raw === "" ? null : parseInt(raw, 10) },
                        false,
                      );
                    }}
                    title={
                      boot.readiness.audioDevices.find((d) => d.id === settings?.micDeviceId)?.name ||
                      "Select Windows Microphone Input"
                    }
                    style={{
                      flex: 1,
                      minWidth: 0,
                      background: "transparent",
                      border: "none",
                      outline: "none",
                      color: "var(--text-secondary)",
                      fontSize: 11,
                      fontFamily: "inherit",
                      cursor: "pointer",
                      textOverflow: "ellipsis",
                    }}
                  >
                    <option value="" style={{ background: "#18181b", color: "#f4f4f5" }}>
                      System Default Mic
                    </option>
                    {boot.readiness.audioDevices.map((dev) => (
                      <option key={dev.id} value={dev.id} style={{ background: "#18181b", color: "#f4f4f5" }}>
                        #{dev.id} · {dev.name}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn-icon"
                    style={{ width: 20, height: 20 }}
                    onClick={() => void autoDetectMic()}
                    title="Auto-Detect Working Microphone"
                  >
                    <Wand2 size={11} />
                  </button>
                  <button
                    className="btn-icon"
                    style={{ width: 20, height: 20 }}
                    onClick={() => void refreshMics()}
                    title="Refresh Microphones"
                  >
                    <RefreshCw size={10.5} />
                  </button>
                </div>
              ) : (
                <div />
              )}

              {/* Right Action Cluster: Live + Talk + Circular Send/Stop */}
              <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                <button
                  className={snap?.live ? "btn btn-emerald" : "btn"}
                  style={{
                    padding: "4px 9px",
                    borderRadius: 999,
                    fontSize: 11.5,
                    height: 28,
                  }}
                  onClick={() => void toggleLive()}
                  title="Toggle real-time Live screen & audio mode"
                >
                  <Radio size={12} />
                  Live
                </button>

                <button
                  className="btn"
                  onPointerDown={(e) => void handleTalkPointerDown(e)}
                  title={`Hold or click to talk (${settings?.talkShortcut || "Ctrl+Space"})`}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 999,
                    fontSize: 11.5,
                    height: 28,
                    borderColor: snap?.listening ? "rgba(56, 189, 248, 0.65)" : undefined,
                    background: snap?.listening ? "rgba(56, 189, 248, 0.16)" : undefined,
                    color: snap?.listening ? "var(--accent-sky)" : undefined,
                  }}
                >
                  <Mic size={12.5} />
                  {snap?.listening ? "Stop" : "Talk"}
                </button>

                {isWorking && !prompt.trim() ? (
                  <button
                    className="btn-danger"
                    onClick={() => void invoke("stop_task")}
                    title="Stop current task (Esc × 2)"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      border: "1px solid rgba(239, 68, 68, 0.45)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      padding: 0,
                    }}
                  >
                    <Square size={11} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    className="btn-primary"
                    disabled={!prompt.trim() || busyAsk}
                    onClick={() => void handleAsk()}
                    title="Send task (Enter)"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      border: "none",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: !prompt.trim() || busyAsk ? "not-allowed" : "pointer",
                      opacity: !prompt.trim() || busyAsk ? 0.35 : 1,
                      padding: 0,
                    }}
                  >
                    {busyAsk ? (
                      <Loader2 size={14} className="animate-spin-slow" />
                    ) : (
                      <ArrowUp size={15} strokeWidth={2.3} />
                    )}
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Subtle Utility Strip (Monochrome Minimal Pills) */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 5 }}>
            {[
              {
                label: "Cursor",
                active: Boolean(settings?.showBuddy),
                icon: <MousePointer size={11.5} />,
                tip: "Show/hide floating Orbital cursor overlay",
                onClick: () => void updateSettings({ showBuddy: !settings?.showBuddy }),
              },
              {
                label: "Draw",
                active: Boolean(settings?.drawingOn),
                icon: <PenTool size={11.5} />,
                tip: "Enable/pause Guide mode screen annotations",
                onClick: () => void updateSettings({ drawingOn: !settings?.drawingOn }),
              },
              {
                label: "Voice",
                active: Boolean(settings?.voiceOn),
                icon: settings?.voiceOn ? <Volume2 size={11.5} /> : <VolumeX size={11.5} />,
                tip: "Read FreeUp replies aloud",
                onClick: () => void updateSettings({ voiceOn: !settings?.voiceOn }),
              },
              {
                label: settings?.captureMode === "app" ? "Private" : "Screen",
                active: settings?.captureMode === "app",
                icon: settings?.captureMode === "app" ? <EyeOff size={11.5} /> : <Eye size={11.5} />,
                tip: "Toggle between Full Screen and Private single-app capture",
                onClick: () =>
                  void updateSettings(
                    { captureMode: settings?.captureMode === "app" ? "screen" : "app" },
                    true,
                  ),
              },
            ].map((t) => (
              <button
                key={t.label}
                title={t.tip}
                onClick={t.onClick}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  padding: "5px 6px",
                  borderRadius: 8,
                  fontSize: 11,
                  fontWeight: t.active ? 500 : 400,
                  fontFamily: "inherit",
                  cursor: "pointer",
                  border: t.active ? "1px solid var(--border-strong)" : "1px solid var(--border-hairline)",
                  background: t.active ? "var(--bg-elevated)" : "transparent",
                  color: t.active ? "var(--text-primary)" : "var(--text-muted)",
                  transition: "all 120ms ease",
                }}
              >
                <span style={{ color: t.active ? "var(--accent-sky)" : "inherit", display: "flex" }}>
                  {t.icon}
                </span>
                {t.label}
              </button>
            ))}
          </div>

          {/* Active Task Progress Card */}
          {(activeTask || isWorking || settings?.mode === "guide") && (
            <section
              className="surface-card"
              style={{
                padding: "9px 11px",
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                  {isWorking ? (
                    <Loader2 size={13} className="animate-spin-slow" style={{ color: "var(--accent-sky)", flexShrink: 0 }} />
                  ) : (
                    <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--accent-sky)" }} />
                  )}
                  <span
                    style={{
                      fontWeight: 600,
                      fontSize: 12,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {activeTask?.title || (settings?.mode === "guide" ? "Guide overlay active" : "Working")}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                  {settings?.mode === "guide" && (
                    <button
                      className="btn btn-ghost"
                      style={{ padding: "3px 7px", fontSize: 11 }}
                      onClick={() => void invoke("clear_drawings")}
                    >
                      Clear Ink
                    </button>
                  )}
                  {(activeTask || isWorking || snap?.live) && (
                    <button
                      className="btn btn-danger"
                      style={{ padding: "3px 8px", fontSize: 11 }}
                      onClick={() => void invoke("stop_task")}
                    >
                      <Square size={10} fill="currentColor" />
                      Stop (Esc×2)
                    </button>
                  )}
                </div>
              </div>

              {activeTask && activeTask.steps.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", borderTop: "1px solid var(--border-hairline)", paddingTop: 5, gap: 4 }}>
                  {activeTask.steps.slice(-4).map((st) => (
                    <div
                      key={st.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        fontSize: 11.5,
                        padding: "2px 0",
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                        {st.status === "done" ? (
                          <CheckCircle2 size={12.5} style={{ color: "var(--emerald)", flexShrink: 0 }} />
                        ) : st.status === "failed" ? (
                          <XCircle size={12.5} style={{ color: "var(--crimson)", flexShrink: 0 }} />
                        ) : (
                          <Loader2 size={12.5} className="animate-spin-slow" style={{ color: "var(--accent-sky)", flexShrink: 0 }} />
                        )}
                        <span
                          style={{
                            color: st.status === "done" ? "var(--text-secondary)" : "var(--text-primary)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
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

          {/* FreeUp Reply Sheet */}
          {snap?.answer && (
            <section
              className="surface-card"
              style={{
                padding: "10px 12px",
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)", display: "flex", alignItems: "center", gap: 5 }}>
                  <Sparkles size={12} style={{ color: "var(--accent-sky)" }} />
                  Answer
                </span>
                <div style={{ display: "flex", gap: 5 }}>
                  <button
                    className="btn btn-ghost"
                    style={{ padding: "3px 8px", fontSize: 11 }}
                    onClick={() => void handleCopyAnswer()}
                  >
                    {copied ? <Check size={11} /> : <Clipboard size={11} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button
                    className="btn btn-primary"
                    style={{ padding: "3px 9px", fontSize: 11 }}
                    onClick={() => void invoke("insert_answer", { text: snap.answer })}
                    title="Type/insert answer into your focused window"
                  >
                    <CornerDownLeft size={11} />
                    Insert
                  </button>
                </div>
              </div>
              <div
                className="selectable scroll-y"
                style={{
                  fontSize: 12.5,
                  color: "var(--text-primary)",
                  whiteSpace: "pre-wrap",
                  maxHeight: 120,
                  lineHeight: 1.5,
                }}
              >
                {snap.answer}
              </div>
            </section>
          )}

          {/* Quick Starters when fresh */}
          {(!snap?.history || snap.history.length === 0) && !activeTask && (
            <section className="surface-card" style={{ overflow: "hidden" }}>
              <div style={{ padding: "8px 12px 4px", fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}>
                Suggestions
              </div>
              {[
                "Describe what is currently on my screen",
                "Run safe demo walkthrough",
              ].map((s, idx) => (
                <button
                  key={s}
                  onClick={() => void handleAsk(s)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "8px 12px",
                    background: "transparent",
                    border: "none",
                    borderTop: idx > 0 ? "1px solid var(--border-hairline)" : "none",
                    color: "var(--text-secondary)",
                    fontSize: 12,
                    fontFamily: "inherit",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <span>{s}</span>
                  <ArrowUpRight size={13} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                </button>
              ))}
            </section>
          )}

          {/* Saved Routines */}
          {boot && boot.routines.length > 0 && (
            <section style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)", paddingLeft: 2 }}>
                Routines
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {boot.routines.slice(0, 4).map((rt) => (
                  <button
                    key={rt.name}
                    className="btn"
                    style={{ padding: "4px 9px", fontSize: 11, borderRadius: 999 }}
                    onClick={() => void handleAsk(rt.name, true, true)}
                  >
                    <Play size={10} style={{ color: "var(--emerald)" }} />
                    {rt.name}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Recent Runs (Grouped Hairline Card) */}
          {snap && snap.history.length > 0 && (
            <section style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 2px" }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}>
                  Recent
                </span>
                <button
                  className="btn-ghost"
                  style={{ fontSize: 11, padding: "1px 4px", borderRadius: 5, cursor: "pointer" }}
                  onClick={() => void invoke("open_studio", { tab: "history" })}
                >
                  History
                </button>
              </div>
              <div className="surface-card" style={{ overflow: "hidden" }}>
                {snap.history.slice(0, 3).map((t: TaskRecord, idx: number) => (
                  <div
                    key={t.id}
                    style={{
                      padding: "7px 11px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      borderTop: idx > 0 ? "1px solid var(--border-hairline)" : "none",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 500,
                          color: "var(--text-primary)",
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
                      <RotateCcw size={12.5} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>

        {/* Quiet Utility Footer */}
        <footer
          style={{
            height: 36,
            padding: "0 12px",
            borderTop: "1px solid var(--border-hairline)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            background: "var(--bg-recessed)",
            flexShrink: 0,
          }}
        >
          <button
            className="btn-ghost"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "3px 7px",
              borderRadius: 6,
              fontSize: 11,
              maxWidth: 195,
              overflow: "hidden",
              cursor: "pointer",
            }}
            onClick={() => void invoke("open_studio", { tab: "settings" })}
            title="Switch AI model or configure credentials"
          >
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: statusColor, flexShrink: 0 }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {settings?.provider || "Demo"} · {settings?.model || "demo"}
            </span>
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
            <button
              className="btn-ghost"
              style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 7px", borderRadius: 6, fontSize: 11, cursor: "pointer" }}
              onClick={() => void invoke("open_studio", { tab: "history" })}
            >
              <History size={11.5} />
              Clocks
            </button>
            <button
              className="btn-ghost"
              style={{ padding: "3px 7px", borderRadius: 6, fontSize: 11, cursor: "pointer" }}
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
