# TitanOS — Phase 4 Completion Report

**Phase:** 4 — Plugin Framework (016-MVP-Implementation-Roadmap)
**Date:** 2026-12-06
**Governing specs:** 003-Plugin-SDK-Spec (authority for this phase), 004-Database-Spec (plugin tables), 007-Database-Migrations-and-Repository-Layer-Spec (migration 0006), 008-Core-Shell-Spec (boot sequence), 015-Bootstrap-Generation-Spec (plugin trust levels)

## Scope delivered (Phase 4 definition)

Generate: Plugin Loader · Plugin Registry · Manifest Validation · Permission System · Sandbox Runtime.
Acceptance: Install Plugin · Load Plugin · Unload Plugin.
Verification: Example Plugin Loads.

## Verification results

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | PASS — clean |
| Type check | `pnpm typecheck` | PASS — 17/17 workspace packages (strict, noEmit) |
| Build | `pnpm build` | PASS — tsc + Vite production build; plugin manifest + view verified in the emitted bundle |
| Unit tests | `pnpm test` | PASS — 32 test tasks (package suites + integration), all green; `@titan/core-plugin-manager` adds 36 tests |
| Integration | `vitest -c vitest.integration.config.ts` | PASS — 11/11 (7 Phase 3 acceptance + 4 new: restart durability of records/grants/metrics, disabled-across-restart, uninstall cascade, fail-closed revocation) |
| E2E | `pnpm e2e` | PASS — 12/12 Playwright specs (4 new plugin specs, 8 previous specs still green) |
| Coverage | `vitest run --coverage` (core-plugin-manager) | **93.45% statements / 87.85% functions** (007 §40 requires 90%+ statements) |
| Rust workspace | `cargo test -p plugin-runtime` | `sandbox.rs` written with embedded tests; compile-verification in CI (no Rust toolchain in this sandbox — same posture as Phases 2-3) |

### Acceptance evidence (016 Phase 4 criteria)

