import React, { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type {
  BuddyState,
  OverlayDrawEvent,
  OverlayStateEvent,
  OverlayTargetEvent,
} from "../types";

interface DrawItem {
  id: string;
  verb: string;
  args: Record<string, unknown>;
  color: string;
  createdAt: number;
  expiresAt: number;
}

interface FloatingAnswer {
  id: string;
  text: string;
  title?: string;
  x?: number;
  y?: number;
  expiresAt: number;
}

interface Ripple {
  x: number;
  y: number;
  t0: number;
  color: string;
}

const COLOR_MAP: Record<string, string> = {
  cobalt: "#3B82F6",
  blue: "#3B82F6",
  cyan: "#22D3EE",
  accent: "#22D3EE",
  amber: "#F59E0B",
  orange: "#F59E0B",
  yellow: "#FACC15",
  green: "#10B981",
  emerald: "#10B981",
  red: "#EF4444",
  crimson: "#EF4444",
  purple: "#A78BFA",
  white: "#F8FAFC",
};

function resolveColor(c?: unknown, fallback = "#22D3EE"): string {
  if (typeof c !== "string" || !c.trim()) return fallback;
  const key = c.trim().toLowerCase();
  return COLOR_MAP[key] ?? c;
}

function num(v: unknown, def = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : def;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export const OrbitalOverlay: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef<{
    buddyState: BuddyState;
    label: string;
    visible: boolean;
    followCursor: boolean;
    micLevel: number;
    targetX: number;
    targetY: number;
    curX: number;
    curY: number;
    lockedToTarget: boolean;
    lockedUntil: number;
    doneResetAt: number;
    trail: Array<{ x: number; y: number; t: number }>;
    ripples: Ripple[];
    drawings: DrawItem[];
  }>({
    buddyState: "idle",
    label: "Ready",
    visible: true,
    followCursor: true,
    micLevel: 0,
    targetX: window.innerWidth * 0.5,
    targetY: window.innerHeight * 0.5,
    curX: window.innerWidth * 0.5,
    curY: window.innerHeight * 0.5,
    lockedToTarget: false,
    lockedUntil: 0,
    doneResetAt: 0,
    trail: [],
    ripples: [],
    drawings: [],
  });

  const [bubble, setBubble] = useState<{ text: string; expiresAt: number } | null>(null);
  const [answerCards, setAnswerCards] = useState<FloatingAnswer[]>([]);

  useEffect(() => {
    const getDpr = () => window.devicePixelRatio || 1;
    const toCssX = (px: number) => px / getDpr() - window.screenX;
    const toCssY = (py: number) => py / getDpr() - window.screenY;

    const u1 = listen<OverlayStateEvent>("freeup://overlay-state", (ev) => {
      const s = stateRef.current;
      const p = ev.payload;
      if (typeof p.visible === "boolean") s.visible = p.visible;
      if (typeof p.followCursor === "boolean") s.followCursor = p.followCursor;
      if (p.state) {
        s.buddyState = p.state;
        if (p.state === "done") {
          s.doneResetAt = performance.now() + 2600;
        } else {
          s.doneResetAt = 0;
        }
      }
      if (p.label) s.label = p.label;
      if (p.error) s.label = p.error;
    });

    const u2 = listen<{ x: number; y: number }>("freeup://cursor-move", (ev) => {
      const s = stateRef.current;
      if (!s.followCursor) return;
      if (s.lockedToTarget && performance.now() < s.lockedUntil) return;
      s.lockedToTarget = false;
      s.targetX = toCssX(ev.payload.x);
      s.targetY = toCssY(ev.payload.y);
    });

    const u3 = listen<number>("freeup://mic-level", (ev) => {
      stateRef.current.micLevel = Math.max(0, Math.min(1, ev.payload || 0));
    });

    const u4 = listen<OverlayTargetEvent>("freeup://overlay-target", (ev) => {
      const s = stateRef.current;
      const p = ev.payload;
      if (p.withdrawn) {
        s.lockedToTarget = false;
        return;
      }
      if (typeof p.x === "number" && typeof p.y === "number") {
        const cx = toCssX(p.x);
        const cy = toCssY(p.y);
        s.targetX = cx;
        s.targetY = cy;
        s.lockedToTarget = true;
        s.lockedUntil = performance.now() + 2400;
        s.ripples.push({
          x: cx,
          y: cy,
          t0: performance.now(),
          color: p.state === "error" ? "#EF4444" : "#22D3EE",
        });
      }
      if (p.state) s.buddyState = p.state;
    });

    const u5 = listen<{ text: string }>("freeup://overlay-bubble", (ev) => {
      const txt = (ev.payload?.text || "").trim();
      if (!txt) return;
      setBubble({ text: txt, expiresAt: Date.now() + 8500 });
    });

    const u6 = listen<OverlayDrawEvent>("freeup://overlay-draw", (ev) => {
      const p = ev.payload;
      const verb = (p.verb || "").toLowerCase();
      const args = (p.args ?? {}) as Record<string, unknown>;
      const now = performance.now();
      const s = stateRef.current;

      if (verb === "clear") {
        s.drawings = [];
        setAnswerCards([]);
        return;
      }
      if (verb === "erase") {
        const targetId = typeof args.id === "string" ? args.id : null;
        if (targetId) {
          s.drawings = s.drawings.filter((d) => d.id !== targetId);
        } else {
          s.drawings.pop();
        }
        return;
      }
      if (verb === "answer") {
        const txt = String(args.text ?? args.body ?? "").trim();
        if (!txt) return;
        const ttl = num(p.ttlMs ?? args.ttl_ms, 18000);
        setAnswerCards((prev) => [
          ...prev.slice(-2),
          {
            id: `ans-${Date.now()}`,
            text: txt,
            title: typeof args.title === "string" ? args.title : "FreeUp Answer",
            x: typeof args.x === "number" ? toCssX(args.x) : undefined,
            y: typeof args.y === "number" ? toCssY(args.y) : undefined,
            expiresAt: Date.now() + Math.max(4000, ttl),
          },
        ]);
        return;
      }

      const dpr = getDpr();
      const sx = window.screenX;
      const sy = window.screenY;
      // Normalize coordinates inside args once into CSS viewport coords
      const normArgs: Record<string, unknown> = { ...args };
      for (const k of ["x", "x1", "x2"]) {
        if (typeof normArgs[k] === "number") {
          normArgs[k] = (normArgs[k] as number) / dpr - sx;
        }
      }
      for (const k of ["y", "y1", "y2"]) {
        if (typeof normArgs[k] === "number") {
          normArgs[k] = (normArgs[k] as number) / dpr - sy;
        }
      }
      for (const k of ["w", "h", "r", "rx", "ry"]) {
        if (typeof normArgs[k] === "number") {
          normArgs[k] = (normArgs[k] as number) / dpr;
        }
      }
      if (Array.isArray(normArgs.points)) {
        normArgs.points = normArgs.points.map((pt) =>
          Array.isArray(pt) && pt.length >= 2
            ? [Number(pt[0]) / dpr - sx, Number(pt[1]) / dpr - sy]
            : pt,
        );
      }

      const ttlMs = Math.max(2000, num(p.ttlMs ?? args.ttl_ms, 14000));
      const id = typeof args.id === "string" ? args.id : `draw-${Math.random().toString(36).slice(2, 8)}`;
      const color = resolveColor(p.color ?? args.color, verb === "step" ? "#3B82F6" : "#22D3EE");
      s.drawings = [
        ...s.drawings.filter((d) => d.id !== id).slice(-28),
        {
          id,
          verb,
          args: normArgs,
          color,
          createdAt: now,
          expiresAt: now + ttlMs,
        },
      ];
    });

    // Periodic cleanup of timed bubbles & answer cards
    const expTimer = window.setInterval(() => {
      const now = Date.now();
      setBubble((b) => (b && b.expiresAt > now ? b : null));
      setAnswerCards((cards) => cards.filter((c) => c.expiresAt > now));
    }, 350);

    return () => {
      window.clearInterval(expTimer);
      void u1.then((f) => f());
      void u2.then((f) => f());
      void u3.then((f) => f());
      void u4.then((f) => f());
      void u5.then((f) => f());
      void u6.then((f) => f());
    };
  }, []);

  // 60 FPS Canvas render loop
  useEffect(() => {
    let raf = 0;
    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        if (canvas.width !== Math.floor(vw * dpr) || canvas.height !== Math.floor(vh * dpr)) {
          canvas.width = Math.floor(vw * dpr);
          canvas.height = Math.floor(vh * dpr);
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, vw, vh);

          const s = stateRef.current;
          if (s.doneResetAt > 0 && now >= s.doneResetAt && s.buddyState === "done") {
            s.buddyState = "idle";
            s.label = "Ready";
            s.doneResetAt = 0;
          }

          // Smooth spring cursor tracking
          const speed = s.lockedToTarget ? 0.24 : 0.19;
          s.curX += (s.targetX - s.curX) * speed;
          s.curY += (s.targetY - s.curY) * speed;

          const moved = Math.hypot(s.targetX - s.curX, s.targetY - s.curY);
          if (moved > 3 || s.lockedToTarget) {
            s.trail.push({ x: s.curX, y: s.curY, t: now });
          }
          s.trail = s.trail.filter((pt) => now - pt.t < 420);
          s.ripples = s.ripples.filter((rp) => now - rp.t0 < 950);
          s.drawings = s.drawings.filter((d) => d.expiresAt > now);

          // 1. Render Guide visual annotations
          for (const d of s.drawings) {
            const age = now - d.createdAt;
            const left = d.expiresAt - now;
            const enterAlpha = Math.min(1, age / 180);
            const exitAlpha = Math.min(1, left / 700);
            const alpha = Math.max(0, Math.min(enterAlpha, exitAlpha));
            ctx.save();
            ctx.globalAlpha = alpha;
            renderDrawing(ctx, d, now);
            ctx.restore();
          }

          // 2. Render Target sonar ripples
          for (const rp of s.ripples) {
            const p = (now - rp.t0) / 950;
            const radius = 8 + p * 48;
            ctx.save();
            ctx.globalAlpha = (1 - p) * 0.85;
            ctx.strokeStyle = rp.color;
            ctx.lineWidth = 2.4 * (1 - p * 0.5);
            ctx.beginPath();
            ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // 3. Render Orbital Cursor + comet trail if visible
          if (s.visible) {
            const offset = s.lockedToTarget ? 0 : 24;
            const ox = Math.min(vw - 26, Math.max(26, s.curX + offset));
            const oy = Math.min(vh - 26, Math.max(26, s.curY + offset));

            // Comet tail when moving between targets
            if (s.trail.length > 2) {
              for (let i = 1; i < s.trail.length; i++) {
                const prev = s.trail[i - 1];
                const cur = s.trail[i];
                const frac = i / s.trail.length;
                ctx.save();
                ctx.globalAlpha = frac * 0.35;
                ctx.strokeStyle = "#22D3EE";
                ctx.lineWidth = frac * 4.5;
                ctx.lineCap = "round";
                ctx.beginPath();
                ctx.moveTo(prev.x + offset, prev.y + offset);
                ctx.lineTo(cur.x + offset, cur.y + offset);
                ctx.stroke();
                ctx.restore();
              }
            }

            renderOrbitalCursor(ctx, ox, oy, s.buddyState, s.micLevel, s.label, s.lockedToTarget, now);
          }
        }
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        background: "transparent",
        overflow: "hidden",
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: "100%", height: "100%", display: "block", pointerEvents: "none" }}
      />

      {/* Spoken / Status Speech Bubble */}
      {bubble && (
        <div
          className="glass-shell"
          style={{
            position: "fixed",
            left: "50%",
            bottom: 86,
            transform: "translateX(-50%)",
            maxWidth: 460,
            padding: "10px 16px",
            borderRadius: 14,
            borderColor: "rgba(34, 211, 238, 0.48)",
            boxShadow: "0 16px 40px rgba(2, 6, 23, 0.7), 0 0 24px rgba(6, 182, 212, 0.25)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "#22D3EE",
                boxShadow: "0 0 8px #22D3EE",
              }}
            />
            <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: "0.06em", color: "#67E8F9", textTransform: "uppercase" }}>
              FreeUp
            </span>
          </div>
          <div style={{ fontSize: 13, color: "#F1F5F9", lineHeight: 1.45 }}>{bubble.text}</div>
        </div>
      )}

      {/* Guide Mode Anchored Answer Cards */}
      {answerCards.map((card, idx) => (
        <div
          key={card.id}
          className="glass-shell"
          style={{
            position: "fixed",
            right: card.x !== undefined ? undefined : 24,
            top: card.y !== undefined ? Math.max(20, Math.min(window.innerHeight - 240, card.y)) : 28 + idx * 140,
            left: card.x !== undefined ? Math.max(20, Math.min(window.innerWidth - 360, card.x)) : undefined,
            width: 340,
            padding: "12px 15px",
            borderRadius: 14,
            borderColor: "rgba(59, 130, 246, 0.55)",
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, color: "#93C5FD", letterSpacing: "0.04em", marginBottom: 4 }}>
            {card.title || "FreeUp Guide"}
          </div>
          <div style={{ fontSize: 12.5, color: "#E2E8F0", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
            {card.text}
          </div>
        </div>
      ))}
    </div>
  );
};

