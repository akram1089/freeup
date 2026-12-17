import React, { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  BookmarkPlus,
  Check,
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
  { key: "see", label: "See", color: "#38BDF8" },
  { key: "send", label: "Send", color: "#60A5FA" },
  { key: "think", label: "Think", color: "#A78BFA" },
  { key: "act", label: "Act", color: "#F59E0B" },
  { key: "app", label: "App Settle", color: "#F472B6" },
  { key: "check", label: "Verify", color: "#10B981" },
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
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "20px 24px", gap: 14 }}>
      {/* Clean Header Bar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h2 className="font-display" style={{ margin: 0, fontSize: 17.5, fontWeight: 600 }}>
            Run History &amp; 6-Clock Telemetry
          </h2>
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
            Per-step latency across Capture, Network, Inference, Execution, App Settle, and Verification.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ position: "relative", width: 210 }}>
            <Search size={13} style={{ position: "absolute", left: 9, top: 9, color: "var(--text-muted)" }} />
            <input
              className="input-field"
              style={{ paddingLeft: 28 }}
              placeholder="Search runs..."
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
              <Trash2 size={12.5} />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Subtle 6-Clock Legend */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 11, color: "var(--text-muted)" }}>
        {CLOCK_SERIES.map((c) => (
          <span key={String(c.key)} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: c.color }} />
            {c.label}
          </span>
        ))}
      </div>

      {msg && <div style={{ fontSize: 12, color: "var(--accent-sky)" }}>{msg}</div>}

      {/* Master-Detail Split */}
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "280px 1fr", gap: 14, minHeight: 0 }}>
        {/* Left Run List */}
        <div
          className="surface-card scroll-y"
          style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)", fontSize: 12, margin: "auto" }}>
              No recorded runs yet. Start a task from Command Hub.
            </div>
          ) : (
            filtered.map((t, idx) => {
              const isSelected = selected?.id === t.id;
              const dur =
                t.endedMs && t.endedMs > t.startedMs
                  ? `${((t.endedMs - t.startedMs) / 1000).toFixed(1)}s`
                  : "active";
              return (
                <button
                  key={t.id}
                  onClick={() => setSelectedId(t.id)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "10px 12px",
                    cursor: "pointer",
                    border: "none",
                    borderTop: idx > 0 ? "1px solid var(--border-hairline)" : "none",
                    background: isSelected ? "var(--bg-active)" : "transparent",
                    fontFamily: "inherit",
                    transition: "background-color 110ms ease",
                  }}
                >
                  <div
                    style={{
                      fontWeight: isSelected ? 600 : 500,
                      fontSize: 12.5,
                      color: "var(--text-primary)",
                      marginBottom: 3,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {t.title}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, color: "var(--text-muted)" }}>
                    <span>
                      {t.mode} · {t.steps.length} step{t.steps.length === 1 ? "" : "s"}
                    </span>
                    <span className="font-mono tabular-nums">{dur}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="surface-card scroll-y" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
          {!selected ? (
            <div style={{ color: "var(--text-muted)", margin: "auto", fontSize: 12.5 }}>
              Select a run on the left to inspect its steps and 6-Clock timings.
            </div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 600 }}>{selected.title}</h3>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 3 }}>
                    {new Date(selected.startedMs).toLocaleString()} · {selected.mode} · {selected.state}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button className="btn" style={{ padding: "5px 9px", fontSize: 11.5 }} onClick={() => void handleCopyTrace()}>
                    {copiedId === selected.id ? <Check size={12} /> : <Clipboard size={12} />}
                    {copiedId === selected.id ? "Copied" : "Copy Trace"}
                  </button>
                  <button
                    className="btn btn-primary"
                    style={{ padding: "5px 11px", fontSize: 11.5 }}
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
                    background: "rgba(16, 185, 129, 0.08)",
                    border: "1px solid rgba(16, 185, 129, 0.28)",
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
                    <span key={i} className="badge badge-neutral">
                      {n}
                    </span>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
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
                          padding: "10px 12px",
                          borderRadius: 10,
                          background: "var(--bg-recessed)",
                          border: "1px solid var(--border-hairline)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                            {st.ok ? (
                              <CheckCircle2 size={13.5} style={{ color: "var(--emerald)", flexShrink: 0 }} />
                            ) : (
                              <XCircle size={13.5} style={{ color: "var(--crimson)", flexShrink: 0 }} />
                            )}
                            <span style={{ fontWeight: 500, fontSize: 12.5 }}>
                              {idx + 1}. {st.text}
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                            {st.via && <span className="kbd-pill">{st.via}</span>}
                            {tot > 0 && (
                              <span className="font-mono tabular-nums" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                                <Clock size={10} style={{ verticalAlign: "-1px", marginRight: 3 }} />
                                {Math.round(tot)}ms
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
                                height: 5,
                                borderRadius: 999,
                                overflow: "hidden",
                                background: "var(--bg-input)",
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
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 10.5, color: "var(--text-muted)" }}>
                              {CLOCK_SERIES.map((c) => {
                                const val = Number(st[c.key]);
                                if (!Number.isFinite(val) || val <= 0) return null;
                                return (
                                  <span key={String(c.key)} className="font-mono tabular-nums">
                                    <span style={{ color: c.color }}>{c.label}:</span> {Math.round(val)}ms
                                  </span>
                                );
                              })}
                              {typeof st.waitedMs === "number" && st.waitedMs > 0 && (
                                <span className="font-mono tabular-nums">
                                  <span style={{ color: "var(--amber)" }}>Confirm:</span> {Math.round(st.waitedMs)}ms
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
                <div style={{ borderTop: "1px solid var(--border-hairline)", paddingTop: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Saved Routines</div>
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
                          <Play size={10.5} style={{ color: "var(--emerald)" }} />
                          {rt.name}
                        </button>
                        <button
                          className="btn btn-danger"
                          style={{ padding: "4px 7px", fontSize: 11 }}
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
