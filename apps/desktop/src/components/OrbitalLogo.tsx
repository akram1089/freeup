import React from "react";
import type { BuddyState } from "../types";

interface Props {
  state?: BuddyState;
  size?: number;
  micLevel?: number;
}

const STATE_DOT: Record<BuddyState, string> = {
  idle: "#F4F4F5",
  listening: "#38BDF8",
  thinking: "#A1A1AA",
  working: "#38BDF8",
  waiting: "#F59E0B",
  paused: "#71717A",
  error: "#EF4444",
  done: "#10B981",
};

/** Minimalist Skydive-inspired living orb mark with crisp state geometry. */
export const OrbitalLogo: React.FC<Props> = ({ state = "idle", size = 28, micLevel = 0 }) => {
  const accent = STATE_DOT[state] ?? STATE_DOT.idle;
  const uid = React.useId();
  const isListening = state === "listening";
  const isBusy = state === "thinking" || state === "working";
  const breathe = isListening ? 1 + Math.min(0.14, micLevel * 0.14) : 1;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      style={{
        transform: `scale(${breathe})`,
        transition: "transform 75ms ease-out",
        flexShrink: 0,
      }}
      aria-label={`FreeUp status: ${state}`}
    >
      <defs>
        <radialGradient id={uid} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#2A2A30" />
          <stop offset="100%" stopColor="#121215" />
        </radialGradient>
      </defs>

      {/* Outer voice halo when listening */}
      {isListening && (
        <circle
          cx="24"
          cy="24"
          r="21.5"
          stroke="#38BDF8"
          strokeOpacity={0.25 + micLevel * 0.55}
          strokeWidth="1.5"
        />
      )}

      {/* Sculptural matte obsidian badge */}
      <circle
        cx="24"
        cy="24"
        r="19"
        fill={`url(#${uid})`}
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="1.25"
      />

      {/* Precision orbiting progress arc only while thinking / acting */}
      {isBusy && (
        <circle
          cx="24"
          cy="24"
          r="15.2"
          stroke={accent}
          strokeOpacity="0.85"
          strokeWidth="1.75"
          strokeDasharray="22 74"
          strokeLinecap="round"
          className="animate-orbital"
          style={{ transformOrigin: "24px 24px" }}
        />
      )}

      {/* Center mark */}
      {state === "paused" ? (
        <g fill={accent}>
          <rect x="18.5" y="16.5" width="3.5" height="15" rx="1.75" />
          <rect x="26" y="16.5" width="3.5" height="15" rx="1.75" />
        </g>
      ) : state === "error" ? (
        <g stroke={accent} strokeWidth="2.4" strokeLinecap="round">
          <line x1="18" y1="18" x2="30" y2="30" />
          <line x1="30" y1="18" x2="18" y2="30" />
        </g>
      ) : state === "done" ? (
        <path
          d="M16.5 24.5L21.5 29.5L31.5 18.5"
          stroke={accent}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : isListening ? (
        /* Clean symmetric acoustic bars inside the orb */
        <g fill="#38BDF8">
          <rect x="16" y={21 - micLevel * 4} width="2.6" height={6 + micLevel * 8} rx="1.3" />
          <rect x="22.7" y={17.5 - micLevel * 6} width="2.6" height={13 + micLevel * 12} rx="1.3" />
          <rect x="29.4" y={21 - micLevel * 4} width="2.6" height={6 + micLevel * 8} rx="1.3" />
        </g>
      ) : (
        /* Minimalist geometric aperture ring + direction dot */
        <g>
          <path
            d="M24 13.5C18.201 13.5 13.5 18.201 13.5 24C13.5 29.799 18.201 34.5 24 34.5C27.584 34.5 30.749 32.704 32.641 29.964"
            stroke="#F4F4F5"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="24" cy="24" r="3.4" fill={state === "idle" ? "#F4F4F5" : accent} />
          <circle cx="32.5" cy="18.5" r="2.1" fill={state === "idle" ? "#38BDF8" : accent} />
        </g>
      )}
    </svg>
  );
};
