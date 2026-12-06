# TitanOS Workspace

Enterprise multi-app desktop framework — Tauri 2 · React 19 · TypeScript (strict) · Rust · Zustand · Tailwind/ShadCN · Vite · Vitest · Playwright.

TitanOS is a desktop operating environment that hosts multiple applications inside a unified shell: a Core Shell (sidebar, dock, workspace area, status bar, window manager), an event-bus driven runtime, and an SDK gateway (`TitanAPI`) that every application uses — first-party and external alike.

Current milestone: **Phase 11 — Marketplace** (per the 016 MVP roadmap).

## Status

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Repository bootstrap (pnpm workspace, turbo, eslint, prettier, vitest, playwright, Tauri setup, Rust workspace) | ✅ complete |
| 1 | Platform packages: `@titan/types`, `events`, `logging`, `validation`, `state`, `sdk`, `ui` | ✅ complete |
| 2 | Core Shell runtime: sidebar, dock, workspace renderer, window manager, tab manager, status bar, theme provider | ✅ complete |
| 3 | Persistence layer (SQLite, SQLCipher, migrations 0001–0005, repositories, health checks) | ✅ complete |
| 4 | Plugin framework (loader, registry, manifest validation, permission system, sandbox runtime, migration 0006) | ✅ complete |
| 5 | Monitoring platform (CPU/RAM/disk/process collectors, monitoring-engine, System Monitor, migration 0007) | ✅ complete |
| 6 | Dashboard platform (widget runtime, widget registry, layout engine, ECharts, CPU/RAM/Disk widgets, System Operations template, migration 0005 swap point) | ✅ complete |
| 7 | Productivity apps: Notepad (Monaco, File Save, Autosave, FTS5 Search Notes) + Sticky Notes (create, edit, delete, pin, colour) on the Phase 3 repositories | ✅ complete |
| 8 | Memory engine: memory store, feature-hash embeddings, Qdrant integration (REST client + SQLite vector store swap point), knowledge graph, semantic/keyword/hybrid/graph search, reflection + decay, migration 0008 | ✅ complete |
| 9 | Project engine: projects, tasks, milestones, sprints, Kanban, roadmap, dependencies, agent assignments, analytics, migration 0009 | ✅ complete |
| 10 | Agent System: Agent Registry, Supervisor, Task Router, Context Builder, Agent Runtime; initial agents Research / Builder / Memory / Monitoring (gate: Agent Delegation Works); migration 0010 | ✅ complete |
| 11 | Marketplace: Package Registry, Install Workflow, external .titanpkg import, Updates + Rollback, Ratings, Developer Console (gate: Install External Extension); migration 0011 | ✅ complete |
| 12 | Production hardening | scheduled (016 roadmap) |

## Quick start

```bash
pnpm install

# Web runtime (shell runs in the browser)
pnpm dev:shell          # http://localhost:5173

# Desktop runtime (Tauri 2 — requires Rust + system deps)
pnpm dev:desktop

# Verification gates
pnpm lint               # ESLint (flat config, repo-wide)
pnpm typecheck          # tsc --noEmit across all 20 workspace packages
pnpm build              # typecheck + vite production build
pnpm test               # 36 vitest test tasks across packages + integration acceptance
pnpm e2e                # Playwright E2E (boots the dev server, 32 specs)
pnpm verify             # lint + typecheck + build + test
```

## Repository layout

```
TitanOS/
├── apps/shell/        # Core Shell runtime + plugin manager + System Monitor
│                      # + Dashboard app (widgets · Apache ECharts)
│                      # + productivity apps (Notepad · Monaco, Sticky Notes board)
├── core/              # Platform foundations: shell runtime, event-bus, app-host,
│                     # plugin-manager (loader, registry, permissions, sandbox),
│                     # monitoring-engine (collectors, sampling, health, history),
│                     # dashboard-engine (widget registry, layout, runtime,
│                     # manager, templates), workspace-engine, command-palette,
│                     # search-engine, notification-center
├── packages/          # @titan/types, events, logging, validation, state, sdk, ui
├── services/          # Backend services (later phases)
├── plugins/           # First-party plugins (hello-titan) + third-party plugins
├── infrastructure/    # Persistence layer (@titan/infrastructure-database) + future transports
├── database/          # SQL migrations 0001–0010 (+ .down.sql rollbacks)
├── src-tauri/         # Tauri 2 host + Rust crates: event-core, workspace-core,
│                     # database-core, monitoring-core (sysinfo collector),
│                     # plugin-runtime (sandbox policy)
├── docs/              # Architecture and phase reports
├── tests/e2e/         # Playwright specs
├── tests/integration/ # Persistence + platform acceptance (real SQLite files)
├── scripts/           # verify.sh / dev.sh
└── tools/             # Codegen tooling (later phases)
```

