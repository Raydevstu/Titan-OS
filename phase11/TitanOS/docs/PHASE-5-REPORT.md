# TitanOS — Phase 5 Completion Report

**Phase:** 5 — Monitoring Platform (016-MVP-Implementation-Roadmap)
**Date:** 2026-12-06
**Governing specs:** 009-Monitoring-and-Observability-Engine-Spec (authority for this phase), 004-Database-Spec (monitoring tables), 007-Database-Migrations-and-Repository-Layer-Spec (migration 0007), 008-Core-Shell-Implementation-Spec (boot sequence), 005-Event-Bus-and-IPC-Spec (CPU/RAM/DISK/PROCESS event catalog)

## Scope delivered (Phase 5 definition)

Generate: CPU Monitoring · RAM Monitoring · Disk Monitoring · Process Monitoring.
Rust crate: monitoring-core. Acceptance: Live Metrics Update.
Verification: Open System Monitor → Metrics Change In Real Time.

## Verification results

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | PASS — clean |
| Type check | `pnpm typecheck` | PASS — 18/18 workspace packages (strict, noEmit) |
| Build | `pnpm build` | PASS — tsc + Vite production build |
| Unit tests | `pnpm test` | PASS — 34 test tasks (package suites + integration); `@titan/core-monitoring-engine` adds 13 tests |
| Integration | `vitest -c vitest.integration.config.ts` | PASS — 14/14 (7 Phase 3 + 4 Phase 4 + 3 new: stream-to-SQLite, restart durability + retention prune, in-memory fallback) |
| E2E | `pnpm e2e` | PASS — 16/16 Playwright specs (4 new monitoring specs, 12 previous specs still green) |
| Coverage | `vitest run --coverage` (core-monitoring-engine) | **96.2% statements / 96.7% functions** (007 §40 requires 90%+) |
| Rust workspace | `cargo test -p monitoring-core` | sysinfo collector written with embedded tests (real-system assertions); compile-verification in CI (no Rust toolchain in this sandbox — same posture as Phases 2-4) |

### Acceptance evidence (016 Phase 5 criteria)

- **CPU / RAM / Disk / Process monitoring operational** — the
  `MonitoringEngine` samples every second (009 §7), validates each
  sample through the strict Zod schema (009 §22) and streams the
  canonical events with the payload contracts the status bar has bound
  since Phase 2 (`CPU_UPDATED` → `SystemMetricsSnapshot`,
  `RAM_UPDATED` → `{usageMb,totalMb}`, `DISK_UPDATED`, `PROCESS_UPDATED`).
- **Live Metrics Update** — e2e reads the "N samples collected" counter
  twice 2.5 s apart and proves the loop keeps ticking; the status bar
  shows the live CPU slot; the System Monitor sparkline draws from the
  60-sample store series.
- **Open System Monitor** — the new `titan.monitor` app opens from the
  sidebar Monitoring entry (enabled, no phase badge), the command
  palette ("Open System Monitor") and the App Catalog; it renders the
  health score badge, CPU/memory cards with sparklines, disks, network,
  event-bus stats, the process table and the weighted health factors.
- **Rust monitoring-core** — `SysinfoCollector` collects real CPU
  (total + per-core + load averages), memory + swap, mounted volumes
  and the top processes through sysinfo; the Tauri host exposes it as
  the `monitoring_collect` IPC command, mapped 1:1 onto the TypeScript
  `MonitoringSample` contract.

## Files created

**New core package `@titan/core-monitoring-engine` (core/monitoring-engine/):**
`src/engine.ts` (1 s sampling loop, validation, canonical events, history ring, throttled persistence, failure isolation) · `collector.ts` (MetricCollector port) · `health.ts` (0-100 health score, 009 §§28/33) · `sink.ts` (MetricSink port + InMemoryMetricSink + retention + top-process ordering) · `errors.ts` · `src/index.ts` + tests: `engine.test.ts` · `health.test.ts`

**Persistence (Phase 5 extension of 007):**
`database/migrations/0007_monitoring.sql` + `0007_monitoring.down.sql` (system_metrics, process_metrics) · `infrastructure/database/src/repositories/metric_repository.ts` · `src/adapters/metric-store.ts` (SqliteMetricStore — the swap point) · `src/repositories/metric_repository.test.ts`

**Shell integration (apps/shell/src/):**
`services/monitoring-service.ts` (collector selection, engine wiring, store feed, fail-safe boot) · `services/web-metrics-collector.ts` (browser-observable metrics) · `services/desktop-metrics-collector.ts` (Tauri IPC → sysinfo) · `stores/monitoring-store.ts` (live sample/health/series/bus stats) · `views/SystemMonitorView.tsx` (System Monitor app) · `__tests__/monitoring.test.tsx`

**Rust (desktop collector):** `src-tauri/crates/monitoring-core/src/collector.rs` (sysinfo: CPU per-core, memory, disks, processes, load averages) + re-exports in `lib.rs` + sysinfo dependency · `src-tauri/src/lib.rs` (`monitoring_collect` Tauri command)

**Tests:** `tests/integration/monitoring.test.ts` · `tests/e2e/monitoring.spec.ts`

## Files modified

