import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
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
} from "lucide-react";
import type { AgentCliInfo, AppSettings, BootstrapPayload, RunningApp } from "../types";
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
  const [newAppName, setNewAppName] = useState("");
  const [newAppNote, setNewAppNote] = useState("");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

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
  }: {
    title: string;
    desc: string;
    checked: boolean;
    onChange: (next: boolean) => void;
  }) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "6px 0" }}>
      <div>
        <div style={{ fontWeight: 500, fontSize: 13 }}>{title}</div>
        <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{desc}</div>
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
    <div style={{ display: "grid", gridTemplateColumns: "196px 1fr", height: "100%", minHeight: 0 }}>
      {/* Sub-navigation */}
      <div
        style={{
          borderRight: "1px solid var(--border-subtle)",
          padding: "16px 10px",
          display: "flex",
          flexDirection: "column",
          gap: 4,
          background: "rgba(7, 11, 20, 0.2)",
        }}
      >
        <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--text-muted)", padding: "0 8px 6px", textTransform: "uppercase" }}>
          Preferences
        </div>
        {PANES.map((p) => {
          const active = pane === p.id;
          return (
            <button
              key={p.id}
              onClick={() => setPane(p.id)}
              className="btn"
              style={{
                justifyContent: "flex-start",
                padding: "8px 10px",
                borderColor: active ? "var(--border-cyan)" : "transparent",
                background: active ? "rgba(37, 99, 235, 0.2)" : "transparent",
                color: active ? "#FFFFFF" : "var(--text-secondary)",
              }}
            >
              {p.icon}
              {p.label}
            </button>
          );
        })}
        {saveNotice && (
          <div style={{ marginTop: "auto", padding: 8, fontSize: 11, color: "#6EE7B7" }}>
            {saveNotice}
          </div>
        )}
      </div>

      {/* Pane Content */}
      <div className="scroll-y" style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 14 }}>
        {pane === "general" && (
          <>
            <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
              General & Orbital Overlay
            </h2>

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Default Operating Mode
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
                    Appearance Theme
                  </label>
                  <select
                    className="input-field"
                    value={settings.theme}
                    onChange={(e) => void commit({ theme: e.target.value as AppSettings["theme"] }, false, "Theme updated")}
                  >
                    <option value="dark">Obsidian Dark (Cobalt & Cyan)</option>
                    <option value="light">Crisp Light</option>
                    <option value="system">Follow Windows Theme</option>
                  </select>
                </div>
              </div>

              <div>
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
                desc="Launches and supervises freeup.cli serve on loopback automatically."
                checked={settings.autoStartBrain}
                onChange={(v) => void commit({ autoStartBrain: v }, true)}
              />
            </div>

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 2 }}>Orbital Prism Overlay</div>
              <ToggleRow
                title="Show Orbital Cursor Overlay"
                desc="Displays the floating Cobalt/Cyan prism, target ripples & voice halo."
                checked={settings.showBuddy}
                onChange={(v) => void commit({ showBuddy: v })}
              />
              <ToggleRow
                title="Follow Windows Mouse Pointer"
                desc="Tracks your cursor smoothly when idle instead of parking at center."
                checked={settings.followCursor}
                onChange={(v) => void commit({ followCursor: v })}
              />
              <ToggleRow
                title="Enable Guide Mode Visual Ink"
                desc="Allow AI to render boxes, arrows, step badges, and answer cards on screen."
                checked={settings.drawingOn}
                onChange={(v) => void commit({ drawingOn: v })}
              />
              <ToggleRow
                title="Let AI See FreeUp Windows"
                desc="Disable to exclude FreeUp windows from Windows Graphics Capture (WDA_EXCLUDEFROMCAPTURE)."
                checked={settings.letModelSeeFreeup}
                onChange={(v) => void commit({ letModelSeeFreeup: v })}
              />
              <div style={{ marginTop: 4 }}>
                <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                  Orbital Travel Speed
                </label>
                <select
                  className="input-field"
                  style={{ width: 180 }}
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
              <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
                Models, Live Audio & Windows Credential Vault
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
                className="glass-card font-mono selectable"
                style={{ padding: 12, margin: 0, fontSize: 11, maxHeight: 160, overflowY: "auto", color: "#67E8F9" }}
              >
                {doctorOut}
              </pre>
            )}

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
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
                    Planner Strategy (Decider)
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
            </div>

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 9 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontWeight: 600, fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
                  <KeyRound size={14} style={{ color: "#22D3EE" }} />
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
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {clis.map((c) => (
                    <span key={c.id} className={c.status === "ready" ? "badge badge-emerald" : "badge badge-muted"}>
                      {c.id}: {c.status}
                    </span>
                  ))}
                </div>
              )}

              {keyMsg && <div style={{ fontSize: 11.5, color: "#67E8F9" }}>{keyMsg}</div>}

              {boot.allKeyAccounts.map((acc) => {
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
                      padding: 8,
                      borderRadius: 9,
                      background: "var(--bg-input)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div style={{ width: 175 }}>
                      <div className="font-mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                        {acc}
                      </div>
                      <div style={{ fontSize: 10.5, color: isSaved ? "#6EE7B7" : "var(--text-muted)" }}>
                        {isSaved ? "Saved in Windows Vault ✓" : "Not configured"}
                      </div>
                    </div>
                    <input
                      type="password"
                      className="input-field"
                      placeholder={isSaved ? "•••••••• (enter new key to replace)" : "Paste key..."}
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
            <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
              Voice Input & On-Device Speech (STT / TTS)
            </h2>

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <ToggleRow
                title="Prefer Offline / Local Speech Recognition"
                desc="Runs speech-to-text locally without sending audio clips to cloud STT."
                checked={settings.voiceLocal}
                onChange={(v) => void commit({ voiceLocal: v }, true)}
              />

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Active On-Device STT Model
                  </label>
                  <select
                    className="input-field"
                    value={settings.sttModel}
                    onChange={(e) => void commit({ sttModel: e.target.value }, true)}
                  >
                    <option value="">Auto / Provider Default</option>
                    <option value="whisper-local">Local Whisper HTTP Server</option>
                    {boot.speechModels.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} {m.installed ? "(Installed)" : "(Download below)"}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Voice Language (Optional BCP-47, e.g. en, es)
                  </label>
                  <input
                    className="input-field"
                    placeholder="Auto-detect"
                    value={settings.voiceLanguage}
                    onChange={(e) =>
                      onUpdateBoot({ ...boot, settings: { ...settings, voiceLanguage: e.target.value } })
                    }
                    onBlur={() => void commit({ voiceLanguage: settings.voiceLanguage }, true)}
                  />
                </div>
              </div>

              <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 10 }}>
                <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 4 }}>ONNX Offline Speech Models</div>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginBottom: 8 }}>
                  {boot.speechModels.runtimeNote}
                </div>
                {speechMsg && <div style={{ fontSize: 11.5, color: "#67E8F9", marginBottom: 6 }}>{speechMsg}</div>}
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
                        background: "var(--bg-input)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 12 }}>
                          {m.name} <span style={{ color: "var(--text-muted)" }}>({m.size})</span>
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>{m.note}</div>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        {m.installed ? (
                          <>
                            <button
                              className={settings.sttModel === m.id ? "btn btn-emerald" : "btn"}
                              onClick={() => void commit({ sttModel: m.id, voiceLocal: true }, true)}
                            >
                              {settings.sttModel === m.id ? "Selected ✓" : "Select"}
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

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <ToggleRow
                title="Read Replies Aloud"
                desc="Speaks FreeUp answers aloud using Windows System.Speech or OpenAI TTS."
                checked={settings.voiceOn}
                onChange={(v) => void commit({ voiceOn: v })}
              />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 10, alignItems: "end" }}>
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
            <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
              Safety Guardrails & Drive Mode
            </h2>
            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <ToggleRow
                title="Authorize Unattended Drive Mode"
                desc="Allows Drive mode to execute UI actions continuously without per-step prompts. You remain in control with Esc × 2."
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
                desc="Shows a non-activating confirmation pill before irreversible sends, deletes, purchases, or shell actions."
                checked={settings.confirmRisky}
                onChange={(v) => void commit({ confirmRisky: v }, true)}
              />

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 4 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Confirmation Auto-Deny Timeout ({settings.countdownS}s)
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
            <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
              Global Windows Hotkeys
            </h2>
            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Enter key combinations such as <span className="kbd-pill">Ctrl+Space</span>,{" "}
                <span className="kbd-pill">Ctrl+Shift+U</span>, or <span className="kbd-pill">Alt+Space</span>.
                Double-tapping <span className="kbd-pill">Esc</span> always acts as a hardware emergency stop.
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
                  Apply Global Shortcuts
                </button>
              </div>
            </div>
          </>
        )}

        {pane === "privacy" && (
          <>
            <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
              Privacy Scope, Per-App Notes & Memory
            </h2>

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>Capture Scope & Private App Binding</span>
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
                  Refresh Open Apps
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Capture Mode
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

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 9 }}>
              <ToggleRow
                title="Enable Per-App Playbook Notes (~/.freeup/app-notes.json)"
                desc="Injects custom per-app reminders only when that app is in focus."
                checked={settings.appNotesEnabled}
                onChange={(v) => void commit({ appNotesEnabled: v }, true)}
              />

              <div style={{ display: "grid", gridTemplateColumns: "160px 1fr auto", gap: 8 }}>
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
                  Add Note
                </button>
              </div>

              {Object.entries(boot.appNotes).map(([appName, notes]) => (
                <div
                  key={appName}
                  style={{
                    padding: "8px 10px",
                    borderRadius: 9,
                    background: "var(--bg-input)",
                    border: "1px solid var(--border-subtle)",
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 12, color: "#67E8F9" }}>{appName}</div>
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

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
              <ToggleRow
                title="Persistent Memory Notes"
                desc="Context preferences carried across your sessions."
                checked={settings.memoryEnabled}
                onChange={(v) => void commit({ memoryEnabled: v }, true)}
              />
              <textarea
                className="input-field"
                rows={3}
                placeholder="Write concise notes FreeUp should remember (e.g., preferred browser, workspace conventions)..."
                value={settings.memoryText}
                onChange={(e) =>
                  onUpdateBoot({ ...boot, settings: { ...settings, memoryText: e.target.value } })
                }
                onBlur={() => void commit({ memoryText: settings.memoryText }, true, "Saved memory")}
              />
            </div>
          </>
        )}

        {pane === "about" && (
          <div className="glass-card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <OrbitalLogo state="idle" size={56} />
              <div>
                <div className="font-display" style={{ fontSize: 22, fontWeight: 700 }}>
                  FreeUp Desktop
                </div>
                <div style={{ fontSize: 13, color: "#67E8F9", fontWeight: 600 }}>
                  Version 0.1.0 · Crafted by Tufail Akram
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                  GitHub: <span className="font-mono">https://github.com/akram1089/freeup</span>
                </div>
              </div>
            </div>

            <div style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              FreeUp is an open-source MIT voice & screen computer-use agent built natively for Windows 11/10 with
              Rust (`freeup-windows`, Windows UI Automation, Windows Graphics Capture), Tauri v2, and Python Brain
              orchestration.
            </div>

            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: "var(--bg-input)",
                border: "1px solid var(--border-subtle)",
                fontSize: 11.5,
                color: "var(--text-secondary)",
              }}
            >
              <div style={{ fontWeight: 600, color: "var(--text-primary)", marginBottom: 4 }}>
                Open-Source Attributions (MIT License)
              </div>
              Original cross-platform Freefall protocol & core architecture by{" "}
              <strong>walidboulanouar/freefall</strong>; inspired by{" "}
              <strong>aievolutionpl/Voice-control-agent</strong>. Windows Desktop edition, Tauri v2 Orbital HUD, and
              brand redesign authored by <strong>Tufail Akram</strong>.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
