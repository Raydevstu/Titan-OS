# TitanOS — Phase 7 Completion Report

**Phase:** 7 — Productivity Applications (016-MVP-Implementation-Roadmap)
**Date:** 2026-12-06
**Governing specs:** 016-MVP-Implementation-Roadmap (Phase 7 definition: Notepad — Monaco, File Save, Autosave, Search Notes; Sticky Notes — Create, Edit, Delete, Pin; acceptance: Persistent Notes), 004-Database-Spec + 007-Database-Migrations-and-Repository-Layer-Spec (the Phase 3 notes/sticky repositories this phase builds on), 005-Event-Bus-and-IPC-Spec (note event catalog), 003-Plugin-SDK-Spec (TitanAPI.notes, sandbox gating), 008-Core-Shell-Implementation-Spec (boot sequence), 006-Monorepo-and-Codebase-Architecture-Spec (layering)

## Scope delivered (Phase 7 definition)

Generate: Notepad (Monaco · File Save · Autosave · Search Notes) · Sticky Notes (Create · Edit · Delete · Pin · Colour), built on the Phase 3 repositories. Acceptance: **Persistent Notes** — proven across full page reloads (e2e) and full client restarts (integration, real database files).

## Verification results

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | PASS — clean (root `scripts/**` join `apps/*/scripts/**` in the ESLint ignores: the Phase 6 capture script had shipped uncovered) |
| Type check | `pnpm typecheck` | PASS — 19/19 workspace packages (strict, noEmit) |
| Build | `pnpm build` | PASS — tsc + Vite production build; Monaco bundled with three worker chunks (editor, JSON, HTML) |
| Unit tests | `pnpm test` | PASS — 36 test tasks, 346 tests (shell suite now 71 tests / 9 files, incl. the 25-test productivity suite running against the real jsdom SQLite engine) |
| Integration | `vitest -c vitest.integration.config.ts` | PASS — 24/24 (19 previous + 5 new: version history growth, FTS5 search + soft-delete/restore, note restart durability, sticky geometry + pin-first ordering, sticky restart durability + hard delete) |
| E2E | `pnpm e2e` | PASS — 23/23 Playwright specs (4 new; 19 previous specs still green) |
| Rust workspace | `cargo check --workspace` | unchanged this phase; compile-verification in CI (no Rust surface touched) |

### Acceptance evidence (016 Phase 7 criteria)

