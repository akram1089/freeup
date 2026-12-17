<div align="center">
  <a href="https://github.com/akram1089/freeup">
    <img src="assets/freeup-hero.png" alt="FreeUp Desktop Command Hub and FreeUp Studio running natively on Windows" width="100%" />
  </a>

  <h1>FreeUp</h1>

  <p><strong>Your computer. Your AI. Your control.</strong></p>

  <p>
    An open-source AI computer-use assistant built natively for Windows.<br />
    Interact with your PC using voice or text, understand what's on screen, and execute tasks with AI-powered assistance.
  </p>

  <!-- 2. Badges -->
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/akram1089/freeup?color=2563EB" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-06B6D4" alt="Windows 10 and Windows 11" />
    <img src="https://img.shields.io/badge/Rust-1.85%2B-EA580C" alt="Rust 1.85+" />
    <img src="https://img.shields.io/badge/Python-3.11%E2%80%933.13-3B82F6" alt="Python 3.11 to 3.13" />
    <img src="https://img.shields.io/badge/Desktop-Tauri%20v2-24C8DB" alt="Tauri v2" />
    <a href="https://github.com/akram1089/freeup/actions/workflows/ci.yml"><img src="https://github.com/akram1089/freeup/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
    <a href="https://github.com/akram1089/freeup/stargazers"><img src="https://img.shields.io/github/stars/akram1089/freeup?color=F59E0B" alt="GitHub Stars" /></a>
    <a href="https://github.com/akram1089/freeup/graphs/contributors"><img src="https://img.shields.io/github/contributors/akram1089/freeup?color=10B981" alt="Contributors" /></a>
  </p>

  <p>
    <a href="#download-and-installation"><strong>Install / Build for Windows</strong></a>
    &nbsp;&bull;&nbsp;
    <a href="#product-demo"><strong>Watch Demo</strong></a>
    &nbsp;&bull;&nbsp;
    <a href="#architecture"><strong>Explore Source Code</strong></a>
    &nbsp;&bull;&nbsp;
    <a href="CONTRIBUTING.md"><strong>Contribute</strong></a>
  </p>

  <sub>
    Installer releases are planned via <a href=".github/workflows/release.yml">automated GitHub Releases</a> &mdash; today you can <a href="#option-2-build-from-source">build and run FreeUp directly from source</a> on Windows 10 &amp; 11.
  </sub>
</div>

---

## Product Demo

> **TODO (Media Needed):** No video/GIF demo recording is committed to [`assets/`](assets) yet. Add an actual MP4/GIF screen recording showing voice Push-to-Talk, screen grounding, Orbital HUD feedback, `ConfirmPill`, and `Guide` mode annotations (avoid uploading external links until committed).

<!--
  Replace this block once a genuine recording is committed to assets/freeup-demo.mp4 or assets/freeup-demo.gif:
  <p align="center">
    <img src="assets/freeup-demo.gif" alt="FreeUp Command Hub, Orbital Overlay, and Guide Mode Demo" width="760" />
  </p>
-->

| Planned Demo Segment | Experience Shown | Implementation Anchor |
| :--- | :--- | :--- |
| **1. Command Hub & Voice** | Hold `Ctrl+Space` or tap `Talk` inside the unified Skydive composer with inline WASAPI/WinMM mic switcher, 5-bar waveform, and `Live` stream toggle. | [`CommandHub.tsx`](apps/desktop/src/components/CommandHub.tsx) |
| **2. Floating Orb Overlay** | 60 fps click-through matte aperture orb with voice wave halo, edge-clamped frosted status pill, and target ripples. | [`OrbitalOverlay.tsx`](apps/desktop/src/components/OrbitalOverlay.tsx) |
| **3. Guide Visual Annotations** | Clean architectural boxes, arrows, numbered steps, highlights, speech pills, and answer cards without posting input. | [`OrbitalOverlay.tsx`](apps/desktop/src/components/OrbitalOverlay.tsx) |
| **4. Safety Confirmation Sheet** | Focus-safe (`WS_EX_NOACTIVATE`) frosted confirmation sheet with `Deny` / `Allow` and auto-deny countdown bar. | [`ConfirmPill.tsx`](apps/desktop/src/components/ConfirmPill.tsx) |
| **5. FreeUp Studio** | Minimalist Graphite sidebar with 6-Clock latency telemetry inspector, 7 grouped Settings panes, and 5-step Setup Wizard. | [`StudioWindow.tsx`](apps/desktop/src/components/StudioWindow.tsx) |

---

## What is FreeUp?

**FreeUp** is a Windows-native, model-agnostic computer-use agent that connects voice and natural-language requests directly to real desktop awareness and guarded execution.

Instead of blindly guessing pixel coordinates from screenshots alone, FreeUp pairs **`Windows.Graphics.Capture`** visual frames with **`IUIAutomation`** semantic control trees, inspects every generated command through a **Rust safety gate**, and lets you choose exactly how much autonomy the agent gets — from **zero-input Guide overlays** and **per-step Safe approvals** to **unattended Drive execution** guarded by a hardware `Esc × 2` kill switch.

---

## Key Features

