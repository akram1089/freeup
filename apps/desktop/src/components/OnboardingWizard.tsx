import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  KeyRound,
  Loader2,
  Mic,
  MonitorCheck,
  Play,
  ShieldCheck,
  Trash2,
  Volume2,
  XCircle,
} from "lucide-react";
import type { AgentCliInfo, AppSettings, BootstrapPayload } from "../types";
import { OrbitalLogo } from "./OrbitalLogo";

interface Props {
  boot: BootstrapPayload;
  onUpdateBoot: (next: BootstrapPayload) => void;
  onFinish: () => void;
}

const STEP_TITLES = [
  "Welcome to FreeUp",
  "Model & Credentials",
  "Windows Readiness & Voice",
  "Privacy & Disclosure",
  "Ready to Launch",
];

export const OnboardingWizard: React.FC<Props> = ({ boot, onUpdateBoot, onFinish }) => {
  const [step, setStep] = useState(0);
  const [clis, setClis] = useState<AgentCliInfo[]>([]);
  const [keyInput, setKeyInput] = useState("");
  const [keyStatus, setKeyStatus] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [checkingKey, setCheckingKey] = useState(false);
  const [speechBusy, setSpeechBusy] = useState<string | null>(null);
  const [speechMsg, setSpeechMsg] = useState<string | null>(null);
  const [consentChecked, setConsentChecked] = useState(boot.disclosureCovered);
  const [busyFinish, setBusyFinish] = useState(false);

  const settings = boot.settings;
  const activeProvider =
    boot.providers.find((p) => p.name.toLowerCase() === settings.provider.toLowerCase()) ??
    boot.providers[0];

  useEffect(() => {
    void invoke<AgentCliInfo[]>("detect_agent_clis")
      .then((res) => setClis(res || []))
      .catch(() => setClis([]));
  }, []);

  useEffect(() => {
    setConsentChecked(boot.disclosureCovered);
  }, [boot.disclosureCovered]);

  const updateSettings = async (patch: Partial<AppSettings>, reconnect = false) => {
    const next = { ...settings, ...patch };
    const updated = await invoke<BootstrapPayload>("save_settings", {
      settings: next,
      reconnect,
    });
    onUpdateBoot(updated);
    return updated;
  };

  const handleSaveKey = async () => {
    if (!activeProvider.keyAccount || !keyInput.trim()) return;
    setKeyError(null);
    setKeyStatus("Saving to Windows Credential Manager...");
    try {
      const updated = await invoke<BootstrapPayload>("save_api_key", {
        account: activeProvider.keyAccount,
        value: keyInput.trim(),
      });
      onUpdateBoot(updated);
      setKeyInput("");
      setKeyStatus(`Saved ${activeProvider.keyAccount} safely in Windows Vault.`);
    } catch (e) {
      setKeyStatus(null);
      setKeyError(String(e));
    }
  };

  const handleCheckKey = async () => {
    if (!activeProvider.keyAccount) return;
    setCheckingKey(true);
    setKeyError(null);
    setKeyStatus("Testing live connection...");
    try {
      const msg = await invoke<string>("check_api_key", {
        provider: activeProvider.name,
        model: settings.model || activeProvider.defaultModel,
        account: activeProvider.keyAccount,
        value: keyInput.trim(),
      });
      setKeyStatus(msg);
    } catch (e) {
      setKeyStatus(null);
      setKeyError(String(e));
    } finally {
      setCheckingKey(false);
    }
  };

  const handleSpeechAction = async (action: "install" | "remove", spec: string) => {
    setSpeechBusy(spec);
    setSpeechMsg(null);
    try {
      const res = await invoke<BootstrapPayload["speechModels"]>(
        action === "install" ? "install_speech_model" : "remove_speech_model",
        { spec },
      );
      onUpdateBoot({ ...boot, speechModels: res });
      setSpeechMsg(action === "install" ? `Installed ${spec}` : `Removed ${spec}`);
    } catch (e) {
      setSpeechMsg(String(e));
    } finally {
      setSpeechBusy(null);
    }
  };

  const acceptDisclosure = async () => {
    const req = boot.recipients.length > 0 ? boot.recipients : ["__local__"];
    const merged = Array.from(new Set([...settings.disclosureAccepted, ...req]));
    await updateSettings({ disclosureAccepted: merged }, true);
  };

  const finishWizard = async (runPractice: boolean) => {
    setBusyFinish(true);
    try {
      if (consentChecked && !boot.disclosureCovered) {
        await acceptDisclosure();
      }
      await updateSettings({ onboarded: true }, true);
      if (runPractice) {
        await invoke("ask_task", {
          text: "Describe what is on my screen right now",
          replay: false,
          routineOnly: false,
        });
      }
      await invoke("show_main");
      onFinish();
    } finally {
      setBusyFinish(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "22px 28px" }}>
      <div
        style={{
          width: "100%",
          maxWidth: 660,
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          height: "100%",
          gap: 18,
        }}
      >
        {/* Minimalist Stepper Header */}
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <OrbitalLogo state="idle" size={28} />
              <div>
                <h2 className="font-display" style={{ margin: 0, fontSize: 17.5, fontWeight: 600 }}>
                  {STEP_TITLES[step]}
                </h2>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                  FreeUp Setup · Step {step + 1} of {STEP_TITLES.length}
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 5 }}>
            {STEP_TITLES.map((t, i) => (
              <button
                key={t}
                onClick={() => setStep(i)}
                style={{
                  height: 3.5,
                  borderRadius: 999,
                  border: "none",
                  cursor: "pointer",
                  background: i <= step ? "var(--cta-bg)" : "var(--bg-hover)",
                  transition: "background-color 140ms ease",
                }}
                title={t}
              />
            ))}
          </div>
        </div>

        {/* Scrollable Step Content */}
        <div className="scroll-y" style={{ flex: 1, paddingRight: 4, display: "flex", flexDirection: "column", gap: 14 }}>
          {step === 0 && (
            <>
              <div className="surface-card" style={{ padding: 20 }}>
                <div className="font-display" style={{ fontSize: 19, fontWeight: 600, marginBottom: 6 }}>
                  Your computer. Your AI. Your control.
                </div>
                <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 13, lineHeight: 1.55 }}>
                  Built natively for Windows 11 &amp; 10 by <strong style={{ color: "var(--text-primary)" }}>Tufail Akram</strong>.
                  Speak or type what you need — FreeUp combines Windows UI Automation and hardware screen capture
                  with strict local guardrails.
                </p>
              </div>

              <div className="surface-card" style={{ overflow: "hidden" }}>
                {[
                  { title: "Dry-run", desc: "Inspects your screen and plans actions without moving the pointer or typing." },
                  { title: "Safe Mode (Default)", desc: "Runs routine actions while confirming irreversible steps in a floating pill." },
                  { title: "Drive Mode", desc: "Unattended control guarded by low-level manual takeover & Esc × 2 emergency stop." },
                  { title: "Guide Mode", desc: "Draws clean visual arrows, highlights, and answer cards — posts zero input." },
                ].map((m, idx) => (
                  <div
                    key={m.title}
                    style={{
                      padding: "11px 14px",
                      borderTop: idx > 0 ? "1px solid var(--border-hairline)" : "none",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      gap: 14,
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 12.5, width: 150, flexShrink: 0 }}>{m.title}</div>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)", flex: 1 }}>{m.desc}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div className="surface-card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Select AI Provider</div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
                  {boot.providers.map((p) => {
                    const selected = p.name === activeProvider.name;
                    const keySaved = p.keyAccount ? boot.savedKeys.includes(p.keyAccount) : false;
                    return (
                      <button
                        key={p.name}
                        onClick={() =>
                          void updateSettings({ provider: p.name, model: p.defaultModel }, false)
                        }
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          padding: "9px 6px",
                          gap: 3,
                          borderRadius: 9,
                          fontFamily: "inherit",
                          cursor: "pointer",
                          border: selected ? "1px solid var(--border-accent)" : "1px solid var(--border-subtle)",
                          background: selected ? "var(--bg-active)" : "var(--bg-recessed)",
                          color: "var(--text-primary)",
                          transition: "all 120ms ease",
                        }}
                      >
                        <span style={{ fontWeight: selected ? 600 : 500, fontSize: 12 }}>{p.name}</span>
                        <span style={{ fontSize: 10, color: keySaved ? "var(--emerald)" : "var(--text-muted)" }}>
                          {p.keyAccount ? (keySaved ? "Key saved" : "Needs key") : p.vendor}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Model ID
                    </label>
                    <input
                      className="input-field font-mono"
                      value={settings.model}
                      onChange={(e) => onUpdateBoot({ ...boot, settings: { ...settings, model: e.target.value } })}
                      onBlur={() => void updateSettings({ model: settings.model }, false)}
                      placeholder={activeProvider.defaultModel}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                      Key Guidance
                    </label>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", paddingTop: 7 }}>
                      {activeProvider.keyHint}
                    </div>
                  </div>
                </div>

                {activeProvider.keyAccount && (
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      background: "var(--bg-recessed)",
                      border: "1px solid var(--border-hairline)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 12, fontWeight: 500, display: "flex", alignItems: "center", gap: 6 }}>
                        <KeyRound size={13} style={{ color: "var(--text-muted)" }} />
                        Windows Vault · <span className="font-mono">{activeProvider.keyAccount}</span>
                      </span>
                      {boot.savedKeys.includes(activeProvider.keyAccount) ? (
                        <span className="badge badge-emerald">Saved</span>
                      ) : (
                        <span className="badge badge-muted">Not set</span>
                      )}
                    </div>

                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        type="password"
                        className="input-field"
                        placeholder={`Paste ${activeProvider.keyAccount}...`}
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                      />
                      <button className="btn btn-primary" disabled={!keyInput.trim()} onClick={() => void handleSaveKey()}>
                        Save
                      </button>
                      <button className="btn" disabled={checkingKey} onClick={() => void handleCheckKey()}>
                        {checkingKey ? <Loader2 size={13} className="animate-spin-slow" /> : "Test"}
                      </button>
                    </div>

                    {keyStatus && <div style={{ fontSize: 11.5, color: "var(--emerald)" }}>{keyStatus}</div>}
                    {keyError && <div style={{ fontSize: 11.5, color: "var(--crimson)" }}>{keyError}</div>}
                  </div>
                )}
              </div>

              {clis.length > 0 && (
                <div className="surface-card" style={{ padding: 12 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 500, color: "var(--text-secondary)", marginBottom: 6 }}>
                    Detected Local Agent CLIs
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {clis.map((c) => (
                      <span key={c.id} className={c.status === "ready" ? "badge badge-emerald" : "badge badge-muted"}>
                        {c.id}: {c.status}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <div className="surface-card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontWeight: 600, fontSize: 13, display: "flex", alignItems: "center", gap: 7 }}>
                    <MonitorCheck size={14.5} style={{ color: "var(--text-muted)" }} />
                    Windows System Readiness
                  </span>
                  <button
                    className="btn"
                    style={{ padding: "4px 9px", fontSize: 11.5 }}
                    onClick={() =>
                      void invoke<BootstrapPayload["readiness"]>("get_readiness").then((r) =>
                        onUpdateBoot({ ...boot, readiness: r }),
                      )
                    }
                  >
                    Re-check
                  </button>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {[
                    {
                      label: "Windows.Graphics.Capture",
                      ok: boot.readiness.system.capture_supported,
                      detail: `${boot.readiness.system.displays.length} display(s) active`,
                    },
                    {
                      label: "Windows UI Automation",
                      ok: boot.readiness.system.uia_available,
                      detail: "Semantic control tree ready",
                    },
                    {
                      label: "Audio Input (WASAPI / WinMM)",
                      ok: boot.readiness.micAvailable,
                      detail:
                        boot.readiness.audioDevices.length > 0
                          ? boot.readiness.audioDevices[0].name
                          : "No capture device found",
                    },
                    {
                      label: "Process Privilege",
                      ok: true,
                      detail: boot.readiness.system.elevated
                        ? "Elevated (Administrator)"
                        : "Standard User (recommended)",
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={{
                        padding: 10,
                        borderRadius: 9,
                        background: "var(--bg-recessed)",
                        border: "1px solid var(--border-hairline)",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 8,
                      }}
                    >
                      {item.ok ? (
                        <CheckCircle2 size={15} style={{ color: "var(--emerald)", flexShrink: 0, marginTop: 1 }} />
                      ) : (
                        <XCircle size={15} style={{ color: "var(--crimson)", flexShrink: 0, marginTop: 1 }} />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 500, fontSize: 12 }}>{item.label}</div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {item.detail}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="surface-card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 13, display: "flex", alignItems: "center", gap: 7 }}>
                    <Mic size={14.5} style={{ color: "var(--text-muted)" }} />
                    Microphone &amp; Speech
                  </span>
                  <button
                    className="btn"
                    style={{ padding: "4px 9px", fontSize: 11 }}
                    onClick={() => void invoke("test_voice", { rate: settings.voiceRate })}
                  >
                    <Volume2 size={12} />
                    Test Voice
                  </button>
                </div>

                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Microphone Input Device
                  </label>
                  <select
                    className="input-field"
                    value={settings.micDeviceId ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      void updateSettings(
                        { micDeviceId: raw === "" ? null : parseInt(raw, 10) },
                        false,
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
                </div>

                <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{boot.speechModels.runtimeNote}</div>
                {speechMsg && <div style={{ fontSize: 11.5, color: "var(--accent-sky)" }}>{speechMsg}</div>}
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {boot.speechModels.models.slice(0, 3).map((m) => (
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
                          {m.name} <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>({m.size})</span>
                          {m.recommended && (
                            <span className="badge badge-neutral" style={{ marginLeft: 6, fontSize: 10 }}>
                              Recommended
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{m.note}</div>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        {m.installed ? (
                          <>
                            <button
                              className={settings.sttModel === m.id ? "btn btn-emerald" : "btn"}
                              style={{ padding: "4px 9px", fontSize: 11 }}
                              onClick={() => void updateSettings({ sttModel: m.id, voiceLocal: true }, false)}
                            >
                              {settings.sttModel === m.id ? "Active" : "Use"}
                            </button>
                            <button
                              className="btn btn-danger"
                              style={{ padding: "4px 8px", fontSize: 11 }}
                              disabled={speechBusy !== null}
                              onClick={() => void handleSpeechAction("remove", m.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </>
                        ) : (
                          <button
                            className="btn"
                            style={{ padding: "4px 9px", fontSize: 11 }}
                            disabled={!boot.speechModels.runtimeAvailable || speechBusy !== null}
                            onClick={() => void handleSpeechAction("install", m.id)}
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
            </>
          )}

          {step === 3 && (
            <div className="surface-card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontWeight: 600, fontSize: 14.5, display: "flex", alignItems: "center", gap: 8 }}>
                <ShieldCheck size={17} style={{ color: "var(--emerald)" }} />
                Data &amp; Privacy Disclosure
              </div>
              <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 12.5, lineHeight: 1.55 }}>
                FreeUp captures your selected screen or single app window only when you trigger a request or hold Talk.
                API keys stay in <strong style={{ color: "var(--text-primary)" }}>Windows Credential Manager</strong>, and zero remote telemetry is sent.
              </p>

              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--bg-recessed)",
                  border: "1px solid var(--border-hairline)",
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 6 }}>
                  Recipients for current configuration ({settings.provider})
                </div>
                {boot.recipients.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--emerald)" }}>
                    Local / Offline only — nothing leaves your PC.
                  </div>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 18, color: "var(--text-primary)", fontSize: 12.5 }}>
                    {boot.recipients.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  border: consentChecked ? "1px solid var(--border-accent)" : "1px solid var(--border-subtle)",
                  background: consentChecked ? "var(--bg-active)" : "var(--bg-recessed)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setConsentChecked(val);
                    if (val) void acceptDisclosure();
                  }}
                />
                <span style={{ fontSize: 12.5 }}>
                  I understand what data is shared during tasks and consent to connect.
                </span>
              </label>
            </div>
          )}

          {step === 4 && (
            <div className="surface-card" style={{ padding: 28, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
              <OrbitalLogo state="done" size={44} />
              <div className="font-display" style={{ fontSize: 18.5, fontWeight: 600 }}>
                FreeUp is ready on Windows
              </div>
              <p style={{ margin: 0, maxWidth: 460, color: "var(--text-secondary)", fontSize: 12.5, lineHeight: 1.55 }}>
                Press <span className="kbd-pill">{settings.talkShortcut}</span> to talk anytime,{" "}
                <span className="kbd-pill">{settings.hubShortcut}</span> to toggle Command Hub, or double-tap{" "}
                <span className="kbd-pill">Esc</span> to stop any action immediately.
              </p>
              <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                <button className="btn" disabled={busyFinish} onClick={() => void finishWizard(true)}>
                  <Play size={13} style={{ color: "var(--emerald)" }} />
                  Try Practice Task
                </button>
                <button className="btn btn-primary" disabled={busyFinish} onClick={() => void finishWizard(false)}>
                  {busyFinish ? <Loader2 size={13} className="animate-spin-slow" /> : <CheckCircle2 size={13} />}
                  Open Command Hub
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 10, borderTop: "1px solid var(--border-hairline)" }}>
          <button className="btn btn-ghost" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
            <ChevronLeft size={14} />
            Back
          </button>

          {step < STEP_TITLES.length - 1 ? (
            <button className="btn btn-primary" onClick={() => setStep((s) => Math.min(STEP_TITLES.length - 1, s + 1))}>
              Continue
              <ChevronRight size={14} />
            </button>
          ) : (
            <button className="btn btn-primary" disabled={busyFinish} onClick={() => void finishWizard(false)}>
              Finish Setup
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
