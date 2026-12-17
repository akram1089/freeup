# Contributing to FreeUp

Thank you for helping improve **FreeUp**! A few engineering and safety rules keep the agent predictable, testable offline, and safe to run on Windows desktops.

## Development Setup (Windows 10 / 11)

From the repository root in PowerShell:

```powershell
# Use a short Cargo target directory to avoid Windows 260-char linker path limits
$env:CARGO_TARGET_DIR = "$env:TEMP\freeup-target"

# 1. Python brain + dev + voice dependencies
uv venv --python 3.13 .venv
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev,voice]"
$env:FREEUP_PYTHON = "$PWD\.venv\Scripts\python.exe"

# 2. Desktop frontend & Tauri v2 development run
Push-Location apps\desktop
npm ci
npm run build
npm run tauri dev
Pop-Location
```

> To include optional on-device ONNX speech recognition (`parakeet:v3`, `canary:180m-flash`, `whisper:small`, `whisper:turbo`; Python 3.12 or 3.13):
> ```powershell
> uv pip install --python .\.venv\Scripts\python.exe -e ".[dev,voice,local-stt]"
> ```

Keep Win32 / COM / WinRT APIs inside [`crates/windows`](crates/windows) cleanly gated under `#[cfg(windows)]`. Test event planning, coordinate mapping, and open/shortcut logic with fake dispatchers or temporary directories, and bind test servers to loopback (`127.0.0.1`) only.

## Merge Gates ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))

Every pull request must pass all CI jobs across Windows and Ubuntu (`schema`, `python-windows`, `python-ubuntu`, `rust-windows`, `desktop-windows`, `msi`). Before pushing, run the local checks cleanly:

```powershell
$env:CARGO_TARGET_DIR = "$env:TEMP\freeup-target"
$env:FREEUP_PYTHON = "$PWD\.venv\Scripts\python.exe"

# Python tests (protocol schema, safety gate, brain, voice, MSI packaging scripts)
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider -q

# Rust clippy (warnings denied) & workspace tests
cargo clippy --manifest-path Cargo.toml --workspace --all-targets -- -D warnings
cargo test --manifest-path Cargo.toml

# Desktop Tauri clippy & TypeScript / Vite frontend build
cargo clippy --manifest-path apps\desktop\src-tauri\Cargo.toml --all-targets -- -D warnings
Push-Location apps\desktop; npm run build; Pop-Location

# Repository policy & hygiene gates (pins, workflows, conflicts, leaks)
.\.venv\Scripts\python.exe scripts\ci\gate.py pins
.\.venv\Scripts\python.exe scripts\ci\gate.py workflows
.\.venv\Scripts\python.exe scripts\ci\gate.py conflicts
.\.venv\Scripts\python.exe scripts\ci\gate.py leaks
```

Workflow policy enforced by `scripts/ci/gate.py workflows`:
- No `pull_request_target`
- Every GitHub Action pinned by full 40-character commit SHA
- Read-only `permissions` at workflow top level
- Explicit `timeout-minutes` on every job
- No `continue-on-error`

## Core Engineering Rules

1. **Tests stay offline.** Never call live LLM APIs or inject real desktop input during standard unit tests. Use [`src/freeup/providers/fake.py`](src/freeup/providers/fake.py), [`src/freeup/decide/fake.py`](src/freeup/decide/fake.py), `httpx.MockTransport`, and synthetic frames. Real hardware/desktop tests belong behind explicit opt-ins (`FREEUP_WINDOWS_E2E=1` or `#[ignore]`).
2. **Dry-run stays the CLI default.** Any real input execution must flow through [`src/freeup/act/executor.py`](src/freeup/act/executor.py), the Rust safety gate ([`crates/brain/gate`](crates/brain/gate)), and the hardware `Esc × 2` kill switch.
3. **No bloat vendor SDKs.** Provider adapters use `httpx` directly, follow [`src/freeup/providers/base.py`](src/freeup/providers/base.py) (`create(model, config)`), record timing, and never place API keys inside error messages or logs.
4. **No remote telemetry or analytics.** Telemetry stays strictly local (`%APPDATA%\FreeUp\history.json` and `runs/*.jsonl`).
5. **Pin exact Python versions.** Any change to [`pyproject.toml`](pyproject.toml) must keep exact `==` pins (`scripts/ci/gate.py pins`).
6. **Zero secrets or personal paths.** Never commit keys, `.env`, local machine paths, or personal email addresses (`scripts/ci/gate.py leaks`).

