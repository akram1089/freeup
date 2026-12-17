## Summary

Describe what changed and why. Reference any related issue if applicable.

## Area Touched

- [ ] Desktop UI / Tauri (`apps/desktop`)
- [ ] Windows Native Rust (`crates/windows`)
- [ ] Shared Client Core / Protocol (`crates/core`, `crates/protocol`, `protocol/`)
- [ ] Python Brain / Providers / Gate (`src/freeup`, `crates/brain`)
- [ ] Docs / CI / Packaging

## Verification Checklist

- [ ] Read [`CONTRIBUTING.md`](CONTRIBUTING.md) and kept tests offline (`fake` / `MockTransport` / temp dirs)
- [ ] `.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider -q` passes
- [ ] `cargo clippy --manifest-path Cargo.toml --workspace --all-targets -- -D warnings` passes
- [ ] `cargo test --manifest-path Cargo.toml` passes
- [ ] `Push-Location apps\desktop; npm run build; Pop-Location` & `cargo clippy --manifest-path apps\desktop\src-tauri\Cargo.toml --all-targets -- -D warnings` pass
- [ ] `.\.venv\Scripts\python.exe scripts\ci\gate.py` checks (`pins`, `workflows`, `conflicts`, `leaks`) pass

## Safety & Privacy Note

- Confirm whether this change affects input injection (`SendInput` / UIA), Private Mode scoping, `ConfirmPill`, Credential Manager usage, or remote API egress.
