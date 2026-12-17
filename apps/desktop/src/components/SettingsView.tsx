import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Cpu,
  Download,
  EyeOff,
  Info,
  Keyboard,
  KeyRound,
  Loader2,
  Mic,
  RefreshCw,
  Shield,
  Sliders,
  Stethoscope,
  Trash2,
  Volume2,
  Wand2,
} from "lucide-react";
import type { AgentCliInfo, AppSettings, BootstrapPayload, MicTestReport, RunningApp } from "../types";
import { OrbitalLogo } from "./OrbitalLogo";

interface Props {
  boot: BootstrapPayload;
  onUpdateBoot: (next: BootstrapPayload) => void;
}

type PaneId = "general" | "models" | "voice" | "safety" | "shortcuts" | "privacy" | "about";

const PANES: Array<{ id: PaneId; label: string; icon: React.ReactNode }> = [
  { id: "general", label: "General & Overlay", icon: <Sliders size={14} /> },
  { id: "models", label: "Models & Vault", icon: <Cpu size={14} /> },
  { id: "voice", label: "Voice & STT", icon: <Mic size={14} /> },
  { id: "safety", label: "Safety & Drive", icon: <Shield size={14} /> },
  { id: "shortcuts", label: "Shortcuts", icon: <Keyboard size={14} /> },
  { id: "privacy", label: "Privacy & Notes", icon: <EyeOff size={14} /> },
  { id: "about", label: "About FreeUp", icon: <Info size={14} /> },
];

