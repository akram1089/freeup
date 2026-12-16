import React, { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  BookmarkPlus,
  CheckCircle2,
  Clipboard,
  Clock,
  Play,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";
import type { BootstrapPayload, StepRecord, TaskRecord } from "../types";

interface Props {
  boot: BootstrapPayload;
  onUpdateBoot: (next: BootstrapPayload) => void;
}

const CLOCK_SERIES: Array<{ key: keyof StepRecord; label: string; color: string }> = [
  { key: "see", label: "See (Capture)", color: "#06B6D4" },
  { key: "send", label: "Send (Net)", color: "#3B82F6" },
  { key: "think", label: "Think (LLM)", color: "#8B5CF6" },
  { key: "act", label: "Act (Rust)", color: "#F59E0B" },
  { key: "app", label: "App Settle", color: "#EC4899" },
  { key: "check", label: "Check (Verify)", color: "#10B981" },
];

export const HistoryView: React.FC<Props> = ({ boot, onUpdateBoot }) => {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(
    boot.snapshot.history[0]?.id ?? null,
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [routineName, setRoutineName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const history = boot.snapshot.history;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.mode.toLowerCase().includes(q) ||
        t.steps.some((s) => s.line.toLowerCase().includes(q)),
    );
  }, [history, query]);

  const selected: TaskRecord | null =
    filtered.find((t) => t.id === selectedId) ?? filtered[0] ?? null;

  const stepTotalMs = (st: StepRecord) =>
    CLOCK_SERIES.reduce((acc, c) => acc + (Number(st[c.key]) || 0), 0);

  const handleSaveRoutine = async () => {
    if (!selected?.routineCandidate) return;
    const name = (routineName.trim() || selected.title).slice(0, 48);
    try {
      const routines = await invoke<BootstrapPayload["routines"]>("save_routine", {
        name,
        plan: selected.routineCandidate,
      });
      onUpdateBoot({ ...boot, routines });
      setRoutineName("");
      setMsg(`Saved routine "${name}".`);
    } catch (e) {
      setMsg(String(e));
    }
  };

  const handleCopyTrace = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(selected, null, 2));
      setCopiedId(selected.id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      /* ignore */
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "18px 22px", gap: 14 }}>
      {/* Top Toolbar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
            Run History & 6-Clock Telemetry
          </h2>
          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            Inspect step-by-step latency across Capture, Network, LLM Inference, Rust Execution, App Settle & Verification.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ position: "relative", width: 210 }}>
            <Search size={13} style={{ position: "absolute", left: 9, top: 9, color: "var(--text-muted)" }} />
            <input
              className="input-field"
              style={{ paddingLeft: 28 }}
              placeholder="Search runs or steps..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {history.length > 0 && (
            <button
              className="btn btn-danger"
              onClick={() =>
                void invoke<BootstrapPayload["snapshot"]>("clear_history").then((snap) =>
                  onUpdateBoot({ ...boot, snapshot: snap }),
                )
              }
            >
              <Trash2 size={13} />
              Clear All
            </button>
          )}
        </div>
      </div>

      {/* 6-Clock Legend */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontSize: 11, color: "var(--text-secondary)" }}>
        {CLOCK_SERIES.map((c) => (
          <span key={String(c.key)} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: c.color }} />
            {c.label}
          </span>
        ))}
      </div>

      {msg && <div style={{ fontSize: 12, color: "#67E8F9" }}>{msg}</div>}

      {/* Master-Detail Split */}
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "290px 1fr", gap: 14, minHeight: 0 }}>
        {/* Left Run List */}
        <div className="scroll-y" style={{ display: "flex", flexDirection: "column", gap: 7, paddingRight: 4 }}>
          {filtered.length === 0 ? (
            <div className="glass-card" style={{ padding: 18, textAlign: "center", color: "var(--text-secondary)" }}>
              No recorded runs yet. Ask FreeUp to perform a task from the Command Hub.
            </div>
          ) : (
            filtered.map((t) => {
              const isSelected = selected?.id === t.id;
              const dur =
                t.endedMs && t.endedMs > t.startedMs
                  ? `${((t.endedMs - t.startedMs) / 1000).toFixed(1)}s`
                  : "active";
              return (
                <button
                  key={t.id}
                  onClick={() => setSelectedId(t.id)}
                  className="glass-card"
                  style={{
                    textAlign: "left",
                    padding: "10px 12px",
                    cursor: "pointer",
                    borderColor: isSelected ? "var(--border-cyan)" : undefined,
                    background: isSelected ? "rgba(37, 99, 235, 0.16)" : undefined,
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 12.5, color: "var(--text-primary)", marginBottom: 4 }}>
                    {t.title}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, color: "var(--text-secondary)" }}>
                    <span>
                      {t.mode} · {t.steps.length} step{t.steps.length === 1 ? "" : "s"}
                    </span>
                    <span className="font-mono">{dur}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="glass-card scroll-y" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
          {!selected ? (
            <div style={{ color: "var(--text-secondary)", margin: "auto" }}>
              Select a run on the left to inspect its steps and 6-Clock latency telemetry.
            </div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 15.5 }}>{selected.title}</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 3 }}>
                    {new Date(selected.startedMs).toLocaleString()} · Mode: <strong>{selected.mode}</strong> · State:{" "}
                    <strong>{selected.state}</strong>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="btn" style={{ padding: "5px 9px", fontSize: 11.5 }} onClick={() => void handleCopyTrace()}>
                    <Clipboard size={12} />
                    {copiedId === selected.id ? "Copied JSON" : "Copy Trace"}
                  </button>
                  <button
                    className="btn btn-primary"
                    style={{ padding: "5px 10px", fontSize: 11.5 }}
                    onClick={() =>
                      void invoke("ask_task", {
                        text: selected.title,
                        replay: true,
                        routineOnly: false,
                      })
                    }
                  >
                    <RotateCcw size={12} />
                    Replay
                  </button>
                </div>
              </div>

              {selected.routineCandidate && (
                <div
                  style={{
                    padding: "9px 11px",
                    borderRadius: 10,
                    background: "rgba(16, 185, 129, 0.1)",
                    border: "1px solid rgba(16, 185, 129, 0.35)",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <input
                    className="input-field"
                    style={{ flex: 1 }}
                    placeholder={`Routine name (default: ${selected.title.slice(0, 28)})`}
                    value={routineName}
                    onChange={(e) => setRoutineName(e.target.value)}
                  />
                  <button className="btn btn-emerald" onClick={() => void handleSaveRoutine()}>
                    <BookmarkPlus size={13} />
                    Save Routine
                  </button>
                </div>
              )}

              {selected.notes.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {selected.notes.map((n, i) => (
                    <span key={i} className="badge badge-cobalt">
                      {n}
                    </span>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                {selected.steps.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                    Direct response without UI action steps.
                  </div>
                ) : (
                  selected.steps.map((st, idx) => {
                    const tot = stepTotalMs(st);
                    return (
                      <div
                        key={st.id}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          background: "var(--bg-input)",
                          border: "1px solid var(--border-subtle)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                            {st.ok ? (
                              <CheckCircle2 size={14} style={{ color: "#10B981", flexShrink: 0 }} />
                            ) : (
                              <XCircle size={14} style={{ color: "#EF4444", flexShrink: 0 }} />
                            )}
                            <span style={{ fontWeight: 600, fontSize: 12 }}>
                              {idx + 1}. {st.text}
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            {st.via && <span className="kbd-pill">{st.via}</span>}
                            {tot > 0 && (
                              <span className="font-mono" style={{ fontSize: 11, color: "#67E8F9" }}>
                                <Clock size={10} style={{ verticalAlign: "-1px", marginRight: 3 }} />
                                {Math.round(tot)} ms
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="font-mono selectable" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {st.line}
                        </div>

                        {tot > 0 && (
                          <>
                            <div
                              style={{
                                display: "flex",
                                height: 7,
                                borderRadius: 999,
                                overflow: "hidden",
                                background: "rgba(148, 163, 184, 0.14)",
                              }}
                            >
                              {CLOCK_SERIES.map((c) => {
                                const val = Number(st[c.key]) || 0;
                                if (val <= 0) return null;
                                return (
                                  <div
                                    key={String(c.key)}
                                    style={{
                                      width: `${Math.max(2, (val / tot) * 100)}%`,
                                      background: c.color,
                                    }}
                                    title={`${c.label}: ${Math.round(val)} ms`}
                                  />
                                );
                              })}
                            </div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 10.5, color: "var(--text-secondary)" }}>
                              {CLOCK_SERIES.map((c) => {
                                const val = Number(st[c.key]);
                                if (!Number.isFinite(val) || val <= 0) return null;
                                return (
                                  <span key={String(c.key)} className="font-mono">
                                    <span style={{ color: c.color }}>{c.label.split(" ")[0]}:</span> {Math.round(val)}ms
                                  </span>
                                );
                              })}
                              {typeof st.waitedMs === "number" && st.waitedMs > 0 && (
                                <span className="font-mono">
                                  <span style={{ color: "#FCD34D" }}>Confirm Wait:</span> {Math.round(st.waitedMs)}ms
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {boot.routines.length > 0 && (
                <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Saved Routines</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {boot.routines.map((rt) => (
                      <div key={rt.name} style={{ display: "inline-flex", gap: 3 }}>
                        <button
                          className="btn"
                          style={{ padding: "4px 9px", fontSize: 11.5 }}
                          onClick={() =>
                            void invoke("ask_task", { text: rt.name, replay: true, routineOnly: true })
                          }
                        >
                          <Play size={11} style={{ color: "#10B981" }} />
                          {rt.name}
                        </button>
                        <button
                          className="btn btn-danger"
                          style={{ padding: "4px 6px", fontSize: 11 }}
                          onClick={() =>
                            void invoke<BootstrapPayload["routines"]>("delete_routine", {
                              name: rt.name,
                            }).then((routines) => onUpdateBoot({ ...boot, routines }))
                          }
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
