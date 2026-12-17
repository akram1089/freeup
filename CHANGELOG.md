# Changelog

All notable changes to **FreeUp** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) once tagged releases begin.

## [Unreleased]

### Added
- **FreeUp Desktop App for Windows 10/11 (`apps/desktop`)**: Multi-window Tauri v2 + React 19 + TypeScript application styled around a clean monochrome Graphite / OpenAI Skydive companion aesthetic (`Command Hub` unified composer, 60 fps floating aperture orb overlay, focus-safe `ConfirmPill` sheet, and `StudioWindow` with 5-step Setup Wizard, 7 grouped Settings panes, and 6-Clock Run History).
- **Desktop Visual Documentation (`assets/`, `README.md`)**: Genuine Windows 11 screenshots of `Command Hub` and `FreeUp Studio` (`Settings`, `History & Clocks`, `Setup Wizard`) alongside a composited Graphite hero banner and contributor templates.
- **Native Windows Capture & Automation (`crates/windows`)**: `Windows.Graphics.Capture` D3D11 + WIC JPEG frame grabber, `IUIAutomation` semantic tree grounding, paced `SendInput`, background window message dispatch, low-level `Esc × 2` + takeover hooks, and Windows Credential Manager (`FreeUp/<ACCOUNT>`) secret vault.
- **Native WASAPI Microphone Capture (`crates/windows/src/win/audio.rs`)**: `IMMDeviceEnumerator` / `IAudioClient` / `IAudioCaptureClient` support for 32-bit float, 16/24/32-bit PCM, multi-channel laptop arrays, high sample rates, Bluetooth HFP headsets, and full untruncated device names, with automatic polling & WinMM fallback plus 1-click **Auto-Detect** recovery UI.
- **Smart Windows App & Shortcut Resolution (`crates/windows/src/win/open.rs`)**: Normalized alias handling (e.g., `"Chrome browser"` → `chrome.exe`), ranked Start Menu & Desktop shortcut resolution (`.lnk`, `.url`, `.appref-ms`), `%LOCALAPPDATA%\Microsoft\WindowsApps` lookup, and `same_app` `.exe` normalization (`src/freeup/brain/loop.py`).
- **Developer `.env` Key Fallback & Fast Gemini Voice/STT**: Repo-root `.env` key fallback cleanly scoped under Windows Credential Manager priority, `gemini-3.1-flash-lite` default Gemini model, `16 kHz` STT audio streaming, overlapped `send_audio_end` capture, Win32 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` containment, and single-instance desktop lock.
- **Windows MSI Packaging & CI Gates**: GitHub Actions pipeline (`.github/workflows/ci.yml`) across `schema`, `python-ubuntu`, `python-windows`, `rust-windows`, `desktop-windows`, and `msi`, plus tag-triggered release workflow (`.github/workflows/release.yml`).

### Fixed
- Resolved invalid `actions/setup-node` commit SHA in `.github/workflows/ci.yml` (`desktop-windows` job now passes cleanly).
- Fixed dead-microphone detection (`No Mic Audio`), multi-process cleanup via Win32 Job Object + `FREEUP_EXIT_WITH_APP`, and `open "Chrome browser"` launch failures on Windows.

### Attributions
- Built as a Windows-first desktop rebranding and engineering evolution on the MIT-licensed [`walidboulanouar/freefall`](https://github.com/walidboulanouar/freefall) foundation (see [`NOTICE.md`](NOTICE.md)).
