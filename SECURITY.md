# Security — FreeUp by Tufail Akram

FreeUp can inspect your screen and, in `drive` / `--live` mode, drive mouse and keyboard input via Windows `SendInput`. Treat it with appropriate care.

## Reporting a vulnerability

Please open a private security advisory on GitHub (`akram1089/freeup`) rather than filing a public issue for security vulnerabilities.

## What FreeUp guarantees

- **Disclosure first.** FreeUp Desktop displays the exact AI recipients and data flow in the Onboarding Wizard before connecting to any remote provider. Private Mode captures only the single application window you choose. The CLI injects zero input unless `--live` is explicitly enabled.
- **Hardware emergency brake.** Double-tapping `Esc` stops execution immediately, releases any held modifiers, and silences speech playback. User mouse/keyboard takeover pauses agent execution.
- **Confirmation for irreversible actions.** In Safe/Background mode, risky actions (sending emails/messages, deletes, payments, credential entry, shell/registry actions) pause behind a focus-safe, auto-deny `ConfirmPill`.
- **Passwords stay out.** Password (`IsPassword` in Windows UIA) field values are never read or transmitted, and FreeUp's own HUD windows are excluded from capture (`SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)`) by default.
- **No remote telemetry.** All 6-clock telemetry (`history.json`, `runs/*.jsonl`) and per-app notes (`app-notes.json`) remain locally on this PC.
- **Credentials stay in Windows Vault.** Desktop API keys are stored encrypted inside Windows Credential Manager (`FreeUp/<ACCOUNT>`), never written plaintext to settings or logs. Secret values are scrubbed from Brain process stderr logs.
- **Pinned dependencies.** Python runtime and dev dependencies in `pyproject.toml` are strictly version-pinned and audited via `scripts/ci/gate.py`.

## What you should know

- Screenshots and UIA element tables are sent only to the model and decision providers you choose. Use Local Ollama or Demo mode when zero network egress is desired.
- History files (`%APPDATA%\FreeUp\history.json`) and local `runs/*.jsonl` traces record tasks and action summaries — keep them private on shared machines.
