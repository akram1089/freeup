<p align="center">
  <img src="assets/freeup-hero.png" alt="FreeUp Desktop by Tufail Akram" width="100%" />
</p>

<h1 align="center">FreeUp Desktop — Voice &amp; Screen AI Agent for Windows</h1>

<p align="center">
  <strong>Engineered &amp; Rebranded for Windows by <a href="https://github.com/akram1089">Tufail Akram</a></strong><br/>
  Native Rust Windows Capture + UI Automation + Tauri v2 Orbital HUD + Local/Cloud Model Brain
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563EB.svg" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-06B6D4.svg" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/Desktop-Tauri%20v2%20%2B%20React-3B82F6.svg" alt="Tauri v2 + React">
  <img src="https://img.shields.io/badge/Core-Rust%20%2B%20Python%203.13-10B981.svg" alt="Rust + Python">
</p>

---

**FreeUp** is a fast, open-source, model-agnostic computer-use assistant designed natively for **Windows 10 and Windows 11**. Speak or type a task and FreeUp observes your display through `Windows.Graphics.Capture`, grounds elements via Windows UI Automation (`IUIAutomation`), plans actions safely with your chosen AI provider (or offline via Ollama), and collaborates with you through an electric **Cobalt & Cyan Orbital Overlay**.

---

## Highlights

- **Native Windows Desktop App (`apps/desktop`)**:
  - **Command Hub (`main`)**: Sleek frosted dark glass tray popup (`Ctrl+Shift+U`) with Push-to-Talk (`Ctrl+Space`), task Composer, 4-mode switcher, streaming execution steps, Answer Copy/Insert, and Live audio mode.
  - **60fps Orbital Overlay (`overlay`)**: Click-through, DPI-aware transparent Win32 canvas rendering a spring-physics Orbital Prism cursor, mic-reactive soundwave rings, target sonar ripples, speech bubbles, and full **Guide** visual annotations (`box`, `highlight`, `circle`, `ellipse`, `arrow`, `line`, `step`, `pill`, `card`, `answer`).
  - **Non-Activating Confirmation Pill (`confirm`)**: Focus-safe `WS_EX_NOACTIVATE` floating prompt for risky actions with a fail-closed countdown timer.
  - **FreeUp Studio (`studio`)**: Guided 5-step **Onboarding Wizard**, **7-Pane Settings**, and **History & 6-Clock Telemetry** visualizing per-step latency (`See`, `Send`, `Think`, `Act`, `App Settle`, `Check`).
- **Safety-First Execution Modes**:
  - **Dry-run** (`--dry-run`): Observes screen and plans actions without moving the cursor or typing.
  - **Safe / Background** (`--mode background`): Executes routine actions while requiring explicit approval on sensitive or risky actions.
  - **Drive** (`--drive`): Unattended execution with hardware **Esc × 2** instant stop (`WM_INPUT` / low-level hook + user takeover detection).
  - **Guide** (`--mode guide`): Draws arrows, highlights, numbered step badges, and callout cards directly over your screen without ever touching mouse or keyboard input.
- **Windows-Native Security & Privacy**:
  - API keys are stored strictly in **Windows Credential Manager** (`FreeUp/<ACCOUNT>`) — never in plain config files or local storage.
  - `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)` keeps FreeUp's own HUD and confirmation pill invisible to screen captures by default.
  - **Private Mode** binds capture to a single chosen `.exe` window and enforces loopback-only WebSocket control (`ws://127.0.0.1`) authenticated via per-session HMAC owner tokens.
  - **Offline Speech-to-Text**: Optional ONNX models (`NVIDIA Parakeet v3`, `Canary 180M Flash`, `Whisper Small`, `Whisper Turbo`) run entirely on this PC alongside Windows System Speech TTS.

---

## Architecture Overview

