import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ShieldAlert, Check, X } from "lucide-react";
import type { ConfirmRequestEvent } from "../types";

export const ConfirmPill: React.FC = () => {
  const [req, setReq] = useState<ConfirmRequestEvent | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [totalMs, setTotalMs] = useState(8000);
  const respondedRef = useRef(false);

  const sendReply = useCallback(
    async (approved: boolean) => {
      if (!req || respondedRef.current) return;
      respondedRef.current = true;
      const confirmId = req.confirmId;
      setReq(null);
      try {
        await invoke("reply_confirm", { confirmId, approved });
      } catch (err) {
        console.error("reply_confirm failed", err);
      }
    },
    [req],
  );

  useEffect(() => {
    const unlistenReq = listen<ConfirmRequestEvent>("freeup://confirm-request", (ev) => {
      const p = ev.payload;
      respondedRef.current = false;
      const ms = Math.max(1000, (p.countdownS || 8) * 1000);
      setReq(p);
      setTotalMs(ms);
      setRemainingMs(ms);
    });

    const unlistenSync = listen("freeup://state-sync", (ev) => {
      const payload = ev.payload as { buddyState?: string };
      if (payload?.buddyState && payload.buddyState !== "waiting") {
        // Task stopped or moved on cleanly
        setReq(null);
      }
    });

    return () => {
      void unlistenReq.then((fn) => fn());
      void unlistenSync.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (!req) return;
    const deadline = performance.now() + totalMs;
    const timer = window.setInterval(() => {
      const left = Math.max(0, deadline - performance.now());
      setRemainingMs(left);
      if (left <= 0 && !respondedRef.current) {
        window.clearInterval(timer);
        void sendReply(false);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [req, totalMs, sendReply]);

  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void sendReply(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        void sendReply(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [req, sendReply]);

  if (!req) {
    return <div style={{ width: "100%", height: "100%", background: "transparent" }} />;
  }

  const pct = totalMs > 0 ? Math.max(0, Math.min(100, (remainingMs / totalMs) * 100)) : 0;
  const secLeft = Math.ceil(remainingMs / 1000);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        padding: 6,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        className="glass-shell"
        style={{
          width: "100%",
          height: "100%",
          borderRadius: 16,
          padding: "10px 14px",
          borderColor: "rgba(245, 158, 11, 0.55)",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: 10,
              background: "rgba(245, 158, 11, 0.16)",
              border: "1px solid rgba(245, 158, 11, 0.45)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              color: "#FCD34D",
            }}
          >
            <ShieldAlert size={16} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", color: "#FCD34D", textTransform: "uppercase" }}>
                FreeUp · Confirm Action
              </span>
              <span className="font-mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                Auto-deny in {secLeft}s
              </span>
            </div>
            <div
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: "var(--text-primary)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                marginTop: 2,
              }}
              title={req.summary}
            >
              {req.summary}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {/* Progress bar */}
          <div
            style={{
              flex: 1,
              height: 5,
              borderRadius: 999,
              background: "rgba(148, 163, 184, 0.16)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${pct}%`,
                height: "100%",
                background: "linear-gradient(90deg, #F59E0B, #22D3EE)",
                transition: "width 60ms linear",
              }}
            />
          </div>

          <button
            className="btn btn-danger"
            style={{ padding: "5px 10px", fontSize: 12 }}
            onClick={() => void sendReply(false)}
          >
            <X size={13} />
            Cancel
          </button>
          <button
            className="btn btn-emerald"
            style={{ padding: "5px 12px", fontSize: 12, fontWeight: 600 }}
            onClick={() => void sendReply(true)}
          >
            <Check size={13} />
            Allow Now
          </button>
        </div>
      </div>
    </div>
  );
};