## Architecture rules (frozen — see specs 001–016)

- **Apps never import apps.** Apps depend on `packages/*`, `core/*` and `@titan/sdk` only.
- **Only repositories access storage.** Apps → Service → Repository → Database (enforced from Phase 3).
- **All communication flows through the Titan event bus** (`publish` / `subscribe` / `unsubscribe` / `replay`) — no direct module-to-module calls.
- **Plugins and apps access the shell exclusively through `TitanAPI`** (`window.TitanAPI`), backed by the module registry. Unimplemented domains throw `TitanModuleUnavailableError` with their scheduled phase — never fake data.
- **TypeScript strict mode**, no `any`, no `@ts-ignore`; Zod validation at contract boundaries.
- **Every mutation is an event**: windowStore/workspaceStore publish `APP_OPENED`, `LAYOUT_UPDATED`, `WORKSPACE_CHANGED`, … through the shared bus.

## Phase 2 capabilities

- **Shell layout**: TitleBar · Sidebar (64px/280px, collapsible, phase-badged nav) · Workspace area · Dock (pinned + running indicators, right-click menu) · Status bar (workspace, runtime, tabs, apps, database health, notifications, clock).
- **Window manager**: embedded tabs, drag-reorder, split panes (row/column via `react-resizable-panels`, persisted ratios), tab context menus, floating windows (drag, resize, pin, maximize, close, z-order), Ctrl+Tab cycling.
- **Command palette** (Ctrl+Shift+P) with usage-ranked fuzzy search; **global search** (Ctrl+K) across apps, commands and workspaces with relevance/recency/usage ranking.
- **Workspaces**: create, rename, switch, delete (guarded); per-workspace session persistence with validation-on-restore, debounced autosave, beforeunload flush, and crash recovery — persisted to SQLite (`workspace_sessions`) since Phase 3.
- **Notification center**: slide-over panel, filters, read state, history cap; creation flows through the event bus.
- **Theme engine**: dark / light / system with live OS preference tracking.
- **System apps** registered through the same AppRegistry external plugins use (Welcome, Workspace Manager, App Catalog, Plugins, System Monitor, Dashboard, Settings).
- **Desktop host**: `pnpm dev:desktop` boots the Tauri 2 window with native window controls; web runtime is fully functional standalone.

## Phase 3 capabilities — persistence layer (004 + 007)

- **SQLite everywhere the shell runs**: the official SQLite WASM build (FTS5 enabled) in the web/desktop webview with the database image persisted to IndexedDB, and node:sqlite (WAL, file-backed) for Node/desktop-host contexts — both behind the `SqlDriver` port (007 §2 Database Provider seam).
- **Migrations 0001–0005** with rollback: core (users/settings/metadata), workspaces + sessions, notes (+versions/attachments/FTS5), sticky notes, dashboards (+widgets). Sequential, transactional, FNV-1a checksum-tracked in `schema_migrations`; tampered or skipped history is a hard error. Deleting the database and restarting recreates the full schema (016 acceptance).
- **Repositories** (App → Service → Repository → Database, enforced): user (encrypted settings), workspace (CRUD, layouts, sessions — the SessionStorage swap point), note (version history, attachments, FTS5 search, soft delete + restore), sticky note, dashboard (JSON layouts + widgets). Zod validation at every boundary, pagination capped at 100, audit records on every mutation.
- **Encryption at rest**: AES-256-GCM (WebCrypto) for settings values with `enc:v1:` envelopes; PBKDF2-SHA512 for passphrase-derived keys; desktop file-level SQLCipher (AES-256) in the Rust `database-core` crate.
- **Health checks**: connection, schema, integrity, foreign keys, encryption roundtrip, write-path latency (50 ms target) and open time (250 ms target) — published as `DATABASE_HEALTH` on the bus and rendered as the status-bar database pill.
- **Backups**: full-image snapshots with 24 hourly / 30 daily / 12 monthly retention; critical-data write commits enqueue debounced automatic backups.
- **The swap points, delivered**: `WorkspaceEngine` sessions persist through SQLite (`SqliteSessionStorage`), `settingsStore` persists through the encrypted settings table (`SqliteStateStorage`), and the workspace registry hydrates from SQLite on boot with a localStorage → SQLite upgrade path. Failure degrades to the Phase 2 storages — the shell never bricks on persistence.