| Layer | Location | Responsibility |
| :--- | :--- | :--- |
| **Desktop GUI** | [`apps/desktop`](apps/desktop) | Tauri v2 + React 19 + TypeScript multi-window shell (`main`, `overlay`, `confirm`, `studio`), tray icon, WinMM 24 kHz mic capture/playback, global hotkeys, and brain subprocess supervisor. |
| **Windows Native Client** | [`crates/windows`](crates/windows) | `Windows.Graphics.Capture` frame grabber, Windows UI Automation (`IUIAutomation`) semantic tree grounding, `SendInput` dispatcher, Credential Manager vault, WinMM audio I/O, and safe `ShellExecuteW` launcher. |
| **Shared Client Core** | [`crates/core`](crates/core) | OS-neutral WebSocket session loop, safety arbiter (`ConfirmPolicy`), prompt-injection shield, input takeover detector, and screen-to-frame coordinate mapping. |
| **Protocol Contract** | [`protocol/`](protocol) & [`crates/protocol`](crates/protocol) | Schema-enforced JSON + 13-byte binary audio framing (`>BdI`) shared cleanly across Rust, Python, and Desktop UI. |
| **Safety Gate & Line Parser** | [`crates/brain/gate`](crates/brain/gate), [`lines`](crates/brain/lines) | High-speed Rust regex + canonicalization gate (`freeup_pycompat` PyO3 extension or pure-Python parity fallback) & command parser. |
| **Brain Orchestrator** | [`src/freeup`](src/freeup) | Python 3.11+ brain server (`freeup serve`), CLI (`freeup run`), multi-provider adapters (OpenRouter, OpenAI, Anthropic, Gemini, DeepSeek, Ollama, Codex CLI, Offline Demo), live audio, routines, and memory. |

---

## Quick Start (Windows 10/11)

### Prerequisites

- **Windows 10 (1903+) or Windows 11** with **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11).
- **Python 3.11 – 3.13** (`python` or [`uv`](https://docs.astral.sh/uv/)).
- **Rust 1.85+** (`rustup` + MSVC Build Tools / Visual Studio C++ Build Tools).
- **Node.js 20+** (for building the Tauri v2 desktop frontend).

### 1. Set Up the Python Brain Environment

```powershell
# Clone the repository
git clone https://github.com/akram1089/freeup.git
cd freeup

# Create virtual environment and install pinned dependencies
uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev,voice]"
```

Verify everything on your machine:

```powershell
.\.venv\Scripts\freeup.exe doctor
```

Run an instant offline Demo task from the CLI:

```powershell
.\.venv\Scripts\freeup.exe run --provider fake:demo --decider local --text "open notes" --dry-run
```

### 2. Build & Launch the FreeUp Windows Desktop App

```powershell
cd apps\desktop
npm install
npm run build
```

Run in development or build the native Windows `.exe` / `.msi` / NSIS installer:

```powershell
# Launch dev build
npm run tauri dev

# Or build standalone Windows executable + installer
npm run tauri build
```

Built installers & binaries land in `target/release/bundle/nsis/` (`FreeUp_0.1.0_x64-setup.exe`), `target/release/bundle/msi/`, and `target/release/freeup-desktop.exe`.

---

## Running Tests & Verification

```powershell
# 1. Python test suite (protocol, safety gate, line parser, voice, Windows packaging)
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider -q

# 2. Rust workspace tests (protocol, client-core, Windows capture/UIA/creds/audio)
cargo test --manifest-path Cargo.toml

# 3. Frontend TypeScript + Vite build
Push-Location apps\desktop; npm run build; Pop-Location
```

---

## Key Shortcuts & Safety Controls

| Control | Default Shortcut / Action | Behavior |
| :--- | :--- | :--- |
| **Push-to-Talk** | `Ctrl+Space` (configurable) | Hold to speak a request; release to inspect screen & run. |
| **Toggle Command Hub** | `Ctrl+Shift+U` (configurable) | Shows/hides the floating Command Hub popover near the tray. |
| **Emergency Brake** | Double-tap `Esc` (within 400ms) | Hardware hook aborts input, speech, audio, and active steps immediately. |
| **Manual Takeover** | Move mouse sharply or press keys | Detects human input and yields control cleanly to you. |

---

## Storage Locations on Windows

- **Desktop Settings, History & Routines**: `%APPDATA%\FreeUp\` (`settings.json`, `history.json`, `routines.json`)
- **API Keys**: Windows Credential Manager (`FreeUp/<ACCOUNT>`)
- **Brain Logs (Secret-Scrubbed)**: `%LOCALAPPDATA%\FreeUp\Logs\brain.log`
- **Shared Brain State & Per-App Notes**: `%USERPROFILE%\.freeup\` (`app-notes.json`, `speech-models/`)

---

## License & Attributions

Licensed under the [MIT License](LICENSE) — Copyright © 2026 **Tufail Akram**.

FreeUp builds upon open-source foundations documented in [`NOTICE.md`](NOTICE.md), including original protocol and client architecture from [`walidboulanouar/freefall`](https://github.com/walidboulanouar/freefall) and inspirations from `aievolutionpl/Voice-control-agent`.
