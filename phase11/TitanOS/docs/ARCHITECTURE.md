# TitanOS Architecture — Implemented Layers (Phases 0–6)

This document describes what is **implemented today** and how it maps to the frozen
specifications (001–016). The governing execution plan is `016-MVP-Implementation-Roadmap`.

## Layer map

```
apps/shell (React 19 + Vite + Tailwind/ShadCN tokens)
   │  App → TitanShell (providers) → ShellLayout
   │  TitleBar · Sidebar · WorkspaceArea · Dock · StatusBar
   │  CommandPalette · GlobalSearch · NotificationCenter
   │  WindowFrame (floating) · TabBar · PanelRenderer (splits)
   │  DashboardView (widgets · ECharts) · SystemMonitorView
   ▼
core/* (platform foundations, no app business logic)
   shell/ShellRuntime · event-bus runtime · app-host registry+lifecycle
   plugin-manager (loader · registry · permissions · sandbox runtime)
   monitoring-engine (collectors · sampling loop · health · history)
   dashboard-engine (widget registry · layout · runtime · manager · templates)
   workspace-engine (sessions) · command-palette · search-engine · notification-center
   ▼
packages/* (contracts + stores + UI kit)
   @titan/types ← @titan/events ← @titan/state ← @titan/sdk
   @titan/logging · @titan/validation (Zod) · @titan/ui (shadcn-style)
   ▼
infrastructure/database (@titan/infrastructure-database)
   SqlDriver port · node:sqlite driver (WAL) · SQLite WASM driver (FTS5)
   MigrationRunner (checksum-tracked) · DatabaseClient (transactions, images)
   repositories: user · workspace · note · sticky-note · dashboard
   AES-256-GCM cipher · health checks · backup service
   ▼
src-tauri (Rust workspace)
   TitanOS host (Tauri 2 window) + crates: event-core, workspace-core,
   database-core, monitoring-core, plugin-runtime
```

## Boot sequence (008 §3, adapted to Phase 2 web runtime)

```
bootShell()
  → ShellRuntime.start()                    [SYSTEM_STARTING]
  → detect runtime (web | desktop via __TAURI_INTERNALS__)
  → getShellDatabase()                      [SQLite opens; migrations run]
      → DatabaseClient.open: image import → migrations → cipher init
      → DATABASE_MIGRATED / DATABASE_HEALTH events on the bus
      → SessionStorage swap: engine uses workspace_sessions (SQLite)
      → settings persist swap: zustand storage → encrypted settings table
      → workspace registry hydrate: SQLite → store (localStorage → SQLite upgrade)
  → settings rehydrated (zustand persist → SQLite, localStorage fallback)
  → initEventBus() + bindStateEventBus()    [stores publish through the bus]
  → registerSdkModules() + installTitanAPIGlobal()  → window.TitanAPI
  → registerSystemApps(appRegistry) + commands + search providers
  → initPluginService()                    [Phase 4: plugin framework]
      → discover bundled plugins (plugins/*/manifest.json + entry)
      → reconcile with persisted plugin store (plugins table, migration 0006)
      → install → validate manifest → grant permissions → load + activate
      → plugin apps register into appRegistry + dynamic view registry
  → initMonitoringService()                [Phase 5: monitoring platform]
      → collector for the runtime (sysinfo via Tauri IPC | browser-observable)
      → MonitoringEngine: 1 s sampling → validation → events → history
      → status-bar CPU/RAM slots light up; System Monitor goes live
  → initDashboardService()                 [Phase 6: dashboard platform]
      → WidgetRegistry receives metrics.cpu / metrics.ram / metrics.disk
      → DashboardManager over SqliteDashboardStore (migration 0005):
        first boot applies the System Operations template; returning
        sessions restore the persisted dashboard + widget layout
      → WidgetRuntime starts (refresh policies); monitoring events tick
        realtime widgets; the Dashboard app renders through ECharts
  → initNotesService() + initStickyNotesService()   [Phase 7: productivity]
      → NotesPort / StickyNotesPort resolve over the Phase 3
        repositories (SqliteNotesPort, SqliteStickyNotesPort);
        in-memory ports when the database cannot open
      → note list + sticky board preload into their stores so the
        Notepad and Sticky Notes apps open instantly
  → initMemoryService()                    [Phase 8: memory engine]
      → MemoryDataPort over the Phase 8 MemoryRepository (migration 0008)
      → MemoryVectorStore: QdrantVectorStore when QDRANT_URL is set
        (collection handshake; failure degrades to the SQLite store),
        SqliteMemoryVectorStore otherwise (vectors on the memories rows)
      → MemoryEngine.init() (embedding dimensionality) + NOTE_UPDATED
        capture wiring; memory list + engine stats preload the store
  → workspaceEngine.ensureDefaultWorkspace()
  → workspaceEngine.restoreSession()        [SYSTEM_RECOVERY]
  → layoutService.init() (autosave wiring)
  → ShellRuntime.markReady() + shellStore.markReady()   [SYSTEM_READY]
```

