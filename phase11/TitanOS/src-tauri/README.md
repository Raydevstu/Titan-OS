# src-tauri

Tauri 2.x desktop host and Rust workspace crates for TitanOS.

- `src/main.rs` + `src/lib.rs` — TitanOS desktop window host (`pnpm dev:desktop`)
- `crates/event-core` — Rust side of the Titan event envelope (priority ordering, persistence rules, wire format)
- `crates/workspace-core` — workspace session model + panel layout validation
- `crates/database-core` — migration model, sequential planning, checksum/tamper detection (executed by the Phase 3 persistence layer)
- `crates/monitoring-core` — metrics snapshot model, rolling averages, throttling (Phase 5 collectors)
- `crates/plugin-runtime` — plugin manifest validation and the permission model (Phase 4 loader)

## Icons

`tauri.conf.json` references `icons/32x32.png`, `icons/128x128.png` and
`icons/128x128@2x.png`. Regenerate them (deterministic output) with:

```bash
python3 scripts/generate-icons.py   # from the repository root
```

## Verification

```bash
cargo check --workspace && cargo test --workspace
```

CI runs both on Ubuntu with the Tauri system dependencies installed (see
`.github/workflows/ci.yml`).