## Where to Contribute

| Area | Path | Notes |
| :--- | :--- | :--- |
| **Desktop App UI** | [`apps/desktop/src`](apps/desktop/src) | React 19 + TypeScript UI (`CommandHub`, `OrbitalOverlay`, `ConfirmPill`, `StudioWindow`). |
| **Desktop Tauri Host** | [`apps/desktop/src-tauri/src`](apps/desktop/src-tauri/src) | Tray icon, hotkeys, Win32 Job Object supervisor, `.env`/Vault key routing, overlay setup. |
| **Windows Native Client** | [`crates/windows/src`](crates/windows/src) | `Windows.Graphics.Capture`, `IUIAutomation`, `SendInput`, WASAPI/WinMM audio, Credential Manager, app launcher. |
| **Shared Client Core** | [`crates/core/src`](crates/core/src) | OS-neutral WebSocket loop, privacy window locking, takeover detection. |
| **Wire Protocol** | [`protocol/freeup-protocol.v1.json`](protocol/freeup-protocol.v1.json) & [`crates/protocol`](crates/protocol) | Edit the schema first, then update Rust/Python decoders and run `tests/test_protocol_spec.py` + `cargo test -p freeup-protocol`. |
| **Safety Gate & Parser** | [`crates/brain/gate`](crates/brain/gate) & [`crates/brain/lines`](crates/brain/lines) | Rust gate & line parser verified via parity fixtures against Python. |
| **AI Brain & Providers** | [`src/freeup`](src/freeup) | Add providers under [`src/freeup/providers`](src/freeup/providers), register in [`__init__.py`](src/freeup/providers/__init__.py) and [`config.py`](src/freeup/config.py), and cover with mocked streaming tests. |

## Adding a Provider Adapter

1. Create `src/freeup/providers/<vendor>.py` implementing `create(model, config) -> Provider`.
2. Register the vendor alias in [`src/freeup/providers/__init__.py`](src/freeup/providers/__init__.py) (`VENDORS`).
3. Add key environment defaults and base URL in [`src/freeup/config.py`](src/freeup/config.py) (`DEFAULT_KEY_ENVS`, `DEFAULT_BASE_URLS`), plus Desktop metadata in [`apps/desktop/src-tauri/src/state.rs`](apps/desktop/src-tauri/src/state.rs) if surfaced in Settings.
4. Add offline mocked streaming tests in `tests/`.

## Adding a Safety Decider

Implement [`src/freeup/decide/base.py`](src/freeup/decide/base.py)'s `Decider` protocol in `src/freeup/decide/<name>.py` (`create(spec_rest, config)`), register it in [`src/freeup/decide/__init__.py`](src/freeup/decide/__init__.py), and test with `httpx.MockTransport`.

## Style Guidelines

- **Python**: Python 3.11+, type hints, Ruff formatting/linting rules configured in [`pyproject.toml`](pyproject.toml), clear docstrings explaining why.
- **Rust**: Idiomatic Rust 2024 (`cargo clippy -- -D warnings` + [`rustfmt.toml`](rustfmt.toml)), document `unsafe` Win32/COM invariants briefly.
- **TypeScript / React**: Strict `tsc && vite build`, clean functional components matching FreeUp's Cobalt & Cyan theme tokens.
