import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./styles.css";
import { CommandHub } from "./components/CommandHub";
import { OrbitalOverlay } from "./components/OrbitalOverlay";
import { ConfirmPill } from "./components/ConfirmPill";
import { StudioWindow } from "./components/StudioWindow";

function resolveWindowLabel(): string {
  try {
    return getCurrentWindow().label;
  } catch {
    return "main";
  }
}

const label = resolveWindowLabel();

function AppRoot() {
  switch (label) {
    case "overlay":
      return <OrbitalOverlay />;
    case "confirm":
      return <ConfirmPill />;
    case "studio":
      return <StudioWindow />;
    case "main":
    default:
      return <CommandHub />;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppRoot />
  </React.StrictMode>,
);