The database stage fails safe: if SQLite cannot open, the shell continues
with the Phase 2 localStorage storages and surfaces a warning
notification; the boot never bricks on persistence.

Every stage is mirrored on `shellStore.bootStage` and rendered by `BootSplash` when
`initialized === false`.

## Event flow (005)

All store mutations publish canonical `TitanEvent` envelopes through the shared
`EventBus` singleton (`core/event-bus`). The bus keeps a 500-event replay ring,
routes subscribers in priority order (critical → low) and captures subscriber
failures on a dead-letter queue. The SDK's `events` module and `useEventSubscription`
hook give apps type-safe access without importing the runtime.

The status bar binds to `CPU_UPDATED` / `RAM_UPDATED` through the Phase 5
monitoring pipeline (below); the slots light up as soon as the engine starts
streaming.

## Window management (008 §§12–14)

- Pure, immutable panel-tree ops live in `@titan/state/window-layout.ts`
  (open/close/activate/reorder/move tabs, split with optional tab move,
  collapse-empty-splits, size persistence) — 17 unit tests.
- `windowStore` composes those ops and publishes lifecycle events
  (`APP_OPENED`, `APP_CLOSED`, `WINDOW_CREATED/DESTROYED/FOCUSED`, `LAYOUT_UPDATED`).
- `PanelRenderer` maps splits onto `react-resizable-panels`; ratios persist via
  `setPaneSizes`. `WindowFrame` renders floating windows with clamped drag/resize,
  pin, maximize and z-ordering.

## Session persistence and crash recovery (008 §§18, 26)

`WorkspaceEngine` (core/workspace-engine) serializes the panel tree + floating
windows + focused pane per workspace, validated by Zod on restore
(`workspaceSessionSchema`); corrupted sessions are discarded with a warning and
a fresh layout — the shell never crashes on bad state. `LayoutService`
debounces saves on every windowStore mutation and flushes on `beforeunload`.
Switching workspaces saves the outgoing session and restores the incoming one.

**Phase 3 swap (delivered):** the `SessionStorage` interface is implemented by
`SqliteSessionStorage` (infrastructure/database), persisting sessions to the
`workspace_sessions` table with derived `opened_apps`/`active_tabs` summaries.
The engine contract never changed — only the implementation behind it. The
SQLite WASM database image persists through IndexedDB (`IndexedDbImageStore`),
so sessions survive reloads and restarts in the web runtime. Workspaces
themselves hydrate from `workspaces` on boot and write through on
WORKSPACE_CREATED/RENAMED/DELETED bus events; first run migrates
localStorage-era workspaces into SQLite.

## TitanAPI gateway (003 §17, 015 §16)

`@titan/sdk` exposes the gateway (`window.TitanAPI`) with modules registered at
boot: `events`, `notifications`, `workspaces`, `plugins`, `monitoring`,
`dashboards`, `notes`, `memory`, `shell`, `logging`.
Domains scheduled for later phases (projects P9, benchmarks P12, …)
throw `TitanModuleUnavailableError` with the scheduled phase — the gateway never
serves placeholder data. The `plugins` module gained the Phase 4 manager
surface (list/get/install/load/unload/enable/disable/uninstall/sources);
`memory` ships the Phase 8 engine surface (010 §34: list/get/create/update/
remove/search/link/graph/reflect/stats), gated on `memory.read` in the
sandbox.

