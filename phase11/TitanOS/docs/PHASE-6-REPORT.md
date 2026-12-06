# TitanOS — Phase 6 Completion Report

**Phase:** 6 — Dashboard Platform (016-MVP-Implementation-Roadmap)
**Date:** 2026-12-06
**Governing specs:** 011-Dashboard-and-Widget-Engine-Spec (authority for this phase), 016-MVP-Implementation-Roadmap (Phase 6 definition), 004-Database-Spec + 007-Database-Migrations-and-Repository-Layer-Spec (migration 0005 tables), 009-Monitoring-and-Observability-Engine-Spec (the widget data source), 005-Event-Bus-and-IPC-Spec (dashboard event catalog), 008-Core-Shell-Implementation-Spec (boot sequence)

## Scope delivered (Phase 6 definition)

Generate: Widget Runtime · Widget Registry · Layout Engine · Charts · Metrics Cards.
Widgets: CPU · RAM · Disk. Acceptance: Widgets Render · Widgets Refresh · Layout Saved.

## Verification results

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | PASS — clean |
| Type check | `pnpm typecheck` | PASS — 19/19 workspace packages (strict, noEmit) |
| Build | `pnpm build` | PASS — tsc + Vite production build (ECharts bundled) |
| Unit tests | `pnpm test` | PASS — 36 test tasks (package suites + integration); `@titan/core-dashboard-engine` adds 29 tests, `@titan/shell` adds 8 dashboard tests |
| Integration | `vitest -c vitest.integration.config.ts` | PASS — 19/19 (14 previous + 5 new: template application into SQLite, restart layout durability, idempotent default dashboard, JSON export, delete cascade) |
| E2E | `pnpm e2e` | PASS — 19/19 Playwright specs (3 new dashboard specs; 16 previous specs still green) |
| Coverage | `vitest run --coverage` (core-dashboard-engine) | **93.9% statements / 94.4% functions** (007 §40 requires 90%+) |
| Rust workspace | `cargo check --workspace` | unchanged this phase; compile-verification in CI (no Rust surface touched) |

### Acceptance evidence (016 Phase 6 criteria)