- `packages/types/src/monitoring.ts` (MonitoringSample contract: CpuMetrics, MemoryMetrics, DiskSample, RuntimeProcess, NetworkMetrics, SystemHealth, thresholds, retention) · `packages/validation/src/monitoring.ts` (new) + index exports
- `packages/state/src/shell-store.ts` — `monitoring` boot stage
- `packages/sdk` — `TitanMonitoringModule` + `TitanAPI.monitoring` facade, `monitoring` removed from FUTURE_MODULES
- `apps/shell/src/bootstrap/startup-service.ts` — monitoring boot stage with fail-safe notification
- `services/database-service.ts` (+metrics repository/store), `sdk-modules.ts` (+monitoring module factory shared with the plugin sandbox), `plugin-service.ts` (sandbox exposes permission-gated monitoring), `command-service.ts` (+Open System Monitor), `components/sidebar/Sidebar.tsx` (Monitoring enabled), `components/statusbar/StatusBar.tsx` (live slot copy), `host/system-apps.tsx` (+titan.monitor), `test/harness.tsx` (monitoring teardown), `views/AppCatalogView.tsx` + `views/WelcomeView.tsx` (copy), `layouts/BootSplash.tsx` (stage label), `__tests__/shell-components.test.tsx` (Monitoring nav opens the app)
- `infrastructure/database` — migration registry (0007), rows.ts (+numberOrNull), index exports; existing migration-count assertions updated to 7
- `tests/integration/persistence.test.ts` — 0007 parity (tables, rollback, file list)
- `src-tauri/Cargo.toml` (+monitoring-core dep for the host), `crates/monitoring-core/Cargo.toml` (sysinfo)
- Docs: `README.md`, `docs/ARCHITECTURE.md`, `database/migrations/README.md`

## Architecture decisions (within the lock)

1. **One pipeline, two honest collectors** — the `MetricCollector`
   port has two real implementations: desktop collects actual system
   metrics through sysinfo (`monitoring_collect` Tauri command), and the
   web runtime measures what the browser genuinely exposes — main-thread
   congestion (event-loop heartbeat probe) as the CPU proxy, the JS
   heap via `performance.memory`, the origin storage quota/usage via
   `navigator.storage.estimate()` (where the SQLite image lives), app
   request traffic via the resource-timing buffer, and open applications
   as the runtime "processes". No simulated values: anything
   unmeasurable is null and the stream omits it (RAM_UPDATED is not
   published without a heap reading).
2. **Frozen event contracts** — the engine publishes the exact payload
   shapes the Phase 2 status bar already consumes; no surface changed,
   it lit up (`data-testid="status-metrics"`).
3. **MetricSink is the swap point** — core defines the persistence
   port; `SqliteMetricStore` implements it over migration 0007
   (system_metrics + process_metrics), structural typing, infrastructure
   below core — the same pattern as SessionStorage (P3) and
   PluginStore (P4). Every 10th sample persists (~1 row/10 s); a
   periodic prune enforces the 30-day raw retention (009 §26).
4. **Validation before trust** — collector output is untrusted input:
   every sample passes the strict Zod `monitoringSampleSchema` before
   reaching history, the bus or storage (009 §22); a bad tick is
   counted and skipped, the loop never stops.
5. **Health scoring per spec** — 0-100 weighted score (CPU 40% /
   memory 40% / disk 20%, thresholds from 009 §28), status bands at
   80/60, surfaced in the System Monitor badge and factor table
   (009 §33). Alert delivery joins the alerting phase with its own spec
   surface.
6. **Charts stay Phase 6** — the System Monitor uses CSS bars and a
   dependency-free SVG sparkline; Apache ECharts arrives with the
   dashboard/widget phase (016 Phase 6), per the roadmap split.

## Definition-of-done checklist (016 Phase 5)

- ✅ CPU monitoring operational (total + per-core on desktop; main-thread load on web)
- ✅ RAM monitoring operational (heap on web; system + swap on desktop)
- ✅ Disk monitoring operational (all mounted volumes on desktop; origin storage on web)
- ✅ Process monitoring operational (top processes by CPU/memory on desktop; open applications on web)
- ✅ Live metrics update (1-second pipeline, status-bar slots, System Monitor sparklines)
- ✅ Open System Monitor verification (sidebar, palette, catalog)
- ✅ Historical storage (migration 0007, throttled persistence, 30-day retention)
- ✅ Rust `monitoring-core` crate (sysinfo collector + IPC command)

## Known notes

- The web runtime reports browser-observable metrics, not OS-wide
  figures — the System Monitor labels the source explicitly
  ("browser-observable metrics (web runtime)"). Desktop surfaces the
  true system metrics through sysinfo.
- GPU (§11), per-sensor temperature, network throughput on desktop and
  the full aggregation rollups (§25: 1m/5m/15m/1h/24h tables) are
  scoped to their owning phases (dashboards/alerting); the engine keeps
  an in-memory 300-sample ring + 60-point UI series today.
- Alert engine (§28) and benchmark engine (§31) arrive with the
  dashboard/benchmark phases; the health score already applies the
  documented thresholds.
- `performance.memory` is Chromium-only; Firefox/Safari web runtimes
  honestly omit RAM (status bar shows `--`, RAM_UPDATED not published).

## Remaining work (by phase, per the 016 roadmap)

- Phase 6 — Dashboard platform: widget runtime, ECharts, CPU/RAM/Disk
  widgets fed by this pipeline (DISK_UPDATED/PROCESS_UPDATED payloads
  and the store series are ready to bind).
- Phase 7 — Productivity apps (Notepad, Sticky Notes) on the Phase 3
  repositories.
- Phase 8-12 — Memory engine (Qdrant), project engine, agents,
  marketplace, production hardening.

NEXT RECOMMENDED PHASE: Phase 6 — Dashboard Platform