## Plugin framework (Phase 4, 003-Plugin-SDK-Spec)

Every app, widget, agent and dashboard extension is a plugin. The framework
lives in `core/plugin-manager` (`@titan/core-plugin-manager`) and follows the
lifecycle Discover → Validate → Register → Load → Activate → (Run) →
Deactivate → Unload (003 §8):

- **Plugin loader** — validates raw manifest JSON through the strict Zod
  schema, enforces the `minTitanVersion` semver gate (003 §23), resolves
  dependencies topologically (cycle + missing detection, 003 §24), imports
  the entry module and drives install/load/unload with persisted state.
- **Plugin registry** — `InstalledPlugin` records with the legal state
  machine (installed → loaded → active ⇄ disabled, failed → unloaded, 003 §9).
- **Permission system** — grants per plugin against the 13-permission
  catalog (003 §16); install-time review grants declared permissions (the
  Phase 11 marketplace replaces this with explicit user review); revocation
  fails closed.
- **Sandbox runtime** — every plugin receives a gated TitanAPI facade:
  module access is permission-checked (`notes` → `notes.read`, `monitoring` →
  `monitoring.read`, …), lifecycle hooks run through `runGuarded` so a
  crashing plugin is marked `failed` without taking the shell down (003 §30),
  event-bus subscriptions are capped and publishes counted (003 §25), and
  metrics snapshots persist to `plugin_metrics`.
- **PluginStore swap point** — core defines the persistence port;
  `SqlitePluginStore` (infrastructure/database) implements it over the
  `plugins` / `plugin_permissions` / `plugin_metrics` tables (migration
  0006), the same structural-typing pattern as Phase 3's SessionStorage.

The shell's `plugin-service` wires the framework: bundled discovery via
`import.meta.glob` over `plugins/*/` (manifest `?raw` + lazy entry import),
boot-time reconciliation with persisted state (disabled plugins stay
disabled across restarts), app registration into the **same AppRegistry**
the system apps use (003 §34 no privileged access) and a dynamic view
registry (`plugin://<id>` entries) so `AppHost` renders plugin views.

First-party example: `plugins/hello-titan/` — the 016 verification artifact
("Example Plugin Loads") — manifest, React view, lifecycle hooks and a
granted `notes.read` permission. The Plugins app (`titan.plugins`) is the
manager surface: install/load/unload/enable/disable/uninstall plus live
sandbox metrics. The desktop runtime adds `plugin-runtime` Rust sandbox
policy (permission set + resource limits, `PluginSandbox`).

Cross-plugin communication flows through the event bus only (003 §21);
the metered events facade enforces per-plugin subscription caps.

## Monitoring platform (Phase 5, 009 spec)

`@titan/core-monitoring-engine` runs the pipeline Collector → Validation →
History → Event stream → Storage (009 §22) with a 1-second sampling loop
(§7). Two honest collectors implement the `MetricCollector` port:

- **Desktop** (`monitoring-core` Rust crate, sysinfo): real CPU total +
  per-core + load averages, memory + swap, mounted volumes and top
  processes, exposed to the shell through the `monitoring_collect` Tauri
  command.
- **Web runtime**: what the browser genuinely observes - main-thread
  congestion (event-loop heartbeat probe) as the CPU proxy, the JS heap
  (`performance.memory`), the origin storage quota/usage
  (`navigator.storage.estimate()` - where the SQLite image lives), app
  request traffic (resource timing) and open applications as processes.
  Unmeasurable values are null and simply omitted from the stream -
  never simulated.

Every sample passes the strict Zod `monitoringSampleSchema` before it
reaches the history ring (300 samples), the event bus (canonical
`CPU_UPDATED` / `RAM_UPDATED` / `DISK_UPDATED` / `PROCESS_UPDATED` payloads
the status bar has bound since Phase 2) or the `MetricSink` swap point -
`SqliteMetricStore` persists every 10th sample to `system_metrics` +
`process_metrics` (migration 0007) with the 30-day raw retention prune
(§26). Collector failures are isolated: a broken tick is counted and
skipped, the loop never stops.

