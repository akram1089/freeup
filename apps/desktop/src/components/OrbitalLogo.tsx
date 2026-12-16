import React from "react";
import type { BuddyState } from "../types";

interface Props {
  state?: BuddyState;
  size?: number;
  micLevel?: number;
}

const STATE_PALETTE: Record<BuddyState, { primary: string; secondary: string; glow: string }> = {
  idle: { primary: "#2563EB", secondary: "#22D3EE", glow: "rgba(34,211,238,0.35)" },
  listening: { primary: "#06B6D4", secondary: "#67E8F9", glow: "rgba(34,211,238,0.65)" },
  thinking: { primary: "#3B82F6", secondary: "#A78BFA", glow: "rgba(99,102,241,0.55)" },
  working: { primary: "#2563EB", secondary: "#38BDF8", glow: "rgba(59,130,246,0.6)" },
  waiting: { primary: "#F59E0B", secondary: "#FCD34D", glow: "rgba(245,158,11,0.55)" },
  paused: { primary: "#64748B", secondary: "#94A3B8", glow: "rgba(100,116,139,0.35)" },
  error: { primary: "#EF4444", secondary: "#FCA5A5", glow: "rgba(239,68,68,0.6)" },
  done: { primary: "#10B981", secondary: "#6EE7B7", glow: "rgba(16,185,129,0.55)" },
};

export const OrbitalLogo: React.FC<Props> = ({ state = "idle", size = 32, micLevel = 0 }) => {
  const pal = STATE_PALETTE[state] ?? STATE_PALETTE.idle;
  const gradId = React.useId();
  const ringScale = state === "listening" ? 1 + Math.min(0.16, micLevel * 0.16) : 1;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      style={{
        filter: `drop-shadow(0 0 8px ${pal.glow})`,
        transform: `scale(${ringScale})`,
        transition: "transform 80ms ease-out",
        flexShrink: 0,
      }}
      aria-label={`FreeUp status: ${state}`}
    >
      <defs>
        <linearGradient id={gradId} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.primary} />
          <stop offset="100%" stopColor={pal.secondary} />
        </linearGradient>
      </defs>

      {/* Dark obsidian orbital backing */}
      <circle cx="32" cy="32" r="28" fill="#0B1222" stroke={`url(#${gradId})`} strokeWidth="2.5" />

      {/* Rotating / dashed outer orbital arc */}
      <circle
        cx="32"
        cy="32"
        r="22"
        stroke={pal.secondary}
        strokeOpacity="0.65"
        strokeWidth="2"
        strokeDasharray={state === "thinking" || state === "working" ? "18 10 8 10" : "26 14"}
        strokeLinecap="round"
        className={state === "thinking" || state === "working" || state === "listening" ? "animate-spin-slow" : undefined}
        style={{ transformOrigin: "32px 32px" }}
      />

      {/* Precision Orbital Prism Pointer / Glyph */}
      {state === "paused" ? (
        <g fill={pal.secondary}>
          <rect x="24" y="21" width="5.5" height="22" rx="2.5" />
          <rect x="34.5" y="21" width="5.5" height="22" rx="2.5" />
        </g>
      ) : state === "error" ? (
        <g stroke={pal.secondary} strokeWidth="3.5" strokeLinecap="round">
          <line x1="23" y1="23" x2="41" y2="41" />
          <line x1="41" y1="23" x2="23" y2="41" />
        </g>
      ) : state === "done" ? (
        <path
          d="M21 32.5L28.5 40L44 23.5"
          stroke={pal.secondary}
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <g>
          {/* Upward cobalt-cyan delta vector prism */}
          <path
            d="M32 16L43 42L32 36.2L21 42L32 16Z"
            fill={`url(#${gradId})`}
            stroke="#E0F2FE"
            strokeOpacity="0.55"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="46.5" r="2.6" fill={pal.secondary} />
        </g>
      )}
    </svg>
  );
};