## Vercel

The shell is a Vite SPA; `vercel.json` configures the static deployment (install → build → `apps/shell/dist` with SPA rewrites). Connect the repo in Vercel to deploy the web runtime.

## Phase 4 capabilities — plugin framework (003-Plugin-SDK-Spec)

- **Plugin lifecycle** (Discover → Validate → Register → Load → Activate → Deactivate → Unload, 003 §8): install, load, unload, enable, disable and uninstall are all live operations surfaced in the Plugins app and `TitanAPI.plugins`.
- **Manifest validation**: raw `manifest.json` is untrusted input — it goes through the strict Zod schema (id, semver version, category, entry, permissions from the 13-permission catalog, dependencies, minTitanVersion) before anything loads; the semver gate rejects plugins requiring a newer TitanOS (003 §23).
- **Plugin registry + persistence**: `InstalledPlugin` records move through the legal state machine (installed → loaded → active ⇄ disabled, failed → unloaded, 003 §9) and persist to the `plugins` table (migration 0006) — a disabled plugin stays disabled across restarts.
- **Permission system**: declared permissions are granted at install, stored per plugin, checked on every gated TitanAPI access and revocable — revocation fails closed (003 §16). The Phase 11 marketplace surfaces the explicit install-time permission review (014 §19) for every package that requests access.
- **Sandbox runtime**: each plugin receives a gated TitanAPI facade instead of raw services: permission-checked module access (`notes` → `notes.read`, `monitoring` → `monitoring.read`, …), guarded lifecycle hooks (a crashing plugin is marked `failed` while the shell keeps running, 003 §30), metered event-bus usage (capped subscriptions, counted publishes, 003 §25) and metrics snapshots persisted to `plugin_metrics`.
- **Dependencies**: topological load order with cycle and missing-dependency detection (003 §24).
- **Plugin apps are real apps**: the example plugin (`hello-titan`) registers through the same AppRegistry the system apps use — no privileged access (003 §34) — and renders via the dynamic view registry (`plugin://<id>` entries).
- **PluginStore swap point**: core defines the persistence port; `SqlitePluginStore` implements it over migration 0006 — the same structural-typing pattern as Phase 3's `SessionStorage`.
- **Desktop sandbox policy**: the Rust `plugin-runtime` crate ships `PluginSandbox` (permission set + resource limits + usage counters) for the Tauri host.

## Phase 5 capabilities — monitoring platform (009 spec)

- **Monitoring pipeline** (Collector → Validation → History → Event stream → Storage, 009 §22): the `@titan/core-monitoring-engine` samples every second, validates every sample with strict Zod schemas and isolates collector failures — a broken tick is counted and skipped, the loop never stops.
- **CPU / RAM / Disk / Process monitoring** (016 Phase 5 scope): desktop collects real system metrics through sysinfo in the Rust `monitoring-core` crate (total + per-core CPU, load averages, memory + swap, mounted volumes, top processes); the web runtime measures what the browser genuinely observes — main-thread congestion as the CPU proxy, JS heap, origin storage quota/usage (where the SQLite image lives), app request traffic and open applications as processes. Unmeasurable values are null, never simulated.
- **Canonical event stream**: `CPU_UPDATED` / `RAM_UPDATED` / `DISK_UPDATED` / `PROCESS_UPDATED` with the payload contracts the status bar has bound since Phase 2 — the status-bar CPU/RAM slots light up as soon as the pipeline starts.
- **System Monitor app** (`titan.monitor`, sidebar → Monitoring): health-score badge (0-100, weighted CPU 40%/memory 40%/disk 20% per 009 §§28/33), CPU and memory cards with live SVG sparklines, disk bars, network + event-bus stats, the process table and the weighted health factors.
- **Historical storage**: migration 0007 (`system_metrics`, `process_metrics`); every 10th sample persists through the `MetricSink` swap point (`SqliteMetricStore`), with the 30-day raw retention prune (009 §§26-27).
- **TitanAPI.monitoring**: read-only stream access (snapshot, history, health, source) — and plugins reach it through the sandbox gated by the `monitoring.read` permission (009 §38).