The **System Monitor** app (`titan.monitor`) renders the health score
(0-100, weighted CPU 40% / memory 40% / disk 20%, §33), live CPU/memory
cards with SVG sparklines, disk bars, network + event-bus stats, the
process table and the weighted health factors. `TitanAPI.monitoring`
exposes read-only stream access; plugins reach it through the sandbox
gated by `monitoring.read` (§38).

## Dashboard platform (Phase 6, 011 spec)

`@titan/core-dashboard-engine` implements the visual intelligence layer
(011 §4): **WidgetRegistry** (validated descriptors), **LayoutEngine**
(pure functions over immutable 12-column layout documents - placement,
move, swap, resize, overlap resolution, §20-21), **WidgetRuntime** (the
lifecycle state machine §18 - created → initialized → active → destroyed
- plus per-widget refresh scheduling §27: 'realtime' ticks on streamed
data events, '1s'/'5s'/'30s' on interval timers, 'manual' on demand, with
refresh counters and latency tracking §38), **DashboardManager** (CRUD,
template instantiation §23, JSON export §32, the dashboard event stream
§30) and the **DashboardStore port** - the swap point `SqliteDashboardStore`
implements over the `dashboards` + `dashboard_widgets` tables (migration
0005, structural typing, infrastructure below core - the same pattern as
SessionStorage/PluginStore/MetricStore).