function renderOrbitalCursor(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  state: BuddyState,
  micLevel: number,
  label: string,
  locked: boolean,
  now: number,
) {
  const palette: Record<BuddyState, [string, string]> = {
    idle: ["#2563EB", "#22D3EE"],
    listening: ["#06B6D4", "#67E8F9"],
    thinking: ["#3B82F6", "#A78BFA"],
    working: ["#2563EB", "#38BDF8"],
    waiting: ["#F59E0B", "#FCD34D"],
    paused: ["#64748B", "#94A3B8"],
    error: ["#EF4444", "#FCA5A5"],
    done: ["#10B981", "#6EE7B7"],
  };
  const [c1, c2] = palette[state] ?? palette.idle;
  const r = state === "idle" ? 13 : 16;

  ctx.save();

  // Audio-reactive outer soundwave rings during push-to-talk / Live
  if (state === "listening") {
    const pulse = r + 6 + micLevel * 22 + Math.sin(now * 0.012) * 2.5;
    ctx.strokeStyle = c2;
    ctx.globalAlpha = 0.25 + micLevel * 0.45;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.14 + micLevel * 0.28;
    ctx.beginPath();
    ctx.arc(cx, cy, pulse + 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Dark glass core orb
  ctx.shadowColor = c2;
  ctx.shadowBlur = state === "idle" ? 8 : 16;
  ctx.fillStyle = "rgba(11, 18, 34, 0.9)";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.strokeStyle = grad;
  ctx.lineWidth = locked ? 2.6 : 2.1;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Rotating split telemetry arcs when thinking or working
  if (state === "thinking" || state === "working") {
    const a = (now * 0.0045) % (Math.PI * 2);
    ctx.strokeStyle = c2;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, a, a + Math.PI * 0.65);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, a + Math.PI, a + Math.PI * 1.65);
    ctx.stroke();
  }

  // Crosshair ticks when locked onto action target
  if (locked) {
    ctx.strokeStyle = c2;
    ctx.lineWidth = 1.6;
    const t0 = 6;
    const t1 = 11;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * (r + t0), cy + dy * (r + t0));
      ctx.lineTo(cx + dx * (r + t1), cy + dy * (r + t1));
      ctx.stroke();
    }
  }

  // Center orbital prism glyph
  ctx.fillStyle = c2;
  if (state === "done") {
    ctx.strokeStyle = c2;
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy);
    ctx.lineTo(cx - 1, cy + 4.5);
    ctx.lineTo(cx + 6, cy - 4);
    ctx.stroke();
  } else if (state === "paused") {
    ctx.fillRect(cx - 4.5, cy - 5, 3, 10);
    ctx.fillRect(cx + 1.5, cy - 5, 3, 10);
  } else {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.56);
    ctx.lineTo(cx + r * 0.44, cy + r * 0.36);
    ctx.lineTo(cx, cy + r * 0.14);
    ctx.lineTo(cx - r * 0.44, cy + r * 0.36);
    ctx.closePath();
    ctx.fill();
  }

  // Status pill next to Orbital Cursor when active
  if (state !== "idle" || locked) {
    const text = label || state;
    ctx.font = "600 11px Inter, Segoe UI, sans-serif";
    const metrics = ctx.measureText(text);
    const pw = Math.min(210, metrics.width + 18);
    const ph = 22;
    const px = cx + r + 10;
    const py = cy - ph / 2;
    ctx.fillStyle = "rgba(9, 14, 26, 0.88)";
    ctx.strokeStyle = c2;
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, px, py, pw, ph, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#F1F5F9";
    ctx.textBaseline = "middle";
    ctx.fillText(text, px + 9, cy + 0.5, pw - 16);
  }

  ctx.restore();
}