## Phase 6 capabilities — dashboard platform (011 spec)

- **Widget runtime** (011 §§18-19, 27): the `@titan/core-dashboard-engine` runs the widget lifecycle (created → initialized → active → destroyed) with per-widget refresh scheduling — 'realtime' widgets tick on streamed monitoring events, '1s'/'5s'/'30s' on interval timers, 'manual' only on demand — tracking refresh counts, timestamps and handling latency per widget (§38: <100 ms target). Unregistered widget types are isolated in the error state; one bad widget never stops the dashboard.
- **Widget registry** (§8, §10): validated descriptors; the system library ships `metrics.cpu`, `metrics.ram` and `metrics.disk` (the 016 Phase 6 widget set) fed by the Phase 5 monitoring pipeline (§12) — later phases extend the same registry with memory/project/agent/benchmark widgets.
- **Layout engine** (§§20-21): pure functions over immutable 12-column layout documents — first-free-slot placement, move, drag-and-drop swap, resize with clamping, overlap resolution — persisted per dashboard (§22) so a reload restores the exact arrangement.
- **Charts** (§11): Apache ECharts (tree-shaken `echarts/core` — line/bar charts, SVG renderer) themed from the shell's CSS custom properties (§37); each widget card owns, resizes and disposes its chart instance.
- **Dashboard app** (`titan.dashboard`, sidebar → Dashboard, command palette, App Catalog): the System Operations template applies on first boot; add/remove widgets, narrow/widen (3-column steps), drag-to-reorder, per-widget refresh-policy switches, manual refresh, dashboard switching/creation and JSON export (§32; PDF/PNG/CSV/HTML arrive with their owning phases).
- **DashboardStore swap point**: core defines the persistence port; `SqliteDashboardStore` implements it over the Phase 3 migration 0005 tables (`dashboards` + `dashboard_widgets`, JSON layout documents) — the same structural-typing pattern as SessionStorage (P3), PluginStore (P4) and MetricStore (P5). No database → in-memory store, boot never bricks.
- **Dashboard event stream** (§30): `DASHBOARD_CREATED` / `DASHBOARD_UPDATED` / `WIDGET_CREATED` / `WIDGET_UPDATED` / `LAYOUT_CHANGED` / `DASHBOARD_EXPORTED` flow on the shared bus.
- **TitanAPI.dashboards**: list/get/active dashboards, widget type catalog, templates, live widget snapshots, refresh stats, plus create/applyTemplate/addWidget/removeWidget/export — plugins reach it through the sandbox gated by `dashboard.create` (§31 spirit).

## Phase 7 capabilities — productivity applications (016 roadmap)

- **Notepad app** (`titan.notepad`, sidebar → Notepad, command palette, global search, App Catalog): a real Monaco editor surface (lazy-loaded worker island — editor + JSON + HTML language workers, Titan light/dark themes from the shell design tokens) over the Phase 3 `NoteRepository`.
  - **Monaco**: multi-format notes (TXT/MD/JSON/HTML/YAML/XML) with per-format language switching; if the editor runtime fails to load, the Notepad degrades to a real textarea — editing, autosave and search keep working (honest fallback, never a brick).
  - **File Save**: explicit `Save now` + `Ctrl/Cmd+S` bound inside the editor; the status bar tracks `Unsaved changes → Saving… → All changes saved`.
  - **Autosave**: 800 ms debounced writes through the notes service (SQLite version history snapshots every content change); switching notes flushes a dirty draft first — keystrokes are never dropped.
  - **Search Notes**: SQLite FTS5 full-text search over titles and content drives the note rail (result counts, Enter opens the best hit); the global search (Ctrl+K) reaches notes through the same data and opens them in the Notepad.
  - Events: `NOTE_CREATED` / `NOTE_UPDATED` / `NOTE_DELETED` / `NOTE_VERSION_CREATED` flow on the shared bus; `TitanAPI.notes` (list/get/create/update/remove/restore/search/versions) is live for plugins, gated on `notes.read` in the sandbox.