- **Persistent Notes (Notepad)** — the e2e creates a note, types into the real
  Monaco editor (Chromium), waits for the 800 ms autosave to land, reloads
  the page, reopens the Notepad and proves title, content, format and the
  word count restore from the database ("creates a note, edits in Monaco,
  autosaves and persists across a reload"). The integration suite proves the
  same durability on real database files across a full client restart —
  content, title and the version history (v1 → v2 → v3) survive.
- **Monaco** — the real editor mounts with its worker island (editor + JSON +
  HTML language workers as Vite worker chunks), line numbers and syntax
  highlighting, Titan light/dark themes registered from the shell design
  tokens, one-way value sync that never rewrites the model for values the
  editor itself emitted (cursor-safe) and Ctrl/Cmd+S bound inside the
  editor. If the editor runtime cannot load, the Notepad degrades to a real
  textarea — unit-proven: editing, autosave and search keep working.
- **File Save / Autosave** — the status bar tracks
  `Unsaved changes → Saving… → All changes saved` + last-saved timestamp;
  `Save now` and Ctrl/Cmd+S write immediately; every content change appends
  a version snapshot through the Phase 3 `note_versions` table
  (`NOTE_VERSION_CREATED` on the bus); switching notes flushes a dirty
  draft first — unit-proven with fake timers ("no lost keystrokes").
- **Search Notes** — SQLite FTS5 full-text search drives the note rail
  (result counts, Enter opens the best hit); unit + e2e prove content-term
  matching, soft-delete exclusion and restore; the global search (Ctrl+K)
  reaches notes through the new notes provider and opens the Notepad with
  the note selected.
- **Sticky Notes: Create / Edit / Delete / Pin / Colour** — the e2e creates
  a sticky from the toolbar palette, edits title + content (commit on
  blur), pins it ("1 pinned" badge, pinned-first board ordering), recolours
  it through the six-dot palette, drags it by the header across the board
  and reloads: content, colour, pin state and moved geometry all restore;
  delete hard-removes the row (integration-verified against the real
  database). The integration suite proves pinned-first ordering, colour,
  geometry writes and restart durability on real files.

## Files created

**Productivity services + stores (apps/shell/src/):**
`services/notes-service.ts` (NotesPort swap point: SqliteNotesPort over the Phase 3 NoteRepository — list, create, update (version-snapshot detection), soft delete, restore, FTS5 search, version history — plus InMemoryNotesPort fallback; publishes the 005 note event catalog) · `services/sticky-notes-service.ts` (StickyNotesPort swap point over StickyNoteRepository — pinned-first board, colour, geometry, hard delete — plus in-memory fallback; new stickies place on a non-overlapping cascade grid) · `stores/notes-store.ts` (note list, active-note draft, save status lifecycle, 800 ms debounced autosave, FTS5 search state, dirty-flush on note switch) · `stores/sticky-store.ts` (board, CRUD, pin, colour, move/resize with schema-clamped geometry)

**Notepad editor surface (apps/shell/src/components/notepad/):**
`monaco-loader.ts` (lazy Monaco bootstrap: worker island wiring, Titan themes from the design tokens, format→language map) · `monaco-workers.ts` (dynamically imported worker island) · `workers/editor-worker.ts` · `workers/json-worker.ts` · `workers/html-worker.ts` (in-project shims — monaco's package exports map does not resolve `?worker` queries, so the shims keep Vite's worker plugin in charge of the chunks) · `MonacoEditor.tsx` (React binding: one-way value sync, change events, theme follow, Ctrl/Cmd+S command, real-textarea fallback)

**Sticky board (apps/shell/src/components/sticky/):**
`StickyCard.tsx` (drag-by-header + corner-handle resize with pointer capture and in-card preview — SQLite is never written on pointermove; title/content commit on blur; pin; six-colour palette; delete)

**Views + wiring (apps/shell/src/):**
`views/NotepadView.tsx` (note rail with FTS5 search + result counts, Monaco surface, title/format controls, save/delete actions, status bar with save status + word count) · `views/StickyNotesView.tsx` (toolbar with new-sticky colour palette + pinned/sticky counts, free-form board with geometry)

**Tests:**
`apps/shell/src/__tests__/productivity.test.tsx` (25 tests: platform boot over real SQLite, NOTE_* events, autosave debounce with fake timers, dirty-flush on switch, version snapshots, empty-title save, FTS5 search, delete/restore, Monaco ready + fallback + value-sync guard + Ctrl+S binding, rendered Notepad flows, sticky board CRUD/pin/colour/geometry, TitanAPI.notes, global search, commands) · `tests/integration/productivity.test.ts` (5 real-file tests) · `tests/e2e/productivity.spec.ts` (4 specs) · `scripts/capture-phase7.mjs` (delivery screenshots 13-15)

## Files modified

- `apps/shell/package.json` (+`monaco-editor@^0.58.0`)
- **SDK**: `packages/sdk/src/modules.ts` (+`TitanNotesModule` contract) · `titan-api.ts` (+`TitanAPI.notes` accessor) · `module-types.ts` (+Note/NoteFormat/NoteVersion re-exports) · `index.ts` (export) · `future-modules.ts` (`notes` left the map — Phase 7 shipped) · `sdk.test.ts` (future-module assertion flips to memory/Phase 8)
- **Shell services**: `sdk-modules.ts` (+`createNotesModule`, registered as `notes`) · `plugin-service.ts` (+notes sandbox factory, gated on `notes.read`) · `command-service.ts` (+`app:open-notepad`, `app:open-sticky-notes`) · `search-service.ts` (+notes provider: Ctrl+K finds notes and opens the Notepad) · `database-service.ts` (unchanged — the Phase 3 repositories were already wired)
- **Boot**: `startup-service.ts` (Stage 9 `productivity`: notes + sticky services resolve their ports and preload; fail-safe degradation) · `packages/state/src/shell-store.ts` (+`productivity` boot stage) · `layouts/BootSplash.tsx` (+stage label) · `stores/index.ts` (exports)
- **Shell UI**: `host/system-apps.tsx` (+`titan.notepad` v0.7.0, +`titan.sticky-notes` v0.7.0) · `components/sidebar/Sidebar.tsx` (+Notepad, +Sticky Notes nav, enabled) · `components/dock/Dock.tsx` + `views/AppCatalogView.tsx` (+file-text/sticky-note icons) · `views/AppCatalogView.tsx` (−"Phase 7 · Notepad" coming-soon badge) · `views/WelcomeView.tsx` (milestone copy)
- **Tests/harness**: `test/harness.tsx` (productivity service resets) · `__tests__/shell-components.test.tsx` (nav includes Notepad/Sticky Notes + opens both apps)
- **Tooling**: `eslint.config.js` (`scripts/**` ignored, matching `apps/*/scripts/**`)
- **Docs**: `README.md` (Phase 7 status/capabilities/verification) · `docs/ARCHITECTURE.md` (boot diagram, productivity section, testing inventory, not-here-yet list)

## Architecture decisions (within the lock)

1. **The Phase 3 repositories are the storage, unchanged** — no new
   migration, no schema edit: Notepad and Sticky Notes run entirely over
   `NoteRepository` (versions, FTS5, soft delete/restore) and
   `StickyNoteRepository` (geometry, colour, pinned-first board), exactly
   as the user-facing phase brief pinned ("on the Phase 3 repositories").
   Only repositories touch SQL (007 §2); the apps go through
   notes-service → NotesPort → repository.
2. **NotesPort / StickyNotesPort are the Phase 7 swap points** — mirroring
   SessionStorage (P3), PluginStore (P4), MetricStore (P5) and
   DashboardStore (P6): service-defined ports, SQLite adapters over the
   repositories, in-memory adapters when the database cannot open. The apps
   degrade honestly; the boot never bricks.
3. **Monaco loads as a lazy island** — the editor bundle and its worker
   island are dynamically imported, so the shell boot graph and every test
   graph stay clean; jsdom never transforms the worker module. The worker
   entries are in-project shims because monaco's package `exports` map does
   not resolve `?worker`-suffixed bare imports — the shims keep Vite's
   worker plugin owning the three worker chunks for dev, build and the
   Tauri host. If the editor cannot load, a real textarea keeps editing,
   autosave and search working (017: honest fallback, no dead surface).
4. **Autosave is debounced at the store, persisted at the service** — 800 ms
   after the last keystroke the store writes a minimal patch (only changed
   fields) through the service into SQLite; every content change appends a
   `note_versions` snapshot and publishes `NOTE_VERSION_CREATED`.
   Switching notes flushes a dirty draft first, so keystrokes are never
   dropped; a cleared title saves as "Untitled" instead of fighting the
   schema's non-empty constraint.
5. **Sticky events stay out of the bus** — the 005 event catalog defines
   `NOTE_CREATED/UPDATED/DELETED/NOTE_VERSION_CREATED` and no sticky-note
   events; sticky mutations are audited through the repository audit sink
   instead of inventing catalog entries outside the spec.
6. **Sticky drag/resize never write during the gesture** — the card keeps
   an in-card live preview and persists the final geometry once, on
   pointer release; the store clamps to the schema bounds and the
   repository owns the pinned-first ordering. New stickies place on a
   non-overlapping cascade grid so the board never stacks cards.
7. **`TitanAPI.notes` ships with the phase** — list/get/create/update/
   remove/restore/search/versions behind the sandbox's `notes.read` gate
   (003 §§16-18); `notes` left `FUTURE_MODULES`, so plugins now reach real
   notes instead of a scheduled-phase error.

## Definition-of-done checklist (016 Phase 7)

- ✅ Notepad app operational (Monaco, File Save, Autosave, Search Notes)
- ✅ Sticky Notes app operational (Create, Edit, Delete, Pin, Colour)
- ✅ Persistent Notes (e2e across reloads; integration across restarts)
- ✅ Monaco honest fallback (textarea, unit-proven)
- ✅ Events on the shared bus (NOTE_* catalog)
- ✅ TitanAPI.notes live for plugins, permission-gated
- ✅ Sidebar/dock/catalog/palette/global-search entries for both apps
- ✅ Build / type check / lint / unit / integration / e2e all green

## Known notes

- The browser driver persists the SQLite image to IndexedDB
  asynchronously after every commit (Phase 3 behavior); an unload within
  that flush window can lose the last write. Phase 6's dashboard shares
  this characteristic; the e2e settles the flush window before
  reload-racing assertions. A beforeunload/pagehide flush belongs to the
  persistence layer's owning phase, not to Phase 7.
- The sidebar's "Plugins" entry still carries its Phase 4 badge (disabled)
  even though the plugin framework shipped — a leftover from the Phase 4
  sidebar pass, out of this phase's scope; the app itself is fully
  reachable (dock, catalog, palette).
- Notepad follow-ups scoped to later phases: folder surface
  (`folder_id` is schema-ready), attachment UI (repository-ready), version
  restore UI (versions are exposed through the service and
  `TitanAPI.notes.versions`), rich Markdown preview.
- Sticky-note drag is pointer-based; keyboard-accessible geometry moves
  (arrow keys) would be an a11y follow-up.

## Remaining work (by phase, per the 016 roadmap)

- Phase 8 — Memory engine (Qdrant, embeddings, memory graph, semantic
  search) — the sidebar's Memory entry waits for it.
- Phase 9-12 — Project engine, agents, marketplace, production hardening
  (benchmarks included).

NEXT RECOMMENDED PHASE: Phase 8 — Memory Engine (Agentic Memory System)
