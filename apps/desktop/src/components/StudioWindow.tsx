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
      <div className="studio-shell" style={{ alignItems: "center", justifyContent: "center" }}>
        Loading FreeUp Studio...
      </div>
    );
  }

  const navItems: Array<{ id: StudioTab; label: string; icon: React.ReactNode }> = [
    { id: "history", label: "History & Clocks", icon: <History size={15} /> },
    { id: "settings", label: "Settings", icon: <Settings size={15} /> },
    { id: "onboarding", label: "Setup Wizard", icon: <Sparkles size={15} /> },
  ];

  const statusColor =
    boot.snapshot.status === "connected"
      ? "#10B981"
      : boot.snapshot.status === "unreachable"
        ? "#EF4444"
        : "#F59E0B";

  return (
    <div className="studio-shell">
      {/* Left Branded Sidebar */}
      <aside
        style={{
          width: 215,
          borderRight: "1px solid var(--border-subtle)",
          background: "rgba(9, 14, 26, 0.55)",
          padding: "16px 12px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 4px" }}>
            <OrbitalLogo state={boot.snapshot.buddyState} size={34} />
            <div>
              <div className="font-display" style={{ fontSize: 16, fontWeight: 700 }}>
                FreeUp Studio
              </div>
              <div style={{ fontSize: 11, color: "#67E8F9" }}>by Tufail Akram</div>
            </div>
          </div>

          <nav style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {navItems.map((n) => {
              const active = tab === n.id;
              return (
                <button
                  key={n.id}
                  className="btn"
                  onClick={() => setTab(n.id)}
                  style={{
                    justifyContent: "flex-start",
                    padding: "9px 11px",
                    borderColor: active ? "var(--border-cyan)" : "transparent",
                    background: active ? "var(--gradient-brand)" : "transparent",
                    color: active ? "#FFFFFF" : "var(--text-secondary)",
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  {n.icon}
                  {n.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="glass-card" style={{ padding: "9px 10px", fontSize: 11.5 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: statusColor }} />
              <strong style={{ textTransform: "capitalize" }}>{boot.snapshot.status}</strong>
            </div>
            <div style={{ color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {boot.settings.provider} · {boot.settings.model}
            </div>
            <button
              className="btn"
              style={{ width: "100%", marginTop: 7, padding: "4px 8px", fontSize: 11 }}
              onClick={() => void invoke("connect_session").catch((e) => console.error(e))}
            >
              <RefreshCw size={11} />
              Reconnect Brain
            </button>
          </div>

          <button className="btn" onClick={() => void invoke("show_main")}>
            <PanelLeft size={13} />
            Open Command Hub
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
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