- **Sticky Notes app** (`titan.sticky-notes`): a free-form board over the Phase 3 `StickyNoteRepository` — create, edit (title/content commit on blur), delete, pin (pinned-first ordering) and the six-colour palette; cards drag by their header and resize from the corner handle with pointer capture (live in-card preview, persisted on release). Board geometry (position, size, colour, pin) survives restarts.
- **NotesPort / StickyNotesPort swap points**: services resolve over the Phase 3 repositories when the database is available, in-memory ports otherwise — the apps degrade honestly without persistence, mirroring SessionStorage (P3), PluginStore (P4), MetricStore (P5) and DashboardStore (P6).

## Phase 8 capabilities — agentic memory engine (016 roadmap)

- **Memory engine** (`@titan/core-memory-engine`): the 010 spec's capture → embed → index → retrieve pipeline as pure domain logic over the `MemoryDataPort` / `MemoryVectorStore` swap points.
  - **Embeddings**: deterministic `FeatureHashEmbedder` (signed FNV-1a feature hashing over words + bigrams, sublinear tf, L2-normalized, 256-d) — identical input always produces the identical vector in browser, Node and the desktop host; the `EmbeddingProvider` port stays the swap point for a hosted model.
  - **Qdrant integration** (010 §16): `QdrantVectorStore` speaks the Qdrant REST API directly (collection create with Cosine distance, upsert with deterministic UUID point ids carrying the TitanId payload, vector search, point delete, timeouts, bearer auth). Point `QDRANT_URL`/`VITE_QDRANT_URL` at a server to activate; without one — or when the handshake fails — the engine runs on the `SqliteMemoryVectorStore` (vectors persisted on the `memories` row, exact cosine ranking) and semantic search stays fully operational offline. The port is the swap point.
  - **Retrieval** (010 §§26-27): KEYWORD (SQLite FTS5), SEMANTIC (vector cosine), HYBRID (both, `matchedBy` reporting) and GRAPH (BFS expansion over the knowledge graph with hop counts); ranking blends similarity 55% · importance 20% · confidence 10% · recency 10% (7-day half-life) · relationship strength 5%; hits record access frequency.
  - **Capture** (010 §§10-11, 19): manual capture, plugin capture through `TitanAPI.memory`, and Notepad capture — `NOTE_UPDATED` upserts a source-keyed memory (`notepad:<noteId>`), and near-duplicate captures corroborate instead of duplicating (single source 40 → multiple sources 80 → validated 100).
  - **Memory graph** (010 §§14-15): typed, weighted, directed edges (`DEPENDS_ON`…`INFLUENCES`) with duplicate protection; the Memory app renders it as a deterministic SVG knowledge graph (category palette, CONTRADICTS dashed red, hubs grow with degree).
  - **Reflection** (010 §§22-24): hub observations, category patterns, CONTRADICTS contradiction warnings and linking recommendations, published as `INSIGHT_CREATED` / `REFLECTION_COMPLETED`.
  - **Decay engine** (010 §25): retention-driven half-lives (WORKING 1d → SEMANTIC 180d), access frequency and stability damp the decay; below threshold 25 memories archive (`MEMORY_ARCHIVED`), and pinned / critical (importance ≥ 90) / PROJECT-standard memories never decay.