The shell's `dashboard-service` registers the system widget library
(`metrics.cpu`, `metrics.ram`, `metrics.disk` - the 016 Phase 6 widget set,
data source: the Phase 5 monitoring pipeline, §12), wires the manager over
SQLite (in-memory fallback when the database is unavailable), applies the
System Operations template on first boot, starts the runtime and feeds it
the monitoring events (§26). The **Dashboard app** (`titan.dashboard`)
renders the widget grid with Apache ECharts (§11 - line/bar charts through
the SVG renderer, themed from the shell's CSS custom properties §37),
add/remove/narrow/widen/drag-to-swap controls, per-widget refresh policy
switches, manual refresh, dashboard switching/creation and JSON export.
`TitanAPI.dashboards` exposes list/get/active/widget types/templates/
snapshots plus create/applyTemplate/addWidget/removeWidget/export; plugin
access is gated by `dashboard.create` (§31 spirit).

## Testing strategy

- Unit: colocated `*.test.ts(x)` per package; jsdom for React components,
  node for logic; `@testing-library/react` + `user-event` for interactions.
- Integration: boot sequence, session restore, workspace switching (apps/shell `__tests__`);
  workspace-level Phase 3 acceptance in `tests/integration` (fresh install,
  delete-and-recreate, rollback, registry/disk parity) over real database files.
- E2E: Playwright boots the dev server; twenty-three specs cover launch, palette,
  dock launch, global search, reload persistence, database health visibility,
  SQLite session persistence, database recreation after deletion, the plugin
  framework, live monitoring, the Phase 6 dashboard acceptance (widgets
  render, widgets refresh, layout saved across reloads) and the Phase 7
  productivity acceptance (Monaco editing with autosave + reload persistence,
  FTS5 note search, save-now/delete, the sticky board with pin, colour, drag
  geometry and restart durability).
- Rust: each crate carries `#[cfg(test)]` suites; CI (`verify-rust` job) runs
  `cargo check --workspace && cargo test --workspace` on Linux with Tauri deps.

## Persistence layer (Phase 3, 004 + 007)

`@titan/infrastructure-database` (infrastructure/database) is the only module
that executes SQL. Layering is strict: App → Service → Repository → Database
(007 §2); the shell reaches it through `database-service`, which owns the
client lifecycle, health checks and events.

- **Drivers** behind the `SqlDriver` port: `node:sqlite` (real file-backed
  SQLite, WAL — tests + desktop host) and the official SQLite WASM build
  (FTS5, browser/webview; the database image is exported and persisted to
  IndexedDB after every committed transaction). Desktop file-level SQLCipher
  lives in `src-tauri/crates/database-core` (rusqlite + bundled-sqlcipher;
  compile-verified in CI).
- **Migrations** (database/migrations, bundled through Vite `?raw`):
  0001_core (users, settings, system_metadata, schema_migrations),
  0002_workspaces (workspaces, workspace_sessions), 0003_notes (notes,
  note_versions, note_attachments, notes_fts FTS5 + sync triggers),
  0004_sticky_notes, 0005_dashboard, 0006_plugins (plugins,
  plugin_permissions, plugin_metrics — Phase 4) — each with a `.down.sql`
  rollback. The runner applies them sequentially in transactions, records
  FNV-1a checksums in schema_migrations and hard-fails on tampering.
- **Repositories** (007 §18–27): user (+encrypted settings), workspace
  (CRUD + layouts + sessions), note (versions, attachments, FTS5 search,
  soft delete + restore), sticky-note, dashboard (+widgets), plugin
  (records + grants + metrics, Phase 4). Zod schemas at every boundary,
  pagination capped at 100, audit records on every mutation.
- **Encryption** (004 §12): AES-256-GCM (WebCrypto) for settings values with
  an `enc:v1:` envelope; PBKDF2-SHA512 for passphrase-derived keys.
- **Health checks**: connection, schema, integrity, foreign keys, encryption
  roundtrip, write-path latency (50 ms target) and open time (250 ms target);
  published as `DATABASE_HEALTH` and rendered in the status bar.
- **Backups** (004 §11): image snapshots with 24 hourly / 30 daily / 12 monthly
  retention; critical-table write commits enqueue debounced automatic backups.

## Productivity applications (Phase 7, 016 roadmap)

Two first-party apps over the Phase 3 repositories, wired through the same
service layer every platform feature uses (App → Service → Repository →
Database, 007 §2).

- **Notepad** (`titan.notepad`): Monaco editing surface lazily loaded with
  its worker island (`monaco-loader` + `monaco-workers`: editor, JSON and
  HTML language workers as Vite worker chunks; in-project shims because
  monaco's package exports map does not resolve `?worker` queries). Titan
  light/dark themes registered from the shell design tokens; the editor
  follows the shell theme through the `dark` class. One-way value sync
  guards the cursor (the model is only written when the incoming value
  differs from what the editor emitted). If Monaco cannot load, a real
  textarea keeps editing, autosave and search working.
- **notes-store**: the reactive Notepad surface — note list, active note
  draft (title/content/format), save status (idle/dirty/saving/saved/error)
  and the 800 ms debounced autosave; switching notes flushes a dirty draft
  first (no lost keystrokes). All writes flow through the notes service,
  which publishes the 005 note event catalog (`NOTE_CREATED`,
  `NOTE_UPDATED`, `NOTE_DELETED`, `NOTE_VERSION_CREATED`) on the bus.
- **Sticky Notes** (`titan.sticky-notes`): free-form board with per-sticky
  desktop geometry — drag by header, corner-handle resize (pointer capture,
  in-card preview, persisted on release), six-colour palette, pin with
  pinned-first ordering, hard delete. Title/content commit on blur.
- **NotesPort / StickyNotesPort swap points**: SqliteNotesPort over the
  NoteRepository (FTS5 search, version snapshots, soft delete + restore)
  and SqliteStickyNotesPort over the StickyNoteRepository; in-memory ports
  when the database cannot open — the same degradation pattern as the
  SessionStorage, PluginStore, MetricStore and DashboardStore swap points.
- **TitanAPI.notes**: list/get/create/update/remove/restore/search/versions
  for plugins through the sandbox, gated on `notes.read` (003 §§16-18);
  `notes` left the FUTURE_MODULES map when Phase 7 shipped.
- **Global search**: the notes provider surfaces notes (Ctrl+K) and opens
  them inside the Notepad with the note selected.

## Memory engine (Phase 8, 010-Agentic-Memory-Engine-Spec)

The agentic memory system — TitanOS's differentiator — runs as pure domain
logic in `core/memory-engine` (`@titan/core-memory-engine`) over two swap
points declared in `@titan/types`:

- **MemoryDataPort**: storage boundary. `SqliteMemoryPort` (shell service)
  over the Phase 8 `MemoryRepository`; `InMemoryMemoryDataPort` when the
  database cannot open. Migration 0008 creates `memories` (scoring axes
  importance/confidence/stability 0-100, retention layers, tags,
  pinned/access tracking, embedding columns), `memory_links` (typed,
  weighted, unique directed edges), `memory_tags` and the `memories_fts`
  FTS5 index (trigger-synced like `notes_fts`). Soft delete doubles as the
  archive state behind `MEMORY_ARCHIVED` (010 §35).
- **MemoryVectorStore**: embedding store. `QdrantVectorStore` (010 §16:
  Qdrant REST over fetch — collection create with Cosine distance,
  deterministic-UUID point ids carrying the TitanId payload, vector
  search, point delete, timeouts, bearer auth) when `QDRANT_URL` /
  `VITE_QDRANT_URL` is configured; `SqliteMemoryVectorStore` (vectors
  persisted on the `memories` row, exact cosine ranking) otherwise, and
  as the automatic fallback when the Qdrant handshake fails. The engine
  never bricks on the vector store.
- **Embedding engine**: `FeatureHashEmbedder` — signed FNV-1a feature
  hashing over words + bigrams with sublinear tf and L2 normalization
  (256-d, model `feature-hash-256:v1`). Deterministic across browser,
  Node and the desktop host, so persisted vectors and tests stay stable;
  the `EmbeddingProvider` port is the swap point for a hosted model.
- **Engine pipeline**: capture (classify defaults → summary derivation →
  embed → store → index; near-duplicates corroborate instead of
  duplicating: single source 40 → multiple sources 80 → validated 100,
  010 §19), retrieval (KEYWORD/SEMANTIC/HYBRID/GRAPH with the §27
  ranking blend: similarity 55% · importance 20% · confidence 10% ·
  recency 10% · relationship strength 5%, plus §17 access-frequency
  recording), decay (retention-driven half-lives: WORKING 1d → SEMANTIC
  180d, damped by access frequency and stability; below 25 archives,
  pinned / critical / PROJECT standards never decay, §25), reflection
  (contradictions via CONTRADICTS edges, hub observations, category
  patterns, linking recommendations, §§22-24) and the context builder
  (compressed context packets trimmed to a token budget, §§28-29).
- **Capture sources** (010 §9): the Memory app, plugins through
  `TitanAPI.memory`, and the Notepad — `NOTE_UPDATED` upserts a
  source-keyed memory (`notepad:<noteId>`), the §11 trigger list's
  first shipped source.
- **Memory app** (`titan.memory`): library tab (search rail with
  KEYWORD/SEMANTIC/HYBRID/GRAPH switch, similarity + match-kind
  reporting, detail editor with category/retention/importance/pin/tags
  and the graph-links panel), knowledge-graph tab (deterministic SVG:
  category palette, CONTRADICTS dashed red, hubs grow with degree) and
  insights tab (reflection output, decay pass, engine telemetry).
- **Events** (010 §35): `MEMORY_CREATED` / `MEMORY_UPDATED` /
  `MEMORY_LINKED` / `MEMORY_ARCHIVED` / `INSIGHT_CREATED` /
  `REFLECTION_COMPLETED` on the shared bus; `memory` left the
  FUTURE_MODULES map when Phase 8 shipped.

## What is intentionally not here yet

Phase 9+ systems per the 016 roadmap: project engine, agents,
marketplace, production hardening. Notepad follow-ups
scoped to later phases: note folders (`folder_id` awaits a folders surface),
attachment storage UI (the repository supports attachments), note version
restore UI (versions are exposed through TitanAPI.notes and the service),
and sticky-note events (the 005 catalog defines none). Dashboard engine
follow-ups scoped to their owning phases: benchmark widgets + the benchmark
engine, memory/project/agent widgets (Phases 8-10), PDF/PNG/CSV/HTML export
formats (JSON ships), workspace-scoped dashboards, query-engine aggregations
and the command
centre mode (011 §§25, 33, 36). Plugin process isolation remains a web
sandbox policy boundary at the TitanAPI facade; the Rust `plugin-runtime`
crate provides the desktop-side sandbox policy with resource limits.
