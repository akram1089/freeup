import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { History, PanelLeft, RefreshCw, Settings, Sparkles } from "lucide-react";
import type { BootstrapPayload, UiStatusSnapshot } from "../types";
import { OrbitalLogo } from "./OrbitalLogo";
import { OnboardingWizard } from "./OnboardingWizard";
import { SettingsView } from "./SettingsView";
import { HistoryView } from "./HistoryView";

type StudioTab = "onboarding" | "settings" | "history";

export const StudioWindow: React.FC = () => {
  const [boot, setBoot] = useState<BootstrapPayload | null>(null);
  const [tab, setTab] = useState<StudioTab>("onboarding");

  const load = useCallback(async () => {
    try {
      const data = await invoke<BootstrapPayload>("get_bootstrap_state");
      setBoot(data);
      if (data.settings.onboarded) {
        setTab((prev) => (prev === "onboarding" ? "history" : prev));
      }
    } catch (e) {
      console.error("Failed to bootstrap studio", e);
    }
  }, []);

  useEffect(() => {
    void load();

    const u1 = listen<BootstrapPayload>("freeup://bootstrap-updated", (ev) => {
      setBoot(ev.payload);
    });
    const u2 = listen<UiStatusSnapshot>("freeup://state-sync", (ev) => {
      setBoot((prev) => (prev ? { ...prev, snapshot: ev.payload } : prev));
    });
    const u3 = listen<{ tab?: StudioTab }>("freeup://studio-tab", (ev) => {
      if (ev.payload?.tab) setTab(ev.payload.tab);
    });

    return () => {
      void u1.then((f) => f());
      void u2.then((f) => f());
      void u3.then((f) => f());
    };
  }, [load]);

  useEffect(() => {
    const theme = boot?.settings.theme ?? "dark";
    const resolved =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : theme;
    document.documentElement.setAttribute("data-theme", resolved);
  }, [boot?.settings.theme]);

  if (!boot) {
    return (
      <div className="studio-shell" style={{ alignItems: "center", justifyContent: "center", color: "var(--text-secondary)" }}>
        Loading FreeUp Studio…
      </div>
    );
  }

  const navItems: Array<{ id: StudioTab; label: string; icon: React.ReactNode }> = [
    { id: "history", label: "History & Clocks", icon: <History size={14.5} /> },
    { id: "settings", label: "Settings", icon: <Settings size={14.5} /> },
    { id: "onboarding", label: "Setup Wizard", icon: <Sparkles size={14.5} /> },
  ];

  const statusColor =
    boot.snapshot.status === "connected"
      ? "#10B981"
      : boot.snapshot.status === "unreachable"
        ? "#EF4444"
        : "#A1A1AA";

  return (
    <div className="studio-shell">
      {/* Minimal OpenAI-style Left Sidebar */}
      <aside
        style={{
          width: 216,
          borderRight: "1px solid var(--border-hairline)",
          background: "var(--bg-sidebar)",
          padding: "16px 10px 12px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "2px 6px" }}>
            <OrbitalLogo state={boot.snapshot.buddyState} size={28} />
            <div style={{ minWidth: 0 }}>
              <div className="font-display" style={{ fontSize: 14, fontWeight: 600, letterSpacing: "-0.015em" }}>
                FreeUp Studio
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>by Tufail Akram</div>
            </div>
          </div>

          <nav style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {navItems.map((n) => (
              <button
                key={n.id}
                className={`nav-item ${tab === n.id ? "active" : ""}`}
                onClick={() => setTab(n.id)}
              >
                <span style={{ color: tab === n.id ? "var(--text-primary)" : "var(--text-muted)", display: "flex" }}>
                  {n.icon}
                </span>
                {n.label}
              </button>
            ))}
          </nav>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="surface-card" style={{ padding: "10px 11px", fontSize: 11.5 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, textTransform: "capitalize" }}>
                <span style={{ width: 6, height: 6, borderRadius: "50%", background: statusColor }} />
                {boot.snapshot.status}
              </span>
              <button
                className="btn-icon"
                style={{ width: 22, height: 22 }}
                title="Reconnect local brain"
                onClick={() => void invoke("connect_session").catch((e) => console.error(e))}
              >
                <RefreshCw size={11.5} />
              </button>
            </div>
            <div style={{ color: "var(--text-muted)", fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {boot.settings.provider} · {boot.settings.model}
            </div>
          </div>

          <button className="btn" style={{ width: "100%", justifyContent: "center" }} onClick={() => void invoke("show_main")}>
            <PanelLeft size={13} />
            Open Command Hub
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <main style={{ flex: 1, minWidth: 0, height: "100%" }}>
        {tab === "onboarding" && (
          <OnboardingWizard
            boot={boot}
            onUpdateBoot={setBoot}
            onFinish={() => setTab("history")}
          />
        )}
        {tab === "settings" && <SettingsView boot={boot} onUpdateBoot={setBoot} />}
        {tab === "history" && <HistoryView boot={boot} onUpdateBoot={setBoot} />}
      </main>
    </div>
  );
};