- **Memory app** (`titan.memory`, sidebar → Memory, palette, global search, catalog): library tab (search rail with mode switch + similarity/match reporting, detail editor with category/retention/importance/pin/tags, graph links panel), knowledge-graph tab, insights tab (reflection + decay + engine telemetry).
- **MemoryDataPort / MemoryVectorStore swap points**: `SqliteMemoryPort` over the Phase 8 `MemoryRepository` (migration 0008: `memories`, `memory_links`, `memory_tags`, `memories_fts`) with the SQLite or Qdrant vector store when the database is available, `InMemoryMemoryDataPort` + `InMemoryVectorStore` otherwise — mirroring SessionStorage (P3), PluginStore (P4), MetricStore (P5), DashboardStore (P6), NotesPort/StickyNotesPort (P7).
- Events on the shared bus: `MEMORY_CREATED` / `MEMORY_UPDATED` / `MEMORY_LINKED` / `MEMORY_ARCHIVED` / `INSIGHT_CREATED` / `REFLECTION_COMPLETED` (010 §35); `TitanAPI.memory` (list/get/create/update/remove/search/link/graph/reflect/stats) is live for plugins, gated on `memory.read` in the sandbox.

## Phase 9 capabilities — project management engine (016 roadmap)

- **Project engine** (`@titan/core-project-engine`): work orchestration as pure domain logic over the `ProjectDataPort` swap point.
  - **Progress Engine** (012 §27): the tasks-70% / milestones-30% completion blend with done/total counts per axis.
  - **Risk Engine** (012 §28): missed deadlines (open tasks + unreached milestones past their dates), blocked tasks, stalled projects (no task movement for 14 days) and dependency bottlenecks (scheduling edges waiting on open work) → a 0-100 risk score with typed findings.
  - **Project Health Score** (012 §37): completion 55% · blocked work 20% · missed deadlines 15% · stall 10% → 0-100 with HEALTHY / WATCH / AT_RISK / CRITICAL bands.
  - **Kanban model** (012 §19): the §11 workflow (Backlog / Ready / In Progress / Blocked / Review / Testing / Done) as ordered columns with per-card positions; archived cards never board.
  - **Roadmap Engine** (012 §17): quarterly / monthly / weekly timeline groups spanning the anchor set (task due dates, milestone targets, sprint windows) with in-group sprint dedup.
  - **Sprint analytics** (012 §18): velocity (done per elapsed sprint day), burndown (remaining work per sprint day), completion rate and throughput.
  - **Dependency engine** (012 §§14-15): typed directed edges (BLOCKS / REQUIRES / RELATED / DUPLICATES / SUBTASK_OF); cycles over the scheduling edges are rejected before they reach storage, and the readiness map shows which tasks are unblocked.
- **Projects app** (`titan.projects`, sidebar → Projects, palette, global search, catalog): four tabs — Projects (rail + detail editor + milestone & sprint panels with start/complete lifecycle), Board (drag-and-drop Kanban with the task editor, dependency linker with cycle rejection, agent assignments and the readiness panel), Roadmap (granularity switch + grouped timeline), Intelligence (progress, health, risk findings, sprint velocity and the decision log).
- **Project Intelligence** (012 §§25-26): every project captures a PROJECT memory, completed tasks a TASK memory, and recorded decisions (decision + rationale + alternatives) DECISION memories into the Phase 8 engine — all tagged `project:<id>`; the Intelligence tab lists the project's memory log.
- **`TitanAPI.projects` / `TitanAPI.tasks`** (012 §38): list/get/create/update/remove/search for projects (plus health + roadmap), and list/get/create/update/move/remove/search for tasks with dependencies (link), agent assignments (assign), milestones and sprints — plugins reach both through the sandbox gated on `projects.read` / `tasks.read`.
- **Persistence** (migration `0009_project`): `projects`, `tasks`, `task_dependencies`, `milestones`, `sprints`, `agent_assignments` with CHECK constraints on every 012 enum, foreign keys, Kanban position indexes, and `projects_fts` / `tasks_fts` FTS5 with sync triggers. ProjectDataPort swap point: SqliteProjectPort over the four Phase 9 repositories when the database is available, InMemoryProjectDataPort otherwise — mirroring SessionStorage (P3), PluginStore (P4), MetricStore (P5), DashboardStore (P6), NotesPort/StickyNotesPort (P7), MemoryDataPort (P8).
- Events on the shared bus (012 §34): `PROJECT_CREATED` / `PROJECT_UPDATED` / `TASK_CREATED` / `TASK_UPDATED` / `TASK_COMPLETED` / `TASK_ARCHIVED` / `MILESTONE_CREATED` / `MILESTONE_REACHED` / `SPRINT_STARTED` / `SPRINT_COMPLETED`.