export const SettingsView: React.FC<Props> = ({ boot, onUpdateBoot }) => {
  const [pane, setPane] = useState<PaneId>("general");
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [keyMsg, setKeyMsg] = useState<string | null>(null);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [doctorOut, setDoctorOut] = useState<string | null>(null);
  const [doctorBusy, setDoctorBusy] = useState(false);
  const [clis, setClis] = useState<AgentCliInfo[] | null>(null);
  const [speechBusy, setSpeechBusy] = useState<string | null>(null);
  const [speechMsg, setSpeechMsg] = useState<string | null>(null);
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micReport, setMicReport] = useState<MicTestReport | null>(null);
  const [newAppName, setNewAppName] = useState("");
  const [newAppNote, setNewAppNote] = useState("");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    const u = listen<number>("freeup://mic-level", (ev) => {
      setMicLevel(ev.payload || 0);
    });
    return () => {
      void u.then((f) => f());
    };
  }, []);

  const settings = boot.settings;

  const commit = async (patch: Partial<AppSettings>, reconnect = false, msg?: string) => {
    const next = { ...settings, ...patch };
    try {
      const updated = await invoke<BootstrapPayload>("save_settings", {
        settings: next,
        reconnect,
      });
      onUpdateBoot(updated);
      if (msg) {
        setSaveNotice(msg);
        window.setTimeout(() => setSaveNotice(null), 1800);
      }
    } catch (e) {
      setSaveNotice(String(e));
    }
  };

  const ToggleRow = ({
    title,
    desc,
    checked,
    onChange,
    bordered = true,
  }: {
    title: string;
    desc: string;
    checked: boolean;
    onChange: (next: boolean) => void;
    bordered?: boolean;
  }) => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        padding: "11px 14px",
        borderTop: bordered ? "1px solid var(--border-hairline)" : "none",
      }}
    >
      <div>
        <div style={{ fontWeight: 500, fontSize: 12.5 }}>{title}</div>
        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 1 }}>{desc}</div>
      </div>
      <button
        type="button"
        className={checked ? "toggle-switch on" : "toggle-switch"}
        onClick={() => onChange(!checked)}
        aria-pressed={checked}
      />
    </div>
  );

  return (
    <div style={{ display: "grid", gridTemplateColumns: "188px 1fr", height: "100%", minHeight: 0 }}>
      {/* Clean Category Sub-Navigation */}
      <div
        style={{
          borderRight: "1px solid var(--border-hairline)",
          padding: "18px 8px",
          display: "flex",
          flexDirection: "column",
          gap: 2,
          background: "var(--bg-recessed)",
        }}
      >
        <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-muted)", padding: "0 10px 8px", letterSpacing: "0.02em" }}>
          Settings
        </div>
        {PANES.map((p) => (
          <button
            key={p.id}
            onClick={() => setPane(p.id)}
            className={`nav-item ${pane === p.id ? "active" : ""}`}
          >
            <span style={{ color: pane === p.id ? "var(--text-primary)" : "var(--text-muted)", display: "flex" }}>
              {p.icon}
            </span>
            {p.label}
          </button>
        ))}
        {saveNotice && (
          <div style={{ marginTop: "auto", padding: "8px 10px", fontSize: 11, color: "var(--emerald)" }}>
            {saveNotice}
          </div>
        )}
      </div>

      {/* Settings Detail Canvas */}
      <div className="scroll-y" style={{ padding: "22px 28px" }}>
        <div style={{ maxWidth: 660, display: "flex", flexDirection: "column", gap: 16 }}>
          {pane === "general" && (
            <>
              <h2 className="font-display" style={{ margin: 0, fontSize: 17.5, fontWeight: 600 }}>
                General &amp; Overlay
              </h2>

              <div className="surface-card" style={{ overflow: "hidden" }}>
                <div style={{ padding: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Default Execution Mode
                    </label>
                    <select
                      className="input-field"
                      value={settings.mode}
                      onChange={(e) => void commit({ mode: e.target.value as AppSettings["mode"] }, true, "Saved mode")}
                    >
                      <option value="dry-run">Dry-run (Observe only)</option>
                      <option value="background">Safe (Confirm risky actions)</option>
                      <option value="drive">Drive (Unattended control)</option>
                      <option value="guide">Guide (Visual overlay coaching)</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Theme
                    </label>
                    <select
                      className="input-field"
                      value={settings.theme}
                      onChange={(e) => void commit({ theme: e.target.value as AppSettings["theme"] }, false, "Theme updated")}
                    >
                      <option value="dark">Graphite Dark</option>
                      <option value="light">Crisp Light</option>
                      <option value="system">System Default</option>
                    </select>
                  </div>
                </div>

                <div style={{ padding: "0 14px 14px" }}>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Local Brain WebSocket URL
                  </label>
                  <input
                    className="input-field font-mono"
                    value={settings.brainUrl}
                    onChange={(e) => onUpdateBoot({ ...boot, settings: { ...settings, brainUrl: e.target.value } })}
                    onBlur={() => void commit({ brainUrl: settings.brainUrl }, true, "Brain URL saved")}
                  />
                </div>

                <ToggleRow
                  title="Auto-start FreeUp Python Brain"
                  desc="Launches and supervises freeup.cli serve on 127.0.0.1 automatically."
                  checked={settings.autoStartBrain}
                  onChange={(v) => void commit({ autoStartBrain: v }, true)}
                />
              </div>

              <div className="surface-card" style={{ overflow: "hidden" }}>
                <div style={{ padding: "11px 14px 4px", fontWeight: 600, fontSize: 12, color: "var(--text-secondary)" }}>
                  Floating Overlay
                </div>
                <ToggleRow
                  bordered={false}
                  title="Show Floating Orb Overlay"
                  desc="Displays the minimalist floating indicator, target ripples, and voice ring."
                  checked={settings.showBuddy}
                  onChange={(v) => void commit({ showBuddy: v })}
                />
                <ToggleRow
                  title="Follow Windows Mouse Pointer"
                  desc="Tracks your cursor smoothly when idle instead of resting at center."
                  checked={settings.followCursor}
                  onChange={(v) => void commit({ followCursor: v })}
                />
                <ToggleRow
                  title="Enable Guide Visual Annotations"
                  desc="Allow FreeUp to draw boxes, arrows, numbered steps, and answer cards."
                  checked={settings.drawingOn}
                  onChange={(v) => void commit({ drawingOn: v })}
                />
                <ToggleRow
                  title="Let AI See FreeUp Windows"
                  desc="Disable to keep FreeUp windows invisible to Windows Graphics Capture."
                  checked={settings.letModelSeeFreeup}
                  onChange={(v) => void commit({ letModelSeeFreeup: v })}
                />
                <div
                  style={{
                    padding: "11px 14px",
                    borderTop: "1px solid var(--border-hairline)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 500, fontSize: 12.5 }}>Orbital Travel Speed</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Damping speed between screen targets.</div>
                  </div>
                  <select
                    className="input-field"
                    style={{ width: 150 }}
                    value={settings.cursorSpeed}
                    onChange={(e) =>
                      void commit({ cursorSpeed: e.target.value as AppSettings["cursorSpeed"] })
                    }
                  >
                    <option value="slow">Gentle</option>
                    <option value="normal">Balanced</option>
                    <option value="fast">Snappy</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {pane === "models" && (
            <>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <h2 className="font-display" style={{ margin: 0, fontSize: 17.5, fontWeight: 600 }}>
                  Models, Live Audio &amp; Credential Vault
                </h2>
                <button
                  className="btn"
                  disabled={doctorBusy}
                  onClick={async () => {
                    setDoctorBusy(true);
                    try {
                      const out = await invoke<string>("run_doctor");
                      setDoctorOut(out);
                    } catch (e) {
                      setDoctorOut(String(e));
                    } finally {
                      setDoctorBusy(false);
                    }
                  }}
                >
                  {doctorBusy ? <Loader2 size={13} className="animate-spin-slow" /> : <Stethoscope size={13} />}
                  Run Diagnostics
                </button>
              </div>

              {doctorOut && (
                <pre
                  className="surface-card font-mono selectable"
                  style={{
                    padding: 12,
                    margin: 0,
                    fontSize: 11,
                    maxHeight: 160,
                    overflowY: "auto",
                    color: "var(--text-secondary)",
                    background: "var(--bg-recessed)",
                  }}
                >
                  {doctorOut}
                </pre>
              )}

              <div className="surface-card" style={{ padding: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Provider
                  </label>
                  <select
                    className="input-field"
                    value={settings.provider}
                    onChange={(e) => {
                      const spec = boot.providers.find((p) => p.name === e.target.value);
                      void commit(
                        { provider: e.target.value, model: spec?.defaultModel || settings.model },
                        true,
                        "Switched provider",
                      );
                    }}
                  >
                    {boot.providers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name} ({p.vendor})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Model ID
                  </label>
                  <input
                    className="input-field font-mono"
                    value={settings.model}
                    onChange={(e) => onUpdateBoot({ ...boot, settings: { ...settings, model: e.target.value } })}
                    onBlur={() => void commit({ model: settings.model }, true, "Model updated")}
                  />
                </div>

                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Safety Strategy (Decider)
                  </label>
                  <select
                    className="input-field"
                    value={settings.decider}
                    onChange={(e) => void commit({ decider: e.target.value }, true)}
                  >
                    <option value="local">Local Rules + Fast Vision</option>
                    <option value="auto">Auto Router</option>
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Live Voice/Screen Provider
                  </label>
                  <input
                    className="input-field font-mono"
                    value={settings.liveProvider}
                    onChange={(e) =>
                      onUpdateBoot({ ...boot, settings: { ...settings, liveProvider: e.target.value } })
                    }
                    onBlur={() => void commit({ liveProvider: settings.liveProvider }, false)}
                  />
                </div>
              </div>

              <div className="surface-card" style={{ overflow: "hidden" }}>
                <div style={{ padding: "11px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid var(--border-hairline)" }}>
                  <span style={{ fontWeight: 600, fontSize: 12.5, display: "flex", alignItems: "center", gap: 6 }}>
                    <KeyRound size={13.5} style={{ color: "var(--text-muted)" }} />
                    Windows Credential Manager API Keys
                  </span>
                  <button
                    className="btn"
                    style={{ padding: "4px 9px", fontSize: 11 }}
                    onClick={() =>
                      void invoke<AgentCliInfo[]>("detect_agent_clis").then((res) => setClis(res || []))
                    }
                  >
                    Detect Local CLIs
                  </button>
                </div>

                {clis && (
                  <div style={{ padding: "8px 14px", display: "flex", flexWrap: "wrap", gap: 6, borderBottom: "1px solid var(--border-hairline)" }}>
                    {clis.map((c) => (
                      <span key={c.id} className={c.status === "ready" ? "badge badge-emerald" : "badge badge-muted"}>
                        {c.id}: {c.status}
                      </span>
                    ))}
                  </div>
                )}

                {keyMsg && (
                  <div style={{ padding: "8px 14px 0", fontSize: 11.5, color: "var(--accent-sky)" }}>
                    {keyMsg}
                  </div>
                )}

                {boot.allKeyAccounts.map((acc, idx) => {
                  const isSaved = boot.savedKeys.includes(acc);
                  const draft = keyDrafts[acc] ?? "";
                  const prov = boot.providers.find((p) => p.keyAccount === acc);
                  return (
                    <div
                      key={acc}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "10px 14px",
                        borderTop: idx > 0 ? "1px solid var(--border-hairline)" : "none",
                      }}
                    >
                      <div style={{ width: 175, flexShrink: 0 }}>
                        <div className="font-mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                          {acc}
                        </div>
                        <div style={{ fontSize: 10.5, color: isSaved ? "var(--emerald)" : "var(--text-muted)" }}>
                          {isSaved ? "Saved in Vault" : "Not configured"}
                        </div>
                      </div>
                      <input
                        type="password"
                        className="input-field"
                        placeholder={isSaved ? "•••••••• (paste to update)" : "Paste API key..."}
                        value={draft}
                        onChange={(e) => setKeyDrafts({ ...keyDrafts, [acc]: e.target.value })}
                      />
                      <button
                        className="btn btn-primary"
                        disabled={!draft.trim()}
                        onClick={async () => {
                          try {
                            const updated = await invoke<BootstrapPayload>("save_api_key", {
                              account: acc,
                              value: draft.trim(),
                            });
                            onUpdateBoot(updated);
                            setKeyDrafts({ ...keyDrafts, [acc]: "" });
                            setKeyMsg(`Saved ${acc} to Windows Credential Manager.`);
                          } catch (e) {
                            setKeyMsg(String(e));
                          }
                        }}
                      >
                        Save
                      </button>
                      {prov && (
                        <button
                          className="btn"
                          disabled={testingKey !== null || (!isSaved && !draft.trim())}
                          onClick={async () => {
                            setTestingKey(acc);
                            try {
                              const msg = await invoke<string>("check_api_key", {
                                provider: prov.name,
                                model: prov.defaultModel,
                                account: acc,
                                value: draft.trim(),
                              });
                              setKeyMsg(`${prov.name}: ${msg}`);
                            } catch (e) {
                              setKeyMsg(String(e));
                            } finally {
                              setTestingKey(null);
                            }
                          }}
                        >
                          {testingKey === acc ? <Loader2 size={12} className="animate-spin-slow" /> : "Test"}
                        </button>
                      )}
                      {isSaved && (
                        <button
                          className="btn btn-danger"
                          onClick={async () => {
                            const updated = await invoke<BootstrapPayload>("delete_api_key", { account: acc });
                            onUpdateBoot(updated);
                            setKeyMsg(`Removed ${acc} from Windows Vault.`);
                          }}
                          title="Delete from Windows Vault"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {pane === "voice" && (
            <>
              <h2 className="font-display" style={{ margin: 0, fontSize: 17.5, fontWeight: 600 }}>
                Microphone, Voice &amp; Speech
              </h2>

              <div className="surface-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>Microphone Input (WASAPI &amp; WinMM)</span>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      className="btn"
                      style={{ padding: "4px 9px", fontSize: 11 }}
                      disabled={micTesting}
                      onClick={async () => {
                        setMicTesting(true);
                        try {
                          const found = await invoke<number | null>("find_working_microphone");
                          if (found !== null && found !== undefined) {
                            await commit({ micDeviceId: found }, false, `Selected working mic #${found}`);
                            const res = await invoke<MicTestReport>("test_microphone", { deviceId: found });
                            setMicReport(res);
                          } else {
                            setMicReport({
                              ok: false,
                              deviceName: "Auto-Detect",
                              peak: 0,
                              bytes: 0,
                              error: "No live audio frames arrived from any listed microphone.",
                            });
                          }
                        } finally {
                          setMicTesting(false);
                        }
                      }}
                    >
                      <Wand2 size={11.5} />
                      Auto-Detect
                    </button>
                    <button
                      className="btn"
                      style={{ padding: "4px 9px", fontSize: 11 }}
                      onClick={() =>
                        void invoke<BootstrapPayload["readiness"]>("get_readiness").then((readiness) =>
                          onUpdateBoot({ ...boot, readiness }),
                        )
                      }
                    >
                      <RefreshCw size={11.5} />
                      Refresh
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <select
                    className="input-field"
                    style={{ flex: 1 }}
                    value={settings.micDeviceId ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      void commit(
                        { micDeviceId: raw === "" ? null : parseInt(raw, 10) },
                        false,
                        "Saved microphone choice",
                      );
                    }}
                  >
                    <option value="">System Default Microphone</option>
                    {boot.readiness.audioDevices.map((dev) => (
                      <option key={dev.id} value={dev.id}>
                        #{dev.id} · {dev.name}
                      </option>
                    ))}
                  </select>

                  <button
                    className="btn btn-primary"
                    disabled={micTesting}
                    onClick={async () => {
                      setMicTesting(true);
                      setMicReport(null);
                      try {
                        const res = await invoke<MicTestReport>("test_microphone", {
                          deviceId: settings.micDeviceId ?? null,
                        });
                        setMicReport(res);
                      } catch (e) {
                        setMicReport({
                          ok: false,
                          deviceName: "Selected Mic",
                          peak: 0,
                          bytes: 0,
                          error: String(e),
                        });
                      } finally {
                        setMicTesting(false);
                        setMicLevel(0);
                      }
                    }}
                  >
                    {micTesting ? <Loader2 size={13} className="animate-spin-slow" /> : <Mic size={13} />}
                    {micTesting ? "Listening (1.5s)..." : "Test Mic"}
                  </button>
                </div>

                <div
                  style={{
                    height: 5,
                    borderRadius: 999,
                    background: "var(--bg-recessed)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${Math.round(micLevel * 100)}%`,
                      height: "100%",
                      background: "var(--accent-sky)",
                      transition: "width 60ms linear",
                    }}
                  />
                </div>

                {micReport && (
                  <div style={{ fontSize: 11.5, color: micReport.ok ? "var(--emerald)" : "var(--crimson)" }}>
                    {micReport.ok
                      ? `${micReport.deviceName}: captured ${(micReport.bytes / 1024).toFixed(1)} KB, peak ${Math.round(micReport.peak * 100)}%${micReport.peak < 0.03 ? " (quiet — speak into mic or switch device)" : ""}`
                      : micReport.error || "Microphone test failed."}
                  </div>
                )}
              </div>

              <div className="surface-card" style={{ overflow: "hidden" }}>
                <ToggleRow
                  bordered={false}
                  title="Prefer Offline / Local Speech Recognition"
                  desc="Uses on-device ONNX or loopback Whisper STT without sending audio to cloud APIs."
                  checked={settings.voiceLocal}
                  onChange={(v) =>
                    void commit(
                      {
                        voiceLocal: v,
                        sttModel:
                          !v && (!settings.sttModel || settings.sttModel === "whisper-local")
                            ? "gemini:gemini-3.1-flash-lite"
                            : settings.sttModel,
                      },
                      true,
                    )
                  }
                />

                {settings.voiceLocal && !settings.sttModel && (
                  <div
                    style={{
                      margin: "0 14px 12px",
                      padding: "9px 11px",
                      borderRadius: 9,
                      background: "rgba(245, 158, 11, 0.08)",
                      border: "1px solid rgba(245, 158, 11, 0.28)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      fontSize: 12,
                    }}
                  >
                    <span style={{ color: "#FBBF24" }}>
                      Local-only speech expects a Whisper server on <span className="font-mono">127.0.0.1:8178</span>.
                    </span>
                    <button
                      className="btn btn-primary"
                      style={{ padding: "4px 10px", fontSize: 11.5 }}
                      onClick={() =>
                        void commit(
                          { voiceLocal: false, sttModel: "gemini:gemini-3.1-flash-lite" },
                          true,
                          "Switched STT to Gemini",
                        )
                      }
                    >
                      Use Gemini Speech
                    </button>
                  </div>
                )}

                <div style={{ padding: "12px 14px", borderTop: "1px solid var(--border-hairline)", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Speech Recognition Backend (STT)
                    </label>
                    <select
                      className="input-field"
                      value={settings.sttModel}
                      onChange={(e) => {
                        const val = e.target.value;
                        const isCloud = val.startsWith("gemini:") || val.startsWith("openai:");
                        void commit(
                          {
                            sttModel: val,
                            voiceLocal: isCloud ? false : val ? true : settings.voiceLocal,
                          },
                          true,
                          "Updated speech engine",
                        );
                      }}
                    >
                      <option value="">Auto (Gemini if configured / Default)</option>
                      <option value="gemini:gemini-3.1-flash-lite">Gemini Speech-to-Text (GEMINI_API_KEY)</option>
                      <option value="whisper-local">Local Whisper HTTP Server (127.0.0.1:8178)</option>
                      {boot.speechModels.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} {m.installed ? "(Installed Offline)" : "(Download below)"}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Voice Language (Optional BCP-47)
                    </label>
                    <input
                      className="input-field"
                      placeholder="Auto-detect (e.g. en, es)"
                      value={settings.voiceLanguage}
                      onChange={(e) =>
                        onUpdateBoot({ ...boot, settings: { ...settings, voiceLanguage: e.target.value } })
                      }
                      onBlur={() => void commit({ voiceLanguage: settings.voiceLanguage }, true)}
                    />
                  </div>
                </div>

                <div style={{ borderTop: "1px solid var(--border-hairline)", padding: "12px 14px" }}>
                  <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 3 }}>ONNX Offline Speech Models</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 8 }}>
                    {boot.speechModels.runtimeNote}
                  </div>
                  {speechMsg && <div style={{ fontSize: 11.5, color: "var(--accent-sky)", marginBottom: 6 }}>{speechMsg}</div>}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {boot.speechModels.models.map((m) => (
                      <div
                        key={m.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "8px 10px",
                          borderRadius: 9,
                          background: "var(--bg-recessed)",
                          border: "1px solid var(--border-hairline)",
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 500, fontSize: 12 }}>
                            {m.name} <span style={{ color: "var(--text-muted)" }}>({m.size})</span>
                          </div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{m.note}</div>
                        </div>
                        <div style={{ display: "flex", gap: 6 }}>
                          {m.installed ? (
                            <>
                              <button
                                className={settings.sttModel === m.id ? "btn btn-emerald" : "btn"}
                                onClick={() => void commit({ sttModel: m.id, voiceLocal: true }, true)}
                              >
                                {settings.sttModel === m.id ? "Selected" : "Select"}
                              </button>
                              <button
                                className="btn btn-danger"
                                disabled={speechBusy !== null}
                                onClick={async () => {
                                  setSpeechBusy(m.id);
                                  try {
                                    const res = await invoke<BootstrapPayload["speechModels"]>("remove_speech_model", {
                                      spec: m.id,
                                    });
                                    onUpdateBoot({ ...boot, speechModels: res });
                                    setSpeechMsg(`Removed ${m.name}`);
                                  } catch (e) {
                                    setSpeechMsg(String(e));
                                  } finally {
                                    setSpeechBusy(null);
                                  }
                                }}
                              >
                                <Trash2 size={12} />
                              </button>
                            </>
                          ) : (
                            <button
                              className="btn"
                              disabled={!boot.speechModels.runtimeAvailable || speechBusy !== null}
                              onClick={async () => {
                                setSpeechBusy(m.id);
                                try {
                                  const res = await invoke<BootstrapPayload["speechModels"]>("install_speech_model", {
                                    spec: m.id,
                                  });
                                  onUpdateBoot({ ...boot, speechModels: res });
                                  setSpeechMsg(`Installed ${m.name}`);
                                } catch (e) {
                                  setSpeechMsg(String(e));
                                } finally {
                                  setSpeechBusy(null);
                                }
                              }}
                            >
                              {speechBusy === m.id ? <Loader2 size={12} className="animate-spin-slow" /> : <Download size={12} />}
                              Install
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="surface-card" style={{ overflow: "hidden" }}>
                <ToggleRow
                  bordered={false}
                  title="Read Replies Aloud"
                  desc="Speaks FreeUp answers aloud using Windows System Voice or OpenAI TTS."
                  checked={settings.voiceOn}
                  onChange={(v) => void commit({ voiceOn: v })}
                />
                <div style={{ padding: "12px 14px", borderTop: "1px solid var(--border-hairline)", display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 10, alignItems: "end" }}>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Speech Output Engine
                    </label>
                    <select
                      className="input-field"
                      value={settings.voiceEngine}
                      onChange={(e) =>
                        void commit({ voiceEngine: e.target.value as AppSettings["voiceEngine"] })
                      }
                    >
                      <option value="system">Windows System Voice (Offline)</option>
                      <option value="openai">OpenAI Natural Voice</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Speech Rate ({settings.voiceRate.toFixed(1)}×)
                    </label>
                    <input
                      type="range"
                      min={0.6}
                      max={1.8}
                      step={0.1}
                      value={settings.voiceRate}
                      onChange={(e) => void commit({ voiceRate: parseFloat(e.target.value) })}
                      style={{ width: "100%" }}
                    />
                  </div>
                  <button
                    className="btn"
                    onClick={() => void invoke("test_voice", { rate: settings.voiceRate })}
                  >
                    <Volume2 size={13} />
                    Test Voice
                  </button>
                </div>
              </div>
            </>
          )}

          {pane === "safety" && (
            <>
              <h2 className="font-display" style={{ margin: 0, fontSize: 17.5, fontWeight: 600 }}>
                Safety Guardrails &amp; Drive Mode
              </h2>
              <div className="surface-card" style={{ overflow: "hidden" }}>
                <ToggleRow
                  bordered={false}
                  title="Authorize Unattended Drive Mode"
                  desc="Allows Drive mode to click and type continuously without per-step confirmation. Stop anytime with Esc × 2."
                  checked={settings.driveConsent}
                  onChange={(v) =>
                    void commit(
                      { driveConsent: v, mode: v ? settings.mode : settings.mode === "drive" ? "background" : settings.mode },
                      true,
                    )
                  }
                />
                <ToggleRow
                  title="Confirm Risky Actions in Safe Mode"
                  desc="Displays the floating ConfirmPill before irreversible sends, deletes, purchases, or shell actions."
                  checked={settings.confirmRisky}
                  onChange={(v) => void commit({ confirmRisky: v }, true)}
                />

                <div style={{ padding: "12px 14px", borderTop: "1px solid var(--border-hairline)", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Auto-Deny Countdown ({settings.countdownS}s)
                    </label>
                    <input
                      type="range"
                      min={3}
                      max={20}
                      step={1}
                      value={settings.countdownS}
                      onChange={(e) => void commit({ countdownS: parseInt(e.target.value, 10) })}
                      style={{ width: "100%" }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Action Pacing Delay ({settings.speed.toFixed(1)}s)
                    </label>
                    <input
                      type="range"
                      min={0.2}
                      max={1.5}
                      step={0.1}
                      value={settings.speed}
                      onChange={(e) => void commit({ speed: parseFloat(e.target.value) })}
                      style={{ width: "100%" }}
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {pane === "shortcuts" && (
            <>
              <h2 className="font-display" style={{ margin: 0, fontSize: 17.5, fontWeight: 600 }}>
                Global Windows Hotkeys
              </h2>
              <div className="surface-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Use key chords like <span className="kbd-pill">Ctrl+Space</span> or{" "}
                  <span className="kbd-pill">Ctrl+Shift+U</span>. Double-tapping{" "}
                  <span className="kbd-pill">Esc</span> always stops active execution immediately.
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Push-to-Talk Shortcut
                    </label>
                    <input
                      className="input-field font-mono"
                      value={settings.talkShortcut}
                      onChange={(e) =>
                        onUpdateBoot({ ...boot, settings: { ...settings, talkShortcut: e.target.value } })
                      }
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Toggle Command Hub Shortcut
                    </label>
                    <input
                      className="input-field font-mono"
                      value={settings.hubShortcut}
                      onChange={(e) =>
                        onUpdateBoot({ ...boot, settings: { ...settings, hubShortcut: e.target.value } })
                      }
                    />
                  </div>
                </div>
                <div>
                  <button
                    className="btn btn-primary"
                    onClick={() =>
                      void commit(
                        { talkShortcut: settings.talkShortcut, hubShortcut: settings.hubShortcut },
                        false,
                        "Global shortcuts saved",
                      )
                    }
                  >
                    Apply Shortcuts
                  </button>
                </div>
              </div>
            </>
          )}

          {pane === "privacy" && (
            <>
              <h2 className="font-display" style={{ margin: 0, fontSize: 17.5, fontWeight: 600 }}>
                Privacy Scope, Per-App Notes &amp; Memory
              </h2>

              <div className="surface-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>Capture Scope &amp; Private App Binding</span>
                  <button
                    className="btn"
                    style={{ padding: "4px 9px", fontSize: 11 }}
                    onClick={() =>
                      void invoke<RunningApp[]>("list_running_apps").then((runningApps) =>
                        onUpdateBoot({ ...boot, runningApps }),
                      )
                    }
                  >
                    <RefreshCw size={12} />
                    Refresh Apps
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Capture Scope
                    </label>
                    <select
                      className="input-field"
                      value={settings.captureMode}
                      onChange={(e) =>
                        void commit({ captureMode: e.target.value as AppSettings["captureMode"] }, true)
                      }
                    >
                      <option value="screen">Full Primary Screen</option>
                      <option value="app">Private Mode (Single Application Only)</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Bound Application (.exe)
                    </label>
                    <select
                      className="input-field"
                      value={settings.privateApp}
                      onChange={(e) =>
                        void commit({ privateApp: e.target.value, captureMode: "app" }, true)
                      }
                    >
                      <option value="">Select open Windows app...</option>
                      {boot.runningApps.map((app) => (
                        <option key={`${app.pid}-${app.exe}`} value={app.exe}>
                          {app.exe} {app.title ? `— ${app.title.slice(0, 32)}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="surface-card" style={{ overflow: "hidden" }}>
                <ToggleRow
                  bordered={false}
                  title="Per-App Playbook Notes (%USERPROFILE%\.freeup\app-notes.json)"
                  desc="Adds short per-app guidance only when that application is active."
                  checked={settings.appNotesEnabled}
                  onChange={(v) => void commit({ appNotesEnabled: v }, true)}
                />

                <div style={{ padding: "0 14px 12px", display: "grid", gridTemplateColumns: "160px 1fr auto", gap: 8 }}>
                  <input
                    className="input-field"
                    placeholder="App name (e.g. code)"
                    value={newAppName}
                    onChange={(e) => setNewAppName(e.target.value)}
                  />
                  <input
                    className="input-field"
                    placeholder="Rule / tip for this app..."
                    value={newAppNote}
                    onChange={(e) => setNewAppNote(e.target.value)}
                  />
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      if (!newAppName.trim() || !newAppNote.trim()) return;
                      const appNotes = await invoke<Record<string, string[]>>("save_app_note", {
                        appName: newAppName.trim(),
                        note: newAppNote.trim(),
                      });
                      onUpdateBoot({ ...boot, appNotes });
                      setNewAppNote("");
                    }}
                  >
                    Add
                  </button>
                </div>

                {Object.entries(boot.appNotes).map(([appName, notes]) => (
                  <div
                    key={appName}
                    style={{
                      padding: "10px 14px",
                      borderTop: "1px solid var(--border-hairline)",
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>{appName}</div>
                      <ul style={{ margin: "3px 0 0", paddingLeft: 16, fontSize: 11.5, color: "var(--text-secondary)" }}>
                        {notes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    </div>
                    <button
                      className="btn btn-danger"
                      style={{ padding: "4px 7px" }}
                      onClick={async () => {
                        const appNotes = await invoke<Record<string, string[]>>("remove_app_notes", {
                          appName,
                        });
                        onUpdateBoot({ ...boot, appNotes });
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="surface-card" style={{ overflow: "hidden" }}>
                <ToggleRow
                  bordered={false}
                  title="Persistent Memory Notes"
                  desc="User preferences carried cleanly across sessions."
                  checked={settings.memoryEnabled}
                  onChange={(v) => void commit({ memoryEnabled: v }, true)}
                />
                <div style={{ padding: "0 14px 14px" }}>
                  <textarea
                    className="input-field"
                    rows={3}
                    placeholder="Notes FreeUp should keep in mind (e.g., preferred browser, workspace conventions)..."
                    value={settings.memoryText}
                    onChange={(e) =>
                      onUpdateBoot({ ...boot, settings: { ...settings, memoryText: e.target.value } })
                    }
                    onBlur={() => void commit({ memoryText: settings.memoryText }, true, "Saved memory")}
                  />
                </div>
              </div>
            </>
          )}

          {pane === "about" && (
            <div className="surface-card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <OrbitalLogo state="idle" size={44} />
                <div>
                  <div className="font-display" style={{ fontSize: 19, fontWeight: 600 }}>
                    FreeUp Desktop
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                    Version 0.1.0 · Crafted for Windows by Tufail Akram
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                    <span className="font-mono">https://github.com/akram1089/freeup</span>
                  </div>
                </div>
              </div>

              <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.6 }}>
                FreeUp is an open-source MIT voice and screen computer-use assistant built natively for Windows 11/10
                with Rust (<span className="font-mono">freeup-windows</span>, Windows UI Automation, Windows Graphics
                Capture), Tauri v2, and Python Brain orchestration.
              </div>

              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--bg-recessed)",
                  border: "1px solid var(--border-hairline)",
                  fontSize: 11.5,
                  color: "var(--text-secondary)",
                  lineHeight: 1.55,
                }}
              >
                <div style={{ fontWeight: 600, color: "var(--text-primary)", marginBottom: 4 }}>
                  Open-Source Attributions (MIT License)
                </div>
                Original cross-platform Freefall protocol &amp; core architecture by{" "}
                <strong>walidboulanouar/freefall</strong>; inspired by{" "}
                <strong>aievolutionpl/Voice-control-agent</strong>. Windows Desktop edition, Tauri v2 companion UI, and
                brand redesign authored by <strong>Tufail Akram</strong>.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