- **Install Plugin**: the Plugins app installs bundled plugins on demand
  (`tests/e2e/plugins.spec.ts` "unload removes the plugin app; install
  brings it back"); install validates the manifest, enforces the semver
  compatibility gate, registers the record, grants declared permissions
  and persists to the `plugins` table (unit-tested in
  `core/plugin-manager/src/loader.test.ts`, integration-tested in
  `tests/integration/plugins.test.ts`).
- **Load Plugin**: boot installs and activates every enabled bundled
  plugin; loading resolves dependencies topologically, creates the
  sandbox, runs `onLoad`/`onActivate` guarded and registers the plugin's
  app into the shared AppRegistry (e2e "loads the bundled example plugin
  at boot" + unit tests for the full state path).
- **Unload Plugin**: unload deactivates, runs `onUnload`, disposes the
  sandbox (releasing owned event-bus subscriptions), unregisters the app
  and closes its open windows; the record lands in `unloaded` and
  re-installs cleanly (e2e round-trip + unit tests).
- **Example Plugin Loads**: `plugins/hello-titan/` ships in the
  production bundle; the e2e suite proves it appears in the Plugins
  manager (active, official, `notes.read` grant, live sandbox metrics),
  registers "Hello Titan" in the App Catalog and renders its view
  through the dynamic view registry.

## Files created

**New core package `@titan/core-plugin-manager` (core/plugin-manager/):**
`src/errors.ts` (13-class error taxonomy) · `lifecycle.ts` (003 §9 transition table) · `manifest.ts` (Zod validation, semver gate, trust levels) · `permissions.ts` (PermissionSystem) · `registry.ts` (PluginRegistry) · `sandbox.ts` (SandboxRuntime + SandboxMeter) · `store.ts` (PluginStore port + InMemoryPluginStore) · `loader.ts` (PluginLoader + entry contract + dependency resolution) · `src/index.ts` + tests: `manifest.test.ts` · `registry.test.ts` (incl. lifecycle) · `permissions.test.ts` · `sandbox.test.ts` · `loader.test.ts`

**Persistence (Phase 4 extension of 007):**
`database/migrations/0006_plugins.sql` + `0006_plugins.down.sql` (plugins, plugin_permissions, plugin_metrics) · `infrastructure/database/src/repositories/plugin_repository.ts` · `src/adapters/plugin-store.ts` (SqlitePluginStore — the swap point implementation) · `src/repositories/plugin_repository.test.ts`

**Shell integration (apps/shell/src/):**
`services/plugin-service.ts` (bundled discovery, boot reconciliation, metered events facade, app/view registration) · `services/sdk-modules.ts` (module factories shared with the sandbox + full `TitanAPI.plugins` manager surface) · `host/view-registry.ts` (dynamic `plugin://<id>` views) · `views/PluginsView.tsx` (plugin manager UI) · `__tests__/plugin-framework.test.tsx`

**Example plugin:** `plugins/hello-titan/` — `manifest.json` · `src/main.tsx` (definePlugin entry with app metadata, React view, lifecycle hooks) · `README.md`

**SDK:** `packages/sdk/src/plugin-authoring.ts` (definePlugin, PluginContext, TitanPluginModule) + extended `TitanPluginsModule` (list/get/install/load/unload/enable/disable/uninstall/sources) with summaries

**Rust (desktop sandbox policy):** `src-tauri/crates/plugin-runtime/src/sandbox.rs` (ResourceLimits, PluginSandbox: permission gate, subscription cap, counters) + re-exports in `lib.rs`

**Tests:** `tests/integration/plugins.test.ts` · `tests/e2e/plugins.spec.ts`

## Files modified

- `packages/types/src/plugin.ts` (+`PluginRuntimeMetrics`, `EMPTY_PLUGIN_METRICS`, `PluginTrustLevel`), `events.ts` (+`PLUGIN_UNLOADED`, `PLUGIN_PERMISSION_DENIED` + priorities)
- `packages/state/src/shell-store.ts` — `plugins` boot stage; `plugin-store.ts` unchanged (the Phase 4 manager extends it through the service layer)
- `infrastructure/database/src/migrations/registry.ts` (0006 bundled), `src/index.ts` (exports)
- `apps/shell/src/bootstrap/startup-service.ts` — plugins boot stage (008 §3: Initialize Plugin Registry) with fail-safe notification
- `apps/shell/src/host/AppHost.tsx` (dynamic view resolution), `system-apps.tsx` (+`titan.plugins`), `components/dock/Dock.tsx` + `views/AppCatalogView.tsx` (plugin icons, `data-app-id`), `services/database-service.ts` (+plugins repository/store), `stores/layout-store.ts` (dock pin), `layouts/BootSplash.tsx` (stage label), `test/harness.tsx` (plugin teardown + async reset)
- `src-tauri/crates/plugin-runtime/src/lib.rs` (sandbox module wiring)
- Docs: `README.md`, `docs/ARCHITECTURE.md`, `database/migrations/README.md`, `plugins/README.md`

## Architecture decisions (within the lock)

1. **PluginStore is the swap point** — core/plugin-manager defines the
   persistence port (records + grants + metrics); infrastructure ships
   `SqlitePluginStore` over migration 0006 through structural typing —
   infrastructure never imports core, mirroring Phase 3's
   `SessionStorage`/`SqliteSessionStorage`. The shell falls back to
   `InMemoryPluginStore` when the database cannot open (boot never bricks).
2. **Sandbox = policy boundary + metering, not process isolation** —
   the web runtime cannot run plugin code in a separate process, so
   `SandboxRuntime` enforces the spec at the TitanAPI facade: a Proxy
   hands each plugin a gated API (module → required permission map),
   hooks run through `runGuarded` (a crashing plugin is marked `failed`,
   never the shell), event-bus usage is metered (subscription cap =
   `maxConnections`, publish counter) and metrics snapshot into
   `plugin_metrics`. The desktop runtime adds the Rust `plugin-runtime`
   `PluginSandbox` (permission set + resource limits) for process-level
   enforcement. This is honestly scoped: `window.TitanAPI` remains
   reachable from devtools; marketplace signing (015 §17) hardens this in
   Phase 11.
3. **Manifests are untrusted input** — bundled manifests are imported as
   `?raw` strings and re-parsed through the strict Zod schema at every
   install/discovery, so nothing from a plugin directory reaches the
   loader unvalidated (007 §36 spirit).
4. **Plugin apps use the same registry as system apps** — the loader
   builds a `RegisteredApp` from manifest + module descriptor and
   registers through `AppRegistry`; views resolve through a dynamic
   `plugin://<id>` registry that `AppHost` consults after the static
   system map. Unregistering closes open windows and tabs (003 §34).
5. **Boot reconciliation respects persisted decisions** — a plugin
   persisted with `enabled=false` re-registers as `disabled` and is not
   loaded; enabled plugins reinstall their runtime state from `installed`
   through the normal load path (verified end-to-end across reloads).
6. **One bundled source today, marketplace later** — `PluginSource` is
   a port; `bundled` (Vite `import.meta.glob` over `plugins/*/`) is its
   first implementation. The Phase 11 marketplace adds signed sources
   with explicit permission review (015 §19) replacing the current
   install-time auto-grant policy.

## Definition-of-done checklist (016 Phase 4)

- ✅ Plugin Loader operational (discover, validate, install, load, unload, uninstall)
- ✅ Plugin Registry operational (records, legal state machine, listeners)
- ✅ Manifest Validation operational (strict schema + semver compatibility + trust classification)
- ✅ Permission System operational (catalog, install-time grants, assert/deny, revocation, PLUGIN_PERMISSION_DENIED)
- ✅ Sandbox Runtime operational (gated API facade, guarded hooks, metered events, resource caps, metrics)
- ✅ Install Plugin / Load Plugin / Unload Plugin verified at three levels (unit, integration on real files, e2e in Chromium)
- ✅ Example Plugin Loads (bundled in the production build, registered, rendered)

## Known notes

- Install-time permission review auto-grants declared permissions; the
  explicit user-approval flow (015 §19-20) and plugin trust signatures
  arrive with the Phase 11 marketplace. The denial path (undeclared or
  revoked permission) already fails closed and is unit- and
  sandbox-tested.
- `maxMemoryMb` / `maxCpuPercent` / `maxStorageMb` limits are enforced
  desktop-side by the Rust `PluginSandbox`; the web runtime meters what
  it can observe (subscriptions, publishes, invocations, errors, response
  time) and records `memory_usage`/`cpu_usage` as NULL until a provider
  exists.
- Plugin metrics persist on load, teardown and every lifecycle
  operation; there is no periodic sampler yet (monitoring platform,
  Phase 5, will drive continuous sampling).
- The e2e helper focuses existing tabs instead of opening duplicates —
  the catalog's Open button always opens a new tab (002 behavior), so
  tests route through tabs when one is already open.

## Remaining work (by phase, per the 016 roadmap)

- Phase 5 — Monitoring platform: sysinfo collectors (`monitoring-core`),
  metric streams into `system_metrics`/`process_metrics`; the status-bar
  slots already bind to the events, and plugin metrics can join the
  same pipeline.
- Phase 6–7 — Dashboards and productivity apps (Notepad/Sticky Notes)
  built as plugins on this framework over the Phase 3 repositories.
- Phase 8–12 — Memory engine (Qdrant + `memories`), project engine,
  agents (AI plugin category), marketplace (signed sources, explicit
  permission review), production hardening.

NEXT RECOMMENDED PHASE: Phase 5 — Monitoring Platform