## Phase 11 capabilities — marketplace (016 roadmap)

- **Package Registry** (`@titan/core-marketplace`): the bundled registry catalog joins listing metadata (trust levels, version history, community stats) with the shipped package set — two application packages (Titan Clock with a 1.0.0 → 1.1.0 version history, Unit Converter), two themes (Ocean Blue, Cyberpunk), an agent package (Research Pro), a widget package (RAM Gauge), a dashboard template (Executive Overview) and a GitHub connector. Search scores name, id, tag, author and capabilities; filters cover category and trust (014 §§10-11).
- **Package format** (`.titanpkg`): manifest + category asset payload + documentation + SHA-256 signature over the canonical JSON. Every shipped package is signed (`scripts/sign-marketplace.mjs` recomputes and verifies all signatures); a tampered package fails the security scan before anything installs (014 §§7-8, 17).
- **Install Workflow** (014 §12): discovered → reviewed → validated (manifest schema, compatibility window, permission catalog, dependency resolution) → security-scanned (signature integrity, restricted call patterns, theme token injection, connector endpoint policy) → permission review (explicit approve/decline dialog, 014 §19) → installed → registered → loaded → activated. A failed activation rolls the install record back; nothing is half-installed.
- **Real activation per category**: application packages install through the Phase 4 plugin loader (sandboxed code, real app registration); themes apply live design tokens; agents register into the Phase 10 Agent Registry with a bound execution script (delegatable); widgets register a widget type and place an instance on the active dashboard (rendered live by the monitoring pipeline); templates create real dashboards; connectors register validated endpoint descriptors.
- **Updates + Rollback** (014 §§13, 37): semver comparison against the registry, update with the previous version retained, one-click rollback (verified 1.0.0 → 1.1.0 → 1.0.0 through the real loader).
- **Ratings** (014 §24): 1-5 stars + reviews per package, re-rating replaces in place, aggregates with the star distribution.
- **Developer Console** (014 §§22-23): publish a package through validation → security scan → signing → publication; published packages persist, list with community trust and install immediately.
- **External import (the Phase 11 gate)**: `Import .titanpkg` reads any signed external package file, runs the full preflight (validation + scan) and installs through the same workflow — verified end to end with a real signed theme file whose tokens apply live and whose tampered variant is rejected.
- **Marketplace app** (`titan.marketplace`, sidebar → Marketplace, palette, global search, catalog): Browse (search, category/trust filters, listing cards), Installed (update badges, rollback, removal), Developer Console (publish form) and the listing detail dialog with versions, permissions, ratings and the permission review dialog.
- **`TitanAPI.marketplace`** (014 §34): search/listing/popular, install/importPackage/remove/update/rollback, checkUpdates, installed/getInstalled, rate/ratings, preflight, publish.
- **Persistence** (migration `0011_marketplace`): `marketplace_installs` (version pin + retained previous version + the full manifest/asset so external packages re-activate after a restart), `marketplace_ratings`, `marketplace_events` (analytics trail), `marketplace_published`. MarketplaceDataPort swap point: SqliteMarketplacePort over the MarketplaceRepository when the database is available, InMemoryMarketplaceDataPort otherwise.
- Events on the shared bus (014 §35): `PLUGIN_INSTALLED` / `PLUGIN_UPDATED` / `PLUGIN_REMOVED` / `MARKETPLACE_SEARCHED` / `AGENT_INSTALLED` / `THEME_INSTALLED` / `MARKETPLACE_PACKAGE_PUBLISHED` / `MARKETPLACE_PACKAGE_RATED`.

## Phase 10 capabilities — agent system (016 roadmap)