- **Widgets Render** — the `titan.dashboard` app opens from the sidebar
  Dashboard entry (enabled, no phase badge), the command palette ("Open
  Dashboard") and the App Catalog. First boot applies the System
  Operations template: the CPU, RAM and Disk widget cards render on the
  12-column grid, each with its Apache ECharts chart (SVG renderer) and
  its live value pulled from the monitoring pipeline (e2e "renders the
  System Operations dashboard with CPU, RAM and Disk widgets").
- **Widgets Refresh** — every widget card carries its refresh counter;
  the e2e reads it twice 2.5 s apart and proves the realtime policy keeps
  ticking off the monitoring stream (011 §§26-27). Interval policies
  ('1s'/'5s'/'30s') tick on timers and 'manual' only on demand —
  unit-proven with fake timers and e2e-asserted through the manual
  refresh button.
- **Layout Saved** — layout mutations (resize, remove, add) persist
  through the DashboardStore swap point into migration 0005 and survive
  a full page reload: the e2e narrows the disk widget (12 → 9 → 6
  columns), removes it, reloads (still absent, arrangement intact),
  re-adds it through the picker and reloads again (still present). The
  integration suite proves the same durability on real database files
  across a client restart (resize + refresh-policy change survive).

## Files created

**New core package `@titan/core-dashboard-engine` (core/dashboard-engine/):**
`src/errors.ts` (7-class error taxonomy) · `registry.ts` (WidgetRegistry, validated descriptors) · `layout.ts` (LayoutEngine: 12-column placement/move/swap/resize/normalize over immutable documents) · `runtime.ts` (WidgetRuntime: lifecycle §18 + refresh scheduling §27 + latency stats §38) · `store.ts` (DashboardStore port + InMemoryDashboardStore) · `templates.ts` (System Operations template §23) · `manager.ts` (DashboardManager: CRUD, template instantiation, layout persistence, JSON export §32, event stream §30) · `src/index.ts` + tests: `registry.test.ts` · `layout.test.ts` · `runtime.test.ts` · `manager.test.ts`

**Persistence (Phase 6 adapter over the Phase 3 migration 0005):**
`infrastructure/database/src/adapters/dashboard-store.ts` (SqliteDashboardStore — the swap point)

**Shell integration (apps/shell/src/):**
`services/dashboard-service.ts` (system widget registration, manager/runtime wiring, monitoring stream feed, fail-safe boot) · `stores/dashboard-store.ts` (dashboard list, active dashboard, runtime snapshots, widget catalog) · `components/dashboard/EChartWidget.tsx` (Apache ECharts binding: SVG renderer, theme from CSS custom properties, ResizeObserver, dispose) · `components/dashboard/monitoring-widgets.tsx` (CPU/RAM/Disk widget bodies with policy-gated data pulls) · `views/DashboardView.tsx` (the Dashboard app) · `__tests__/dashboard.test.tsx`

**Tests:** `tests/integration/dashboards.test.ts` · `tests/e2e/dashboard.spec.ts`

## Files modified

- `packages/types/src/dashboard.ts` (NEW: widget/refresh/layout/template contracts + runtime stats) + `events.ts` (+6 dashboard events with priorities) + `index.ts`
- `packages/validation/src/dashboard.ts` (NEW: descriptor/layout/template/widget-config schemas) + `index.ts`
- `infrastructure/database/src/index.ts` (export the adapter)
- `apps/shell/src/services/database-service.ts` (+DashboardRepository + dashboardStore in ShellDatabase)
- `apps/shell/src/services/sdk-modules.ts` (+createDashboardModule, registered as `dashboards`)
- `apps/shell/src/services/plugin-service.ts` (sandbox exposes the permission-gated dashboard module)
- `apps/shell/src/services/command-service.ts` (+`app:open-dashboard`)
- `apps/shell/src/bootstrap/startup-service.ts` (+Stage 8 dashboards, fail-safe notification)
- `packages/state/src/shell-store.ts` (+`dashboards` boot stage) · `apps/shell/src/layouts/BootSplash.tsx` (stage label)
- `apps/shell/src/host/system-apps.tsx` (+`titan.dashboard`) · `components/sidebar/Sidebar.tsx` (Dashboard nav enabled; Benchmarks badge corrected to P12) · `components/dock/Dock.tsx` + `views/AppCatalogView.tsx` (+layout-dashboard icon; roadmap badges updated) · `views/WelcomeView.tsx` (copy)
- `apps/shell/package.json` (+echarts, +@titan/core-dashboard-engine) · root `package.json` (+core-dashboard-engine for integration tests) · `apps/shell/src/test/harness.tsx` (dashboard teardown) · `__tests__/shell-components.test.tsx` (Dashboard nav opens the app; multi-digit phase badges)
- `packages/sdk` — `TitanDashboardModule` + `TitanAPI.dashboards`; `dashboards` removed from FUTURE_MODULES (benchmarks corrected to 12)
- Docs: `README.md`, `docs/ARCHITECTURE.md`, `database/migrations/README.md` (migration map wording)

## Architecture decisions (within the lock)

1. **DashboardStore is the swap point** — core/dashboard-engine defines
   the persistence port; infrastructure ships `SqliteDashboardStore`
   over the Phase 3 migration 0005 tables (`dashboards` with the JSON
   layout document + `dashboard_widgets` per placed widget), through
   structural typing — infrastructure never imports core, mirroring
   SessionStorage (P3), PluginStore (P4) and MetricStore (P5). The
   shell falls back to `InMemoryDashboardStore` when the database
   cannot open.
2. **Pure layout engine, persistent truth** — the LayoutEngine is a set
   of pure functions over immutable layout documents (§20); the manager
   rebuilds and persists the document after every mutation, so the
   `dashboards.layout` JSON column always mirrors the widget rows. A
   corrupt document is discarded with a warning and rebuilt from rows —
   hand-edited state never bricks the dashboard.
3. **The runtime owns scheduling, the shell owns data** — the
   WidgetRuntime implements the lifecycle state machine (§18) and the
   refresh policies (§27): realtime widgets tick on monitoring events
   (CPU/RAM/DISK/PROCESS_UPDATED from the Phase 5 pipeline, §12), the
   interval policies on timers, manual only on demand. Tick handlers
   re-pull widget data policy-gated (a 'manual' widget freezes its
   reading), and every tick reports handling latency (§38).
4. **Charts render through Apache ECharts exactly per the stack law** —
   one tree-shaken `echarts/core` instance per widget card (line/bar,
   SVG renderer — renderable in every runtime the shell boots in),
   themed from the shell's CSS custom properties (§37), resized with
   its card and disposed on unmount. The chart binding degrades
   honestly: if the chart runtime fails, the card still renders its
   live numbers and text.
5. **Events are the only cross-module channel** — the manager publishes
   the §30 catalog (DASHBOARD_CREATED/UPDATED, WIDGET_CREATED/UPDATED,
   LAYOUT_CHANGED, DASHBOARD_EXPORTED) on the shared bus; the runtime
   never publishes, the shell subscribes. The monitoring stream feeds
   realtime widgets through bus subscriptions, not direct calls (§26).
6. **Honest template scope** — the System Operations template (§23) is
   the only built-in template: the CPU/RAM/Disk widget set the 016
   roadmap defines for Phase 6. The other template categories (Project
   Management, Agent Operations, Development, Research, Productivity,
   Benchmarking) arrive with the phases that own their data sources
   (016: memory, projects, agents, benchmarks), so no template ships
   with dead widgets.
7. **Benchmarks re-badged to Phase 12** — the sidebar/SDK had carried
   "Benchmarks P6" from Phase 1 scaffolding, but the 016 Phase 6
   definition is the dashboard platform and the benchmark engine (009
   §31) was explicitly deferred; the honest phase marker is production
   hardening (P12). No functional change — it was never enabled.

## Definition-of-done checklist (016 Phase 6)

- ✅ Widget runtime operational (lifecycle, refresh scheduling, stats)
- ✅ Widget registry operational (validated descriptors, system library)
- ✅ Layout engine operational (12-column placement, move, swap, resize)
- ✅ Charts operational (Apache ECharts, themed, per-widget instances)
- ✅ Metrics cards operational (CPU/RAM/Disk live values)
- ✅ Widgets Render (e2e-verified)
- ✅ Widgets Refresh (realtime + interval + manual policies, e2e + unit)
- ✅ Layout Saved (e2e across reloads; integration across restarts)

## Known notes

- Export ships the JSON format (§32); PDF/PNG/CSV/HTML exports are
  scoped to their owning phases, as is the sharing/marketplace layer
  (§33).
- Dashboards are global in this phase; 011 §22 scopes layouts per
  workspace — the `dashboards` table has no workspace column (frozen
  migration 0005), so workspace-scoped dashboards need a follow-up
  migration in a later phase rather than a silent schema change.
- Query-engine aggregations (§25: time ranges, rollups), pin/group
  widget operations (§21) and the command centre mode (§36) are scoped
  to their owning phases; drag-to-swap, resize and move ship now.
- The widget catalog is registered by the shell service; plugins will
  register their own widget types through the SDK in a later phase
  (marketplace signing decides that surface, 015 §17).

## Remaining work (by phase, per the 016 roadmap)

- Phase 7 — Productivity apps: Notepad (Monaco, autosave, FTS5 search)
  and Sticky Notes on the Phase 3 repositories.
- Phase 8-12 — Memory engine (Qdrant), project engine, agents,
  marketplace, production hardening (benchmarks included).

NEXT RECOMMENDED PHASE: Phase 7 — Productivity Applications