function renderDrawing(ctx: CanvasRenderingContext2D, d: DrawItem, now: number) {
  const a = d.args;
  const age = now - d.createdAt;
  const verb = d.verb;
  const x = num(a.x);
  const y = num(a.y);
  const w = num(a.w, 120);
  const h = num(a.h, 48);
  const r = num(a.r, 28);
  const pulse = 0.75 + Math.sin(now * 0.006) * 0.25;

  ctx.strokeStyle = d.color;
  ctx.fillStyle = d.color;
  ctx.shadowColor = d.color;
  ctx.shadowBlur = 12;

  if (verb === "box" || verb === "rect" || verb === "highlight") {
    ctx.lineWidth = verb === "highlight" ? 2.8 : 2.2;
    if (verb === "highlight") {
      ctx.save();
      ctx.globalAlpha *= 0.14 * pulse;
      drawRoundedRect(ctx, x, y, w, h, 8);
      ctx.fill();
      ctx.restore();
    }
    drawRoundedRect(ctx, x, y, w, h, 8);
    ctx.stroke();
    if (typeof a.label === "string" && a.label.trim()) {
      drawTag(ctx, x, y - 24, a.label, d.color);
    }
  } else if (verb === "circle") {
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    if (typeof a.label === "string" && a.label.trim()) {
      drawTag(ctx, x - r, y - r - 24, a.label, d.color);
    }
  } else if (verb === "ellipse") {
    const rx = num(a.rx, w / 2 || 48);
    const ry = num(a.ry, h / 2 || 24);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(6, rx), Math.max(6, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
    if (typeof a.label === "string" && a.label.trim()) {
      drawTag(ctx, x - rx, y - ry - 24, a.label, d.color);
    }
  } else if (verb === "line" || verb === "arrow") {
    const x1 = num(a.x1, x);
    const y1 = num(a.y1, y);
    const x2 = num(a.x2, x + 80);
    const y2 = num(a.y2, y);
    const curve = num(a.curve, 0);
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";

    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 - curve;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (Math.abs(curve) > 0.5) {
      ctx.quadraticCurveTo(mx, my, x2, y2);
    } else {
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();

    if (verb === "arrow") {
      const ang = Math.abs(curve) > 0.5 ? Math.atan2(y2 - my, x2 - mx) : Math.atan2(y2 - y1, x2 - x1);
      const headLen = 12;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(ang - Math.PI / 7), y2 - headLen * Math.sin(ang - Math.PI / 7));
      ctx.lineTo(x2 - headLen * Math.cos(ang + Math.PI / 7), y2 - headLen * Math.sin(ang + Math.PI / 7));
      ctx.closePath();
      ctx.fill();
    }
    if (typeof a.label === "string" && a.label.trim()) {
      drawTag(ctx, mx - 40, my - 26, a.label, d.color);
    }
  } else if (verb === "stroke" || verb === "pen" || verb === "marker") {
    const pts = Array.isArray(a.points) ? (a.points as number[][]) : [];
    if (pts.length >= 2) {
      const prog = verb === "pen" ? Math.min(1, age / 450) : 1;
      const maxIdx = Math.max(2, Math.floor(pts.length * prog));
      ctx.lineWidth = verb === "marker" ? 12 : 3.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (verb === "marker") {
        ctx.globalAlpha *= 0.35;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < maxIdx; i++) {
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();
    }
  } else if (verb === "step") {
    const n = String(a.n ?? a.step ?? "1");
    ctx.lineWidth = 2;
    ctx.fillStyle = "#2563EB";
    ctx.beginPath();
    ctx.arc(x, y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#22D3EE";
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 13px Inter, Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(n, x, y + 0.5);
    ctx.textAlign = "left";
    const lbl = typeof a.label === "string" ? a.label : typeof a.text === "string" ? a.text : "";
    if (lbl.trim()) {
      drawTag(ctx, x + 20, y - 11, lbl, "#22D3EE");
    }
  } else if (verb === "label" || verb === "pill" || verb === "text") {
    const txt = String(a.text ?? a.label ?? "");
    if (txt.trim()) {
      drawTag(ctx, x, y, txt, d.color);
    }
  } else if (verb === "card") {
    const title = String(a.title ?? "FreeUp Guide");
    const body = String(a.body ?? a.text ?? "");
    const cardW = Math.max(220, num(a.w, 290));
    ctx.font = "400 12.5px Inter, Segoe UI, sans-serif";
    const lines = body ? wrapText(ctx, body, cardW - 24) : [];
    const cardH = Math.max(64, 42 + lines.length * 18);
    ctx.fillStyle = "rgba(9, 14, 26, 0.92)";
    ctx.strokeStyle = d.color;
    ctx.lineWidth = 1.4;
    drawRoundedRect(ctx, x, y, cardW, cardH, 12);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#67E8F9";
    ctx.font = "700 12px Inter, Segoe UI, sans-serif";
    ctx.fillText(title, x + 12, y + 20);
    ctx.fillStyle = "#E2E8F0";
    ctx.font = "400 12.5px Inter, Segoe UI, sans-serif";
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, x + 12, y + 40 + idx * 18);
    });
  }
}

function drawTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  borderColor: string,
) {
  ctx.save();
  ctx.shadowBlur = 8;
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.font = "600 11.5px Inter, Segoe UI, sans-serif";
  const m = ctx.measureText(text);
  const w = Math.min(340, m.width + 18);
  const h = 23;
  ctx.fillStyle = "rgba(9, 14, 26, 0.9)";
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.2;
  drawRoundedRect(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#F8FAFC";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + 9, y + h / 2 + 0.5, w - 16);
  ctx.restore();
}
