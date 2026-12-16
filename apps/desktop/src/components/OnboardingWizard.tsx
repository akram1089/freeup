import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  KeyRound,
  Loader2,
  Mic,
  MonitorCheck,
  Play,
  ShieldCheck,
  Sparkles,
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
  "AI Model & Vault",
  "Windows Readiness & Voice",
  "Privacy & Disclosure",
  "Practice Run",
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
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "22px 26px", gap: 18 }}>
      {/* Stepper Header */}
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <OrbitalLogo state="idle" size={32} />
            <div>
              <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
                {STEP_TITLES[step]}
              </h2>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                FreeUp Setup Wizard · Built by Tufail Akram
              </div>
            </div>
          </div>
          <span className="badge badge-cobalt">
            Step {step + 1} of {STEP_TITLES.length}
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
          {STEP_TITLES.map((t, i) => (
            <button
              key={t}
              onClick={() => setStep(i)}
              style={{
                height: 5,
                borderRadius: 999,
                border: "none",
                cursor: "pointer",
                background: i <= step ? "var(--gradient-brand)" : "rgba(148, 163, 184, 0.2)",
              }}
              title={t}
            />
          ))}
        </div>
      </div>

      {/* Step Body */}
      <div className="scroll-y" style={{ flex: 1, paddingRight: 4, display: "flex", flexDirection: "column", gap: 14 }}>
        {step === 0 && (
          <>
            <div
              className="glass-card"
              style={{
                padding: 18,
                borderColor: "var(--border-cobalt)",
                background: "linear-gradient(135deg, rgba(37,99,235,0.14), rgba(6,182,212,0.08))",
              }}
            >
              <div className="font-display" style={{ fontSize: 20, fontWeight: 700, marginBottom: 6 }}>
                Meet FreeUp — Voice & Screen Computer-Use Agent
              </div>
              <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 13.5, lineHeight: 1.55 }}>
                Engineered for Windows 11/10 by <strong style={{ color: "var(--text-primary)" }}>Tufail Akram</strong>.
                Speak or type what you want done — FreeUp reads Windows UI Automation trees & hardware capture
                frames, plans cleanly, and keeps you in complete control.
              </p>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[
                { title: "Dry-run", desc: "Inspects screen & plans steps without moving your mouse or typing." },
                { title: "Safe Mode (Default)", desc: "Executes routine clicks with confirmation pills before risky actions." },
                { title: "Drive Mode", desc: "Unattended control — pause instantly anytime with Esc × 2." },
                { title: "Guide Mode", desc: "Draws arrows, boxes & step badges on your screen — never touches input." },
              ].map((m) => (
                <div key={m.title} className="glass-card" style={{ padding: 12 }}>
                  <div style={{ fontWeight: 600, color: "#67E8F9", marginBottom: 4 }}>{m.title}</div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{m.desc}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                <Cpu size={15} style={{ color: "#22D3EE" }} />
                Choose AI Model Provider
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
                {boot.providers.map((p) => {
                  const selected = p.name === activeProvider.name;
                  const keySaved = p.keyAccount ? boot.savedKeys.includes(p.keyAccount) : false;
                  return (
                    <button
                      key={p.name}
                      className={selected ? "btn btn-primary" : "btn"}
                      style={{ flexDirection: "column", padding: "8px 6px", gap: 3, height: "auto" }}
                      onClick={() =>
                        void updateSettings({ provider: p.name, model: p.defaultModel }, false)
                      }
                    >
                      <span style={{ fontWeight: 600 }}>{p.name}</span>
                      <span style={{ fontSize: 10, opacity: 0.85 }}>
                        {p.keyAccount ? (keySaved ? "Key Saved ✓" : "Needs Key") : p.vendor}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 4 }}>
                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Model Name
                  </label>
                  <input
                    className="input-field"
                    value={settings.model}
                    onChange={(e) => onUpdateBoot({ ...boot, settings: { ...settings, model: e.target.value } })}
                    onBlur={() => void updateSettings({ model: settings.model }, false)}
                    placeholder={activeProvider.defaultModel}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, color: "var(--text-secondary)", display: "block", marginBottom: 4 }}>
                    Provider Note
                  </label>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", paddingTop: 7 }}>
                    {activeProvider.keyHint}
                  </div>
                </div>
              </div>

              {activeProvider.keyAccount && (
                <div
                  style={{
                    marginTop: 4,
                    padding: 12,
                    borderRadius: 10,
                    background: "var(--bg-input)",
                    border: "1px solid var(--border-subtle)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                      <KeyRound size={14} style={{ color: "#22D3EE" }} />
                      Windows Credential Vault · {activeProvider.keyAccount}
                    </span>
                    {boot.savedKeys.includes(activeProvider.keyAccount) ? (
                      <span className="badge badge-emerald">Saved in Vault</span>
                    ) : (
                      <span className="badge badge-muted">Not Saved</span>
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
                      Save Key
                    </button>
                    <button className="btn" disabled={checkingKey} onClick={() => void handleCheckKey()}>
                      {checkingKey ? <Loader2 size={13} className="animate-spin-slow" /> : "Test Key"}
                    </button>
                  </div>

                  {keyStatus && <div style={{ fontSize: 11.5, color: "#6EE7B7" }}>{keyStatus}</div>}
                  {keyError && <div style={{ fontSize: 11.5, color: "#FCA5A5" }}>{keyError}</div>}
                </div>
              )}
            </div>

            {clis.length > 0 && (
              <div className="glass-card" style={{ padding: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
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
            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                  <MonitorCheck size={15} style={{ color: "#22D3EE" }} />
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
                    detail: `${boot.readiness.system.displays.length} display(s) ready`,
                  },
                  {
                    label: "Windows UI Automation (UIA)",
                    ok: boot.readiness.system.uia_available,
                    detail: "Semantic element tree enabled",
                  },
                  {
                    label: "Microphone Input (WinMM)",
                    ok: boot.readiness.micAvailable,
                    detail:
                      boot.readiness.audioDevices.length > 0
                        ? boot.readiness.audioDevices[0].name
                        : "No capture device found",
                  },
                  {
                    label: "Elevation Status",
                    ok: true,
                    detail: boot.readiness.system.elevated
                      ? "Running Elevated (Admin)"
                      : "Standard User (recommended)",
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    style={{
                      padding: 10,
                      borderRadius: 9,
                      background: "var(--bg-input)",
                      border: "1px solid var(--border-subtle)",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 8,
                    }}
                  >
                    {item.ok ? (
                      <CheckCircle2 size={16} style={{ color: "#10B981", flexShrink: 0, marginTop: 1 }} />
                    ) : (
                      <XCircle size={16} style={{ color: "#EF4444", flexShrink: 0, marginTop: 1 }} />
                    )}
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>{item.label}</div>
                      <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>{item.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="glass-card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                  <Mic size={15} style={{ color: "#22D3EE" }} />
                  Choose Microphone &amp; Speech Engine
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
                      Device #{dev.id}: {dev.name}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{boot.speechModels.runtimeNote}</div>
              {speechMsg && <div style={{ fontSize: 11.5, color: "#67E8F9" }}>{speechMsg}</div>}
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
                      background: "var(--bg-input)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>
                        {m.name} <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>({m.size})</span>
                        {m.recommended && (
                          <span className="badge badge-cyan" style={{ marginLeft: 6, fontSize: 9.5 }}>
                            Recommended
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>{m.note}</div>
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
          <div className="glass-card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}>
              <ShieldCheck size={18} style={{ color: "#22D3EE" }} />
              Transparent Data & Screen Disclosure
            </div>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 13 }}>
              Only when you press Talk or send a task, FreeUp captures your chosen screen/window and UI tree.
              FreeUp stores secrets strictly in the <strong style={{ color: "var(--text-primary)" }}>Windows Credential Manager</strong> and never ships telemetry.
            </p>
            <div style={{ padding: 12, borderRadius: 10, background: "var(--bg-input)", border: "1px solid var(--border-subtle)" }}>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: "#93C5FD", marginBottom: 6 }}>
                Active AI Recipients for Current Configuration ({settings.provider})
              </div>
              {boot.recipients.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "#6EE7B7" }}>
                  Local / Offline only — nothing leaves this PC.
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
                border: consentChecked ? "1px solid var(--border-cyan)" : "1px solid var(--border-subtle)",
                background: consentChecked ? "rgba(6, 182, 212, 0.1)" : "var(--bg-input)",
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
                I understand what is sent when I start a task or press Hold-to-Talk, and I consent to connect.
              </span>
            </label>
          </div>
        )}

        {step === 4 && (
          <div className="glass-card" style={{ padding: 20, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
            <Sparkles size={34} style={{ color: "#22D3EE" }} />
            <div className="font-display" style={{ fontSize: 19, fontWeight: 700 }}>
              You’re All Set to Launch FreeUp
            </div>
            <p style={{ margin: 0, maxWidth: 480, color: "var(--text-secondary)", fontSize: 13 }}>
              Press <span className="kbd-pill">{settings.talkShortcut}</span> anytime to talk,{" "}
              <span className="kbd-pill">{settings.hubShortcut}</span> to toggle the hub, or double-tap{" "}
              <span className="kbd-pill">Esc</span> to stop any action immediately.
            </p>
            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              <button
                className="btn"
                disabled={busyFinish}
                onClick={() => void finishWizard(true)}
              >
                <Play size={14} style={{ color: "#10B981" }} />
                Launch & Try Practice Task
              </button>
              <button
                className="btn btn-primary"
                disabled={busyFinish}
                onClick={() => void finishWizard(false)}
              >
                {busyFinish ? <Loader2 size={14} className="animate-spin-slow" /> : <CheckCircle2 size={14} />}
                Open FreeUp Command Hub
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Navigation */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 6, borderTop: "1px solid var(--border-subtle)" }}>
        <button className="btn" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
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
  );
};