- **Agent Registry** (`@titan/core-agent-system`): the four initial agents — Research, Builder, Memory, Monitoring — with capability, model (`deterministic-planner-v1`) and concurrency metadata; enable/disable toggles persist through the `agents` table so availability survives restarts.
- **Supervisor**: the delegation orchestrator — priority queue (CRITICAL first), per-agent `maxConcurrentRuns` plus a global cap, cancellation of PENDING runs immediately and RUNNING runs between steps, a wall-clock timeout per run, structured delegate outcomes (never throws at the caller) and listener events the service forwards to the bus.
- **Task Router**: keyword-inferred capability matching (research/build/memory/monitoring), a +5 explicit-agent override (the user's pinned pick), load balancing across equally-capable agents, capability-eligible capacity skipping and honest rejections ("no enabled agent provides the RESEARCH capability").
- **Context Builder**: assembles the memory, notes, task, project and live-health slices for a goal (stop-word-filtered keyword query; the pinned project leads the slice), degrades to empty slices when a source is down, and digests the bundle onto the run row.
- **Agent Runtime**: the deterministic PLAN → ACT → OBSERVE → REPORT engine. Every ACT executes a real platform action through the `AgentToolkitPort` (the shell's LiveToolkit: memory engine, project engine, notes, monitoring) and returns its data; a failed action records a FAILED step and fails the run — output is never simulated.
- **Initial agents**: Research files a `RESEARCH_SUMMARY` artifact from real memory/notes/task searches; Builder creates a real task in the pinned, ACTIVE or freshly created "Agent Workspace" project and moves it READY on the Kanban board (`TASK_OUTCOME`); Memory captures a real memory, links the knowledge graph and runs reflection (`MEMORY_SNAPSHOT`); Monitoring samples the live health score and history and flags risk factors (`HEALTH_REPORT`).
- **Agents app** (`titan.agents`, sidebar → Agents, palette, global search, catalog): three tabs — Delegate (goal composer with auto-route / pinned agent + priority, and the live run console streaming every phase with artifact viewers), Roster (registry cards with status, capabilities, run counts and enable toggles), Runs (persisted history with step + artifact inspectors).
- **`TitanAPI.agents`** (016 Phase 10): snapshots/get/setEnabled for the registry, delegate/cancel for goals, listRuns/run/steps/artifacts/stats for the history — plugins reach it through the sandbox gated on `agents.read`.
- **Persistence** (migration `0010_agent`): `agents`, `agent_runs`, `agent_steps` (unique per run + seq), `agent_artifacts` with CHECK constraints on every Phase 10 enum and cascading foreign keys. AgentDataPort swap point: SqliteAgentPort over the AgentRepository when the database is available, InMemoryAgentDataPort otherwise — mirroring every previous phase's swap point.
- Events on the shared bus: `AGENT_DELEGATED` / `AGENT_STARTED` / `AGENT_STOPPED` / `AGENT_RUN_COMPLETED` / `AGENT_RUN_FAILED` / `AGENT_RUN_CANCELLED` / `AGENT_STEP_RECORDED` / `AGENT_ARTIFACT_CREATED`.

## Verification summary (Phase 11 gate)

- `pnpm lint` — clean
- `pnpm typecheck` — 23/23 workspace packages (strict, noEmit; `@titan/core-marketplace` joined)
- `pnpm build` — production build OK (tsc + vite; Monaco + worker chunks bundled)
- `pnpm test` — 44 test tasks green (new: 69 `@titan/core-marketplace` unit tests — registry search/filters, rating aggregates, semver + compatibility window, canonical-JSON signing + tamper detection, validator rejections, security scanner (corrupt signature, restricted calls, theme injection, connector endpoints) and the full install workflow incl. permission decline + activation rollback; +8 marketplace repository tests; +17 shell marketplace tests over the real jsdom SQLite engine and the real plugin loader / dashboard platform / agent registry)
- `vitest -c vitest.integration.config.ts` — 44/44 (4 new Phase 11 tests: the migration set on disk, install/rating/publication persistence across a full client restart, the engine-level "Install External Extension" workflow over the real database with signature verification, and the in-memory degraded-session port)
- `pnpm e2e` — 41/41 Playwright specs (9 new: the registry browse + search + filters, the detail dialog with versions + ratings, a marketplace application package installing and running as a real app, update + rollback with the retained previous version, the permission review dialog (decline installs nothing), installs persisting across a reload, the developer console publishing flow, the "Install External Extension" gate with a real signed .titanpkg file, and tampered-package rejection)
- `node scripts/sign-marketplace.mjs` — all 9 bundled package signatures valid
- Rust workspace (`src-tauri`): unchanged this phase; compiles via CI