### Voice & Natural Interaction
- **Built-in:** Hold-to-talk / click-to-talk (`Ctrl+Space`) voice capture over **Native Windows WASAPI** (`IAudioClient` supporting 32-bit float, 16/24/32-bit PCM, multi-channel laptop arrays, and Bluetooth HFP headsets) with automatic **WinMM (`waveIn`)** fallback and automatic dead-microphone detection/switching.
- **Built-in:** Fast **text task composer**, streaming execution progress, Answer Copy / Paste-to-Active-Window, and offline instant local handling for common gestures (`scroll`, `press`, `click`, `type`, `open`).
- **Configurable / Optional:** Spoken responses (`say`) using **Windows System Voice** (offline) or **OpenAI Natural Voice**, plus real-time bidirectional **Live Audio** (`gemini-live`, `openai-realtime`, `qwen-omni`).
- **Configurable / Optional:** Cloud STT (`gemini:gemini-3.1-flash-lite`), local Whisper HTTP endpoints (`127.0.0.1:8178/v1`), or **on-device ONNX STT** (`parakeet:v3`, `canary:180m-flash`, `whisper:small`, `whisper:turbo` when `local-stt` and model weights are installed).

### Native Windows Intelligence
- **Built-in:** Per-monitor DPI-aware **`Windows.Graphics.Capture`** screen & single-window D3D11 frame grabber with WIC JPEG encoding (`WDA_EXCLUDEFROMCAPTURE` keeps FreeUp's own HUD invisible to capture by default).
- **Built-in:** **Windows UI Automation (`IUIAutomation`)** element-tree grounding (`ElementFromHandleBuildCache`) supporting pattern actions (`Invoke`, `Toggle`, `SelectionItem`, `ExpandCollapse`, `Value`) without stealing window focus in Background mode.
- **Built-in:** Smart **Windows app, Start Menu, Desktop shortcut & folder resolver** (`open "Chrome browser"`, `"Downloads"`, `"Settings"`, `"https://..."`, `"mailto:..."`) via native `ShellExecuteW` and `.lnk` / WindowsApps discovery.
- **Optional:** External pointer-refinement server support (`FREEUP_POINTER=dexter`) over loopback WebSocket (`127.0.0.1`).

### AI Provider Flexibility
- **Built-in Adapters (Key Configured by User):** **OpenRouter**, **OpenAI**, **Anthropic**, **Google Gemini**, **DeepSeek**, and **Vercel AI Gateway**.
- **Optional / Experimental:** **Ollama**, **LM Studio**, **vLLM / OpenAI-compatible** local/self-hosted servers, plus **Codex CLI (`chatgpt:` / `codex:`)** *(Note: Codex CLI trust checks currently skip automatic lookup on Windows in `freeup doctor`)*.
- **Built-in Zero-Setup Demo:** **Offline Demo (`fake:demo`)** runs a scripted flow locally with zero API keys, zero network traffic, and zero real mouse/keyboard injection.

### Skydive-Inspired Desktop Experience
- **Built-in:** Unified **Command Hub** companion composer combining prompt input, inline WASAPI/WinMM mic picker + Auto-Detect, 5-bar acoustic visualizer, segmented `Dry-run · Safe · Drive · Guide` mode switcher, `Live` toggle, and high-contrast circular Send / Stop controls.
- **Built-in:** Non-blocking, click-through **60 fps Floating Orb Overlay** with a matte aperture orb, voice waveform ring, edge-clamped frosted status pill, target lock ripples, and zero-input **Guide** drawing annotations (`box`, `highlight`, `circle`, `ellipse`, `arrow`, `line`, `step`, `pill`, speech pills, and answer `card` overlays).
- **Built-in:** Minimalist monochrome **Graphite Dark**, **Crisp Light**, and **System Default** themes with Segoe UI Variable typography and clean 1px hairlines across **Command Hub**, **ConfirmPill**, and **FreeUp Studio**.

### Safety-First Automation
- **Built-in:** Four distinct operating modes — **Dry-run** (plan only, no input), **Safe / Background** (focus-safe UIA & posted messages, pauses on risky actions), **Drive** (unattended `SendInput` with explicit consent), and **Guide** (visual annotations only — client rejects all click/type lines).
- **Built-in:** Deterministic **Rust Safety Gate** (`freeup-gate`) evaluating typed commands, key chords, and shell-risk patterns before actions execute.
- **Built-in:** Focus-safe **`ConfirmPill`** (`WS_EX_NOACTIVATE`) with an adjustable **auto-deny countdown** (default `8s`) on risky operations.
- **Built-in:** Hardware **`Esc × 2`** global emergency brake (`WH_KEYBOARD_LL`) + **manual takeover detection** (`WH_MOUSE_LL` / keyboard activity releases held modifiers and stops the batch immediately).

### Privacy and Local Capabilities
- **Built-in:** API keys saved encrypted in **Windows Credential Manager** (`FreeUp/<ACCOUNT>`), with optional read-only `.env` developer fallback — never written to desktop `settings.json` or logs.
- **Built-in:** **Private Mode** restricts capture, UIA reads, and input solely to a single chosen `.exe` window process (`HWND` + PID + process start time) and fails closed if another window covers or replaces it.
- **Built-in:** **Loopback-only WebSocket** (`ws://127.0.0.1:8765/v1/session`) authenticated by an in-memory per-session HMAC owner token (`X-FreeUp-Token`) and Win32 Job Object automatic cleanup on exit.
- **Built-in:** Password controls (`IsPassword` in UIA) are excluded from element value reads, masked in trees, and never drawn over.

---

## How It Works

```mermaid
flowchart LR
    A["1. Understand\nVoice (WASAPI/WinMM) or Text\n+ Instant Local Grammar"] --> B["2. Observe & Plan\nWindows.Graphics.Capture\n+ IUIAutomation Control Tree"]
    B --> C{"AI Provider + Safety Gate\nCloud / Ollama / Codex / Demo"}
    C -->|Visual Help Only| D["3a. Guide Overlay\nDraw arrows, steps & cards\n(zero input posted)"]
    C -->|Risky Action| E["3b. ConfirmPill\nAuto-deny countdown\nbefore proceeding"]
    E -->|Approved| F["3c. Execute Safely\nUIA / SendInput + Esc x2 Hook\n-> 6-Clock Telemetry"]
    C -->|Routine Action| F
```

1. **Understand:** You hold `Ctrl+Space` to speak or type inside Command Hub / CLI. Simple direct requests (like scrolls, shortcuts, or opening apps/links) can resolve via FreeUp's local instant parser without waiting on a round-trip model call; everything else triggers speech-to-text (if voice) and enters the session planner.
2. **Observe and Plan:** The native Rust Windows client captures a fresh screen/window JPEG frame alongside a focused **`IUIAutomation`** control table (skipping password fields and non-target processes). Your configured AI provider proposes structured action lines, which pass through the deterministic Rust safety gate and optional secondary risk decider.
3. **Execute Safely:** Depending on your selected mode, FreeUp either annotates your desktop visually (**Guide**), waits behind a fail-closed **`ConfirmPill`** (**Safe**), simulates without input (**Dry-run**), or executes via UI Automation / paced `SendInput` (**Drive**) while recording per-step 6-clock telemetry (`See`, `Send`, `Think`, `Act`, `App Settle`, `Check`) locally.

---

## Screenshots

Captured directly from `freeup-desktop.exe` running natively on Windows 11:

<table>
  <tr>
    <td align="center" width="38%">
      <img src="assets/screenshots/command-hub.png" alt="FreeUp Command Hub" width="280" /><br />
      <strong>Command Hub</strong><br />
      <sub>Segmented modes, unified composer, mic bar, Live &amp; Hold-to-Talk</sub>
    </td>
    <td align="center" width="62%">
      <img src="assets/screenshots/studio-history.png" alt="FreeUp Studio Run History & 6-Clock Telemetry" width="520" /><br />
      <strong>FreeUp Studio &mdash; Run History &amp; 6-Clock Telemetry</strong><br />
      <sub>Master-detail step trace with See / Send / Think / Act / Settle / Verify bars</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="assets/screenshots/studio-onboarding.png" alt="FreeUp Studio Setup Wizard" width="420" /><br />
      <strong>FreeUp Studio &mdash; 5-Step Setup Wizard</strong><br />
      <sub>Guided onboarding, mode overview, Vault setup, readiness, and disclosure</sub>
    </td>
    <td align="center">
      <img src="assets/screenshots/studio-settings.png" alt="FreeUp Studio Settings" width="420" /><br />
      <strong>FreeUp Studio &mdash; Grouped Settings (7 Panes)</strong><br />
      <sub>General &amp; Overlay, Models &amp; Vault, Voice &amp; STT, Safety, Shortcuts, Privacy</sub>
    </td>
  </tr>
</table>

> **TODO (Remaining Live-Action Captures Needed):** Live interactive captures of the click-through **Guide mode overlay** (`assets/screenshots/guide-annotations.png`), **Safety `ConfirmPill` prompt** (`assets/screenshots/confirm-pill.png`), and a full video/GIF recording (`assets/freeup-demo.gif`) are still left to record in action.

---

## Why FreeUp?

- **Built Native for Windows 10 & 11:** Direct integration with **`Windows.Graphics.Capture`**, **`IUIAutomation`**, **WASAPI/WinMM**, and **`Windows Credential Manager`** in Rust — instead of brittle screenshot-only Python scripts.
- **Tauri v2 + React Desktop Studio:** Multi-window architecture separating the tray Command Hub, 60 fps click-through Orbital HUD, focus-safe `ConfirmPill`, and full Studio telemetry/settings UI.
- **Schema-Verified Protocol Across Languages:** A single JSON Schema ([`protocol/freeup-protocol.v1.json`](protocol/freeup-protocol.v1.json)) governs messages across the Python brain orchestrator, Rust core/Windows client, and desktop UI.
- **Model Freedom:** Switch seamlessly between **OpenRouter**, **OpenAI**, **Anthropic**, **Google Gemini**, **DeepSeek**, local **Ollama / LM Studio / vLLM**, optional **Codex CLI** (`chatgpt:`), or zero-network **Demo** mode.
- **Respectful Open-Source Lineage:** FreeUp is engineered and rebranded for Windows by **Tufail Akram** on top of the MIT-licensed [`walidboulanouar/freefall`](https://github.com/walidboulanouar/freefall) foundation (protocol schema, safety gate, Python brain, and experimental Windows backends) plus Windows key/pointer references from `aievolutionpl/Voice-control-agent`, documented transparently in [`NOTICE.md`](NOTICE.md).

---

## Download and Installation

### Option 1: Planned Windows Installers

> **Current Release Status:** No compiled installer assets are published under [GitHub Releases](https://github.com/akram1089/freeup/releases) yet. Pre-built installers are **planned releases** built through existing packaging automation in this repository:
> - **Desktop Installer (planned via Tauri v2 bundler):** `FreeUp_0.1.0_x64-setup.exe` (NSIS) and `FreeUp_0.1.0_x64_en-US.msi` built by `npm run tauri build` inside [`apps/desktop`](apps/desktop).
> - **CLI + Bundled Signed Python MSI (automated on `v*` tags):** [`crates/windows/packaging/build-msi.ps1`](crates/windows/packaging/build-msi.ps1) and [`.github/workflows/release.yml`](.github/workflows/release.yml) produce `FreeUp-windows-x64.msi` (WiX 5, bundling `freeup-windows.exe` + python.org signed embeddable Python 3.13 + `SHA256SUMS` + SPDX SBOM).
>
> Until the first tagged release is published, please follow **Option 2: Build from Source** below.

### Option 2: Build from Source

#### Prerequisites

| Requirement | Supported Version / Details |
| :--- | :--- |
| **Operating System** | **Windows 10 (1903+)** or **Windows 11** (x64) |
| **WebView2 Runtime** | Microsoft Edge WebView2 Runtime (pre-installed on Windows 11) |
| **Python** | **Python 3.11 – 3.13** (`3.13` recommended; on-device ONNX STT requires **3.12 or 3.13**) via [`uv`](https://docs.astral.sh/uv/) |
| **Rust & MSVC** | **Rust 1.85+** (`rustup`, CI verifies `1.99.0`) + **Visual Studio C++ Build Tools** (MSVC v143 + Windows SDK) |
| **Node.js** | **Node.js 20+** (CI verifies **Node 22**) |

> **Windows Path-Length Tip:** Deep clone folders can hit Windows' 260-character linker limit (`LNK1104`). Clone to a short path (e.g., `D:\open-source\freeup`) or set a short Cargo target folder in PowerShell:
> ```powershell
> $env:CARGO_TARGET_DIR = "$env:TEMP\freeup-target"
> ```

#### Step 1 — Install the Python Brain & CLI

```powershell
git clone https://github.com/akram1089/freeup.git
cd freeup

uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev,voice]"
```

Optional — include on-device ONNX Speech-to-Text (`parakeet:v3`, `canary:180m-flash`, `whisper:small`, `whisper:turbo`; Python 3.12 or 3.13):

```powershell
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev,voice,local-stt]"
```

#### Step 2 — Build and Run the Desktop App

```powershell
Push-Location apps\desktop
npm ci
npm run build

# Option A: Launch during development
npm run tauri dev

# Option B: Build standalone executable & NSIS / MSI installers
npm run tauri build
Pop-Location
```

Standalone desktop build outputs inside `apps\desktop\src-tauri\target\release\` (or `$env:CARGO_TARGET_DIR\release\` if overridden):
- `freeup-desktop.exe`
- `bundle\nsis\FreeUp_0.1.0_x64-setup.exe`
- `bundle\msi\FreeUp_0.1.0_x64_en-US.msi`

---

## Quick Start

### 1. Run an Offline Diagnostics & Demo Check

```powershell
# Inspect Python, providers, credentials vault, and environment readiness
.\.venv\Scripts\freeup.exe doctor

# Execute a scripted offline dry-run task (zero API keys, zero real mouse/keyboard input)
.\.venv\Scripts\freeup.exe run --provider fake:demo --decider local --text "open notes" --dry-run
```

### 2. Launch FreeUp Desktop

1. Start `apps\desktop\src-tauri\target\release\freeup-desktop.exe` (or run `npm run tauri dev` inside `apps\desktop`).
2. Complete the 5-step **Setup Wizard** in **FreeUp Studio**:
   - Choose an AI provider (`Demo`, `Ollama`, `Codex CLI`, `Gemini`, `OpenRouter`, `OpenAI`, `Anthropic`, or `DeepSeek`).
   - Save your API key securely in **Windows Credential Manager** (or configure a `.env` file from [`.env.example`](.env.example) for local CLI/dev testing).
   - Check Windows readiness, pick your working microphone (`Auto-Detect` + live meter), and confirm the exact remote AI disclosure before connecting.
3. Press **`Ctrl+Shift+U`** (or click the FreeUp tray icon) to open **Command Hub**, then hold **`Ctrl+Space`** and speak — or type a task.

---

## Supported AI Providers

### Task Planners & Reasoning Models

| Provider Name | Vendor Spec Example | Credential Requirement | Notes |
| :--- | :--- | :--- | :--- |
| **OpenRouter** | `openrouter:google/gemini-2.5-flash` | `OPENROUTER_API_KEY` | Single key for multiple upstream vision models |
| **OpenAI** | `openai:gpt-4.1-mini` | `OPENAI_API_KEY` | OpenAI Responses API |
| **Anthropic** | `anthropic:claude-sonnet-4-5` | `ANTHROPIC_API_KEY` *(or `CLAUDE_API_KEY`)* | Claude vision & tool loops |
| **Google Gemini** | `gemini:gemini-3.1-flash-lite` | `GEMINI_API_KEY` *(or `GOOGLE_API_KEY`)* | Default Gemini Desktop model; also powers fast cloud STT |
| **DeepSeek** | `deepseek:deepseek-chat` | `DEEPSEEK_API_KEY` | DeepSeek endpoint |
| **Vercel AI Gateway** | `vercel:<model>` | `AI_GATEWAY_API_KEY` | CLI / `Config` supported adapter |
| **Ollama** | `ollama:qwen2.5vl:7b` | None *(localhost:11434)* | Runs locally via Ollama (`OPENAI_COMPATIBLE_API_KEY` optional) |
| **LM Studio / vLLM / Compatible** | `lmstudio:<model>`, `vllm:<model>`, `openai-compatible:<model>` | Optional | Connects to custom local/self-hosted endpoints |
| **Codex CLI** | `chatgpt:default` *(or `codex:`)* | None *(uses local Codex CLI sign-in)* | Optional CLI adapter; Windows automatic CLI lookup is currently skipped in `freeup doctor` |
| **Offline Demo** | `fake:demo` | None | Scripted dry-run demonstration; never leaves PC or clicks |

### Voice, Live Audio & Speech Models

| Capability | Options Available | Execution Locality |
| :--- | :--- | :--- |
| **Cloud STT** | `gemini:gemini-3.1-flash-lite` *(default when Gemini is active)* | Cloud API |
| **On-Device ONNX STT** | `parakeet:v3`, `canary:180m-flash`, `whisper:small`, `whisper:turbo` | **Local CPU** via `onnx-asr` + `onnxruntime` *(SHA-256 verified downloads via `freeup speech-model install`)* |
| **Local Whisper Server STT** | `whisper-local` (`http://127.0.0.1:8178/v1`) | **Loopback-only** HTTP endpoint |
| **Realtime Live Voice + Screen** | `gemini-live:gemini-2.5-flash-native-audio-preview-12-2025`, `openai-realtime:<model>`, `qwen-omni:<model>` | Cloud realtime WebSocket session |
| **Text-to-Speech (TTS)** | **Windows System Voice** *(default)* or **OpenAI Natural Voice** | Local Windows Speech / Cloud OpenAI |

> **Important Note on Offline Use:** Offline speech (`parakeet:v3`, `canary:180m-flash`, `whisper:small`, `whisper:turbo`) transcribes purely on your CPU once downloaded, and `Windows System Voice` speaks offline. Full screen reasoning stays on-device only when you also select a **local model provider** such as **Ollama** / **LM Studio** or **Offline Demo**.

---

## Security and Privacy

FreeUp injects real input into Windows when authorized, so guardrails are enforced across the protocol, Rust client, and Python brain — see [`SECURITY.md`](SECURITY.md) for the full policy.

- **Encrypted Vault Storage:** Desktop API keys are written to **Windows Credential Manager** under `FreeUp/<ACCOUNT>` (never persisted in plaintext `settings.json` or WebView `localStorage`). Brain subprocess `stderr` logs scrub saved key values before writing to disk.
- **Explicit Remote Disclosure & Cloud Egress:** When a cloud planner, cloud STT model, cloud Live model, or OpenAI TTS voice is configured, **captured screen/window frames, UIA control labels, spoken audio / transcripts, and optional app notes** are transmitted over HTTPS/WSS to that selected provider's API. Desktop onboarding requires acknowledging the exact recipient list first.
- **No Unintended Screen Leaks:**
  - **Self-Capture Exclusion:** FreeUp's own windows apply `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)` (`confirm` pill stays excluded always; other HUD windows default to excluded unless toggled in Settings).
  - **Password Field Protection:** UI Automation inspects `IsPassword` and refuses to read, forward, act by element on, or draw annotations over password inputs or descendants.
  - **Private Mode App Isolation:** Binding capture (`--private APP` or Settings → `Capture single app`) locks onto one process instance (PID + creation timestamp), composites only that app's visible windows, and stops capture if a different window takes over or the PID recycles.
- **Loopback WebSocket & Process Containment:** The local brain binds exclusively to **`127.0.0.1`** (`ws://127.0.0.1:8765/v1/session`), validates an in-memory per-session HMAC owner token, and is attached on Windows to a **Win32 Job Object** (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) so exiting FreeUp Desktop terminates its managed Python process automatically.
- **Execution Safety Controls:** Dry-run is the CLI default; Safe/Background confirms risky actions through an auto-deny **`ConfirmPill`**; Drive requires explicit opt-in consent; **`Esc × 2`** interrupts execution, releases held keys/buttons, and silences audio via low-level Windows hooks (`WH_KEYBOARD_LL` / `WH_MOUSE_LL`).
- **Untrusted Repo Protection:** A cloned repository's local `freeup.toml` cannot override keys, endpoints, providers, STT, logging paths, or `drive` safety rules (`CWD_CONFIG_UNTRUSTED` in [`src/freeup/config.py`](src/freeup/config.py)).

> **Limitation on Elevated Windows:** Windows UIPI blocks low-level non-elevated hooks from receiving `Esc × 2` while an elevated Administrator window holds focus. Click a standard user window first if stopping an action near elevated prompts.

---

## Architecture

FreeUp splits orchestration, desktop UI, OS-specific backends, and safety enforcement into cleanly bounded layers governed by one JSON Schema contract:

| Component | Path | Language / Stack | Responsibility |
| :--- | :--- | :--- | :--- |
| **Desktop GUI** | [`apps/desktop`](apps/desktop) | Tauri v2, React 19, TypeScript, Vite | Four-window desktop shell (`main` Command Hub, `overlay` Orbital HUD, `confirm` Pill, `studio` Settings/Onboarding/History), tray menu, global shortcuts, Credential Manager integration, and Brain subprocess supervisor. |
| **Windows Native Client** | [`crates/windows`](crates/windows) | Rust (`windows` `0.62.2`) | `Windows.Graphics.Capture` D3D11 + WIC JPEG capture, `IUIAutomation` semantic tree + patterns, paced `SendInput` & background message posting, `WH_KEYBOARD_LL`/`WH_MOUSE_LL` hooks, `CredReadW`/`CredWriteW`, WASAPI + WinMM audio I/O, and safe Start Menu / shell app launcher. |
| **Shared Client Core** | [`crates/core`](crates/core) | Rust | OS-neutral WebSocket client loop, confirmation arbiter, input takeover state machine, display-to-frame mapping, and Private Mode enforcement. |
| **Wire Protocol** | [`protocol/`](protocol) & [`crates/protocol`](crates/protocol) | JSON Schema (2020-12) + Rust | Canonical event envelopes (`client-to-brain` / `brain-to-client`), modes, capabilities, and 13-byte binary media framing (`>BdI`). See [`protocol/README.md`](protocol/README.md). |
| **Safety Gate & Line Parser** | [`crates/brain/gate`](crates/brain/gate), [`lines`](crates/brain/lines), [`pycompat`](crates/brain/pycompat) | Rust (+ PyO3) | Deterministic command canonicalization, shell/chord deny gate, key-combo normalizer, and coordinate validator shared identically with Python. |
| **Brain Orchestrator** | [`src/freeup`](src/freeup) | Python 3.11+ | Async WebSocket/CLI server (`freeup serve`), session planner loop, safety deciders, instant local parser, STT/TTS/Live audio managers, routines, memory, and HTTP/WSS provider adapters. |
| **Offline Benchmarks** | [`BENCHMARKS.md`](BENCHMARKS.md) & [`benchmarks/`](benchmarks) | Python + JSON traces | Deterministic offline timing & endpoint harness measuring latency across simulated sessions. |

Further implementation notes for the Windows client live in [`crates/windows/README.md`](crates/windows/README.md).

---

## Developer Setup

Use PowerShell 5.1+ from the checkout root:

```powershell
# Recommended environment variables for fast, reliable Windows builds & tests
$env:CARGO_TARGET_DIR = "$env:TEMP\freeup-target"
$env:FREEUP_PYTHON = "$PWD\.venv\Scripts\python.exe"
```

Common developer commands:

| Task | Command |
| :--- | :--- |
| **Start Brain Server Standalone** | `.\.venv\Scripts\freeup.exe serve --host 127.0.0.1 --port 8765 --provider fake:demo` |
| **Run CLI Client (Headless Rust)** | `cargo run --manifest-path Cargo.toml -p freeup-windows --bin freeup-windows -- --text "open notes" --mode dry-run` |
| **Launch Desktop in Hot-Reload Dev Mode** | `Push-Location apps\desktop; npm run tauri dev; Pop-Location` |
| **Download an Offline ONNX Speech Model** | `.\.venv\Scripts\freeup.exe speech-model install parakeet:v3` |
| **Build Bundled Windows MSI Installer** | `pwsh crates\windows\packaging\build-msi.ps1 -HostPython .\.venv\Scripts\python.exe` |

> **`.env` Behavior:** Desktop API keys saved via Settings / Onboarding live in **Windows Credential Manager**. If no Credential Manager entry exists for an account, `brain_mgr.rs` also checks a repo-root `.env` file ([`.env.example`](.env.example)) during local source builds.

---

## Running Tests

Every CI PR gate in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs automatically across Windows & Ubuntu. Run the full verification stack locally:

```powershell
$env:CARGO_TARGET_DIR = "$env:TEMP\freeup-target"
$env:FREEUP_PYTHON = "$PWD\.venv\Scripts\python.exe"

# 1. Python suite (brain, protocol schema parity, safety gate, voice, packaging)
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider -q

# 2. Rust clippy (strict warnings denied) & workspace tests
cargo clippy --manifest-path Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path Cargo.toml

# 3. Windows desktop Tauri clippy & TypeScript / Vite frontend build
cargo clippy --manifest-path apps\desktop\src-tauri\Cargo.toml --all-targets -- -D warnings
Push-Location apps\desktop; npm run build; Pop-Location

# 4. Repository hygiene & policy gates
.\.venv\Scripts\python.exe scripts\ci\gate.py pins
.\.venv\Scripts\python.exe scripts\ci\gate.py workflows
.\.venv\Scripts\python.exe scripts\ci\gate.py conflicts
.\.venv\Scripts\python.exe scripts\ci\gate.py leaks
```

Optional hardware & desktop E2E probes on a live Windows session:

```powershell
# Live Windows microphone probe (tests all detected WASAPI/WinMM capture devices)
cargo test --manifest-path Cargo.toml -p freeup-windows --lib win::audio::tests::probe_real_windows_mics -- --ignored --nocapture

# Live Win32 desktop E2E harness (launches fixture app; avoid touching mouse/keyboard while running)
$env:FREEUP_WINDOWS_E2E = "1"
cargo test --manifest-path Cargo.toml -p freeup-windows --test e2e_windows -- --test-threads=1 --nocapture
```

---

## Keyboard Shortcuts

| Shortcut / Action | Context | Function | Configurable |
| :--- | :--- | :--- | :--- |
| **`Ctrl+Space`** | Global Windows Hotkey | Hold to speak (Push-to-Talk); release to observe screen & execute. | Yes *(Settings → Shortcuts)* |
| **`Ctrl+Shift+U`** | Global Windows Hotkey | Toggle **Command Hub** visibility above the system tray. | Yes *(Settings → Shortcuts)* |
| **`Esc × 2`** | Global Low-Level Hook | Hardware emergency brake — aborts active task, releases held keys, and stops audio. | Always enabled |
| **`Enter`** | When `ConfirmPill` is open | Approve the pending risky action. | Fixed |
| **`Esc`** | When `ConfirmPill` / Overlay is active | Deny confirmation or clear overlay drawings. | Fixed |

---

## Storage Locations

| Artifact | Windows Path / Store | Contents |
| :--- | :--- | :--- |
| **API Keys Vault** | Windows Credential Manager (`FreeUp/<ACCOUNT>`) | Encrypted provider API keys (`GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`). |
| **Desktop Settings** | `%APPDATA%\FreeUp\settings.json` | Active provider/model, mode, mic device ID, STT/TTS choices, shortcuts, theme, and privacy toggles *(no API keys)*. |
| **History & Telemetry** | `%APPDATA%\FreeUp\history.json` | Last 200 task records with 6-clock timing breakdowns (`See`, `Send`, `Think`, `Act`, `App`, `Check`). |
| **Saved Routines** | `%APPDATA%\FreeUp\routines.json` | Reviewed multi-step Private Mode workflow routines. |
| **Brain Logs** | `%LOCALAPPDATA%\FreeUp\Logs\brain.log` | Managed `freeup.cli serve` stdout/stderr logs with API keys scrubbed before writing. |
| **Brain Data & Models** | `%USERPROFILE%\.freeup\` | `app-notes.json` (per-app user tips) and downloaded `speech-models/` ONNX weights. |
| **Dev Env Fallback** | `<repo-root>\.env` *(gitignored)* | Optional developer env vars (`.env.example`); checked only when Windows Vault has no entry. |

---

## Roadmap

### Available
- Native Windows `Windows.Graphics.Capture` + `IUIAutomation` grounding + `SendInput` & Background UIA/message dispatch
- Tauri v2 + React 19 Windows Desktop app (`Command Hub`, 60 fps Floating Orb overlay, `ConfirmPill`, and `StudioWindow` in minimalist Graphite Dark / Crisp Light themes)
- Genuine `Command Hub` & `FreeUp Studio` desktop screenshots and hero showcase committed in [`assets/`](assets)
- Multi-provider adapters (`OpenRouter`, `OpenAI`, `Anthropic`, `Gemini`, `DeepSeek`, `Ollama`, `Codex CLI`, `Offline Demo`) + Live audio adapters (`gemini-live`, `openai-realtime`, `qwen-omni`)
- Native WASAPI + WinMM 24 kHz mic capture with dead-mic detection & 1-click auto-switch, plus optional on-device ONNX STT
- Safety guardrails (`Dry-run`, `Safe/Background`, `Drive` consent, `Guide` annotations, `ConfirmPill`, `Esc × 2`, takeover detection, `Private Mode`, Windows Credential Manager)
- Automated CI across Python, Rust, Windows E2E, Tauri Desktop, and MSI packaging tests

### In Progress
- Recording an end-to-end video/GIF demo plus live-action captures of Guide annotations and `ConfirmPill` (`assets/`)
- Publishing signed/verified first GitHub Release installers (`FreeUp-windows-x64.msi` via [`.github/workflows/release.yml`](.github/workflows/release.yml) and Tauri bundle assets)

### Planned
- Expanded Guide annotation polish and additional Windows application shortcut/UIA coverage based on community bug reports
- Automated desktop installer artifact publishing alongside tagged releases

*Have ideas or want to prioritize a milestone? Open an issue via our [Issue Templates](.github/ISSUE_TEMPLATE).*

---

## Contributing

Contributions from Windows systems programmers, Python AI engineers, Tauri/React UI designers, security reviewers, and technical writers are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before opening a pull request.

| Focus Area | Where to Look | Good Ways to Help |
| :--- | :--- | :--- |
| **Windows Native & Audio** | [`crates/windows/src`](crates/windows/src) | Improve `IUIAutomation` edge cases, WASAPI headset quirk recovery, multi-monitor DPI handling, or `open.rs` app discovery. |
| **Desktop HUD & Studio UI** | [`apps/desktop/src`](apps/desktop/src) & [`apps/desktop/src-tauri`](apps/desktop/src-tauri) | Polish `OrbitalOverlay`, tray interactions, accessibility/keyboard navigation, or telemetry visualizations. |
| **Python Brain & Providers** | [`src/freeup`](src/freeup) | Add provider tests with mocked transports, refine prompt grounding, or expand local STT/TTS ergonomics. |
| **Protocol & Safety Gate** | [`protocol/`](protocol) & [`crates/brain`](crates/brain) | Keep Rust/Python gate parity strict, expand backtracking/regex tests, and audit schema boundaries. |
| **Docs & Testing** | [`README.md`](README.md), [`tests/`](tests) | Record genuine Windows screenshots/demos, add offline regression tests, and clarify onboarding guides. |

- Bug Reports & Feature Requests: [`.github/ISSUE_TEMPLATE`](.github/ISSUE_TEMPLATE)
- Pull Request Checklist: [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md)
- Changelog: [`CHANGELOG.md`](CHANGELOG.md)

---

## FAQ

<details>
<summary><strong>What is FreeUp?</strong></summary>

FreeUp is an open-source, Windows-first AI voice-and-screen computer-use assistant built with Rust, Python, and Tauri v2. It observes your screen through Windows native APIs, plans actions via your chosen AI model, and executes with strict mode controls and safety gates.
</details>

<details>
<summary><strong>Which Windows versions are supported?</strong></summary>

**Windows 10 (version 1903 or newer)** and **Windows 11** (x64) with Microsoft Edge WebView2 Runtime (already included on Windows 11).
</details>

<details>
<summary><strong>Does FreeUp require an API key?</strong></summary>

No API key is required to test the UI in **Offline Demo (`fake:demo`)**, run offline with **Ollama / LM Studio**, or use a signed-in **Codex CLI** account. Cloud planners (`OpenRouter`, `OpenAI`, `Anthropic`, `Gemini`, `DeepSeek`) and Cloud Live / OpenAI Natural Voice require an API key for the provider you choose.
</details>

<details>
<summary><strong>Can FreeUp work with Ollama?</strong></summary>

Yes. Choose **Local (Ollama)** in FreeUp Studio (or pass `--provider ollama:<model>` such as `ollama:qwen2.5vl:7b` on the CLI) pointing at `http://localhost:11434/v1` with no API key required.
</details>

<details>
<summary><strong>Does FreeUp support offline speech?</strong></summary>

Yes for **both STT and TTS** when configured: install the `local-stt` extra (`onnx-asr` + `onnxruntime` on Python 3.12 or 3.13) and download a SHA-256 verified ONNX model (`parakeet:v3`, `canary:180m-flash`, `whisper:small`, or `whisper:turbo`) to transcribe locally on CPU, and use **Windows System Voice** for offline speech output. Live audio (`gemini-live` / `openai-realtime` / `qwen-omni`) and cloud STT (`gemini`) use remote APIs.
</details>

<details>
<summary><strong>Is FreeUp open source?</strong></summary>

Yes — FreeUp is open-source software released under the [MIT License](LICENSE).
</details>

<details>
<summary><strong>How are API keys stored?</strong></summary>

In the Desktop app, API keys are stored encrypted inside **Windows Credential Manager** (`FreeUp/<ACCOUNT>`) — never in `settings.json` or logs. Secret values present in environment variables are scrubbed before writing Brain logs to disk. For CLI/source workflows, keys can also come from environment variables or a local gitignored `.env` file.
</details>

<details>
<summary><strong>How do I stop an ongoing action?</strong></summary>

Double-tap **`Esc`** anywhere (handled by FreeUp's low-level Windows keyboard hook), click **Stop** in Command Hub, or move/type physically during Drive execution to trigger **manual takeover detection**. *(Note: if an elevated Administrator window currently holds focus, click a non-elevated window first so Windows delivers the hook event.)*
</details>

<details>
<summary><strong>How do I report bugs?</strong></summary>

Use the [Bug Report template](.github/ISSUE_TEMPLATE/bug_report.yml) on GitHub Issues and attach the secret-scrubbed `%LOCALAPPDATA%\FreeUp\Logs\brain.log` along with Windows version, microphone/provider used, and reproduction steps. For security vulnerabilities, please open a private [GitHub Security Advisory](https://github.com/akram1089/freeup/security/advisories/new) instead of a public issue.
</details>

<details>
<summary><strong>How can I contribute?</strong></summary>

Check [`CONTRIBUTING.md`](CONTRIBUTING.md), set up the Python + Rust + Node environment, run the local test suite & `scripts/ci/gate.py` checks, and open a pull request using [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md).
</details>

---

## Acknowledgements

FreeUp is engineered and rebranded for Windows by **[Tufail Akram](https://github.com/akram1089)**, standing on the shoulders of generous open-source work:

- **[`walidboulanouar/freefall`](https://github.com/walidboulanouar/freefall)** (MIT License) — original Python brain, wire protocol specification, Rust safety gate, and experimental Rust Windows backends.
- **[`aievolutionpl/Voice-control-agent`](https://github.com/aievolutionpl/Voice-control-agent)** (MIT License) — initial Windows virtual-key and pointer mapping references.
- **Speech & Pointer Ecosystem** — NVIDIA Parakeet & Canary ONNX (`CC BY 4.0`), OpenAI Whisper ONNX (`MIT`), `onnx-asr`, Tauri v2, and Windows App / Win32 Rust bindings.

See [`NOTICE.md`](NOTICE.md) for complete third-party attribution notices.

---

## License

FreeUp is licensed under the **[MIT License](LICENSE)** — Copyright &copy; 2026 **Tufail Akram**. See [`NOTICE.md`](NOTICE.md) for upstream MIT and model notices.
