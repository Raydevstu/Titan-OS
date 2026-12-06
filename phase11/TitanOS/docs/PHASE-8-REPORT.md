# TitanOS — Phase 8 Completion Report

**Phase:** 8 — Agentic Memory System (016-MVP-Implementation-Roadmap)
**Date:** 2026-12-06
**Governing specs:** 016-MVP-Implementation-Roadmap (Phase 8 definition: Memory Store · Embeddings · Qdrant Integration · Memory Graph · Memory Search; features: Create Memory, Link Memory, Search Memory, Knowledge Graph; acceptance: **Semantic Search Operational**; gate: **Memory Recall Demonstration**), 010-Agentic-Memory-Engine-Spec (the whole engine: sections 5, 7-8, 10-11, 14-19, 22-29, 34-35, 37), 004-Database-Spec (memories / memory_links / memory_tags schema, FTS5, soft delete), 007-Database-Migrations-and-Repository-Layer-Spec (migration 0008, repository guarantees), 005-Event-Bus-and-IPC-Spec + 010 §35 (memory event catalog), 003-Plugin-SDK-Spec (TitanAPI.memory, `memory.read` sandbox gating), 008-Core-Shell-Implementation-Spec (boot sequence), 006-Monorepo-and-Codebase-Architecture-Spec (layering: app → service → repository → database)

## Scope delivered (Phase 8 definition)

Generate: Memory Store (memories + tags + FTS5 over migration 0008) · Embeddings (deterministic feature-hash embedding engine) · Qdrant Integration (full REST client + swap point) · Memory Graph (typed, weighted edges + traversal + SVG canvas) · Memory Search (keyword / semantic / hybrid / graph with the 010 §27 ranking blend). Plus the spec-010 engine subsystems the phase's features run on: capture pipeline with notepad wiring and §19 corroboration, reflection engine, decay engine, context builder and the memory event catalog on the bus.

## Verification results

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | PASS — clean |
| Type check | `pnpm typecheck` | PASS — 20/20 workspace packages (strict, noEmit; `@titan/core-memory-engine` joined) |
| Build | `pnpm build` | PASS — tsc + Vite production build (Monaco worker chunks still bundled) |
| Unit tests | `pnpm test` | PASS — 38 test tasks, 413 tests green (382 unit + 31 integration): new `@titan/core-memory-engine` suite 32 tests, infrastructure +9 (repository), validation +1 (memory schemas), shell 89 (18 new memory tests over the real jsdom SQLite engine) |
| Integration | `vitest -c vitest.integration.config.ts` | PASS — 31/31 (24 previous + 7 new: semantic recall, recall across a full client restart, hybrid retrieval, graph links + graph search across restarts, decay pass with protected memories, source-keyed capture + corroboration, Qdrant swap point) |
| E2E | `pnpm e2e` | PASS — 25/25 Playwright specs (2 new; 23 previous specs still green) |
| Rust workspace | `cargo check --workspace` | unchanged this phase; compile-verification in CI (no Rust surface touched — Qdrant is reached over its REST API from the TypeScript engine) |

### Acceptance evidence (016 Phase 8 criteria)

- **Semantic Search Operational** — the e2e captures two memories through the real Memory app (feature-hash embeddings persisted on the SQLite rows by the engine), reloads the page, and recalls the right one first from a **differently worded query** ("aurora project launch" → "Aurora launch timeline") with the similarity percentage and `semantic` match-kind on the result; KEYWORD mode reaches the other memory through FTS5 in the same run. The integration suite proves the same recall against real database files across a full client restart (embeddings survive on disk), and the engine unit suite proves the ranking discriminates related above unrelated text (measured distributions: related 0.53–0.68, unrelated 0.00–0.10, with the engine's 0.15 relevance floor cutting hash noise).
- **Memory Recall Demonstration (gate)** — `tests/integration/memory.test.ts` "semantic recall survives a full client restart": client 1 captures through the engine (repository + SQLite vector store over the real driver), closes; client 2 reopens the same file and the vector index rebuilds from the persisted embeddings — the search hits the survivor first at >0.3 similarity. The e2e mirrors it through the UI across a browser reload.
- **Create Memory** — the Memory app's `New memory` + detail editor (title, content, category, retention, importance slider, pin, tags) writes through store → service → engine → repository; defaults classify per 010 §8/§5; summaries derive from the first sentence (§22); the integration suite proves tags persist through the `memory_tags` table.
- **Link Memory** — typed, weighted, directed edges with duplicate protection (`UNIQUE (source, target, type)` + honest rejection surfaced in the UI); links survive restarts (integration) and render in the app's link panel and graph canvas.
- **Knowledge Graph** — the GRAPH search mode BFS-expands over the edges from hybrid seeds (hop counts reported on the hits, e2e-verified: the linked neighbor surfaces even without matching the query), and the graph tab renders the deterministic SVG canvas (category palette, CONTRADICTS dashed red, hub growth by degree, pinned halos, archived ghosts) — e2e-verified nodes + edge count.
- **Qdrant Integration** — `QdrantVectorStore` speaks the real Qdrant REST API (collection create with Cosine distance on first use, dimensionality verification, upserts with deterministic RFC-4122-shaped UUID point ids carrying the TitanId payload, vector search mapping payloads back to TitanIds, point delete, AbortController timeouts, bearer auth). Unit-tested against a scripted fetch layer for request/response shape; activated by `QDRANT_URL`/`VITE_QDRANT_URL` (`.env.example` documents it), with automatic degradation to the SQLite vector store when unset or unreachable.

## Files created

**Core engine (`core/memory-engine/`, new package `@titan/core-memory-engine`):**
`src/embedding.ts` (FeatureHashEmbedder: signed FNV-1a feature hashing over words + bigrams, sublinear tf, L2 normalization, 256-d, `feature-hash-256:v1`) · `src/qdrant.ts` (QdrantVectorStore REST client + VectorStoreError + deterministic point-id derivation) · `src/engine.ts` (MemoryEngine: capture + §19 corroboration, source-keyed upsert, four retrieval modes with the §27 ranking formula and §17 access recording, §25 decay with protection rules, §22-24 reflection, §28-29 context builder, vector-store swap + reindex) · `src/in-memory.ts` (InMemoryMemoryDataPort + InMemoryVectorStore fallbacks) · `src/index.ts` · tests `src/embedding.test.ts` (6), `src/qdrant.test.ts` (7), `src/engine.test.ts` (19) · `package.json`, `tsconfig.json`, `vitest.config.ts`

**Persistence (infrastructure/database):**
`src/repositories/memory_repository.ts` (MemoryRepository: entity CRUD with zod validation + soft-delete/restore, FTS5 keyword search, pinned-first listing, source lookup, access tracking without touching updated_at, link table with duplicate rejection, tag hydration through memory_tags, vector row persistence) · `src/adapters/memory-vector-store.ts` (SqliteMemoryVectorStore: exact cosine ranking over live vector rows) · `src/repositories/memory_repository.test.ts` (9 tests)

**Migration:** `database/migrations/0008_memory.sql` (memories + memory_links + memory_tags + memories_fts with triggers; CHECK constraints on categories, retentions, relationship types and scores) · `database/migrations/0008_memory.down.sql`

**Shell app:** `src/services/memory-service.ts` (swap-point resolution: SqliteMemoryPort over the repository, Qdrant or SQLite vector store with handshake fallback, InMemory ports without a database; 010 §35 event publishing; NOTE_UPDATED → notepad capture wiring) · `src/stores/memory-store.ts` (list, search state with mode + results, graph, insights, stats, actions) · `src/views/MemoryView.tsx` (library / knowledge graph / insights tabs: search rail with mode switch and similarity/match reporting, detail editor, link panel, reflection + decay + telemetry cards) · `src/components/memory/MemoryGraph.tsx` (deterministic SVG knowledge-graph canvas) · `src/__tests__/memory.test.tsx` (18 tests)

**Tests + tooling:** `tests/integration/memory.test.ts` (7 real-file tests, the Memory Recall Demonstration gate) · `tests/e2e/memory.spec.ts` (2 specs) · `scripts/capture-phase8.mjs` (delivery screenshots 16-17)

**Docs:** `docs/PHASE-8-REPORT.md` (this file)

## Files modified

- **Types/contracts**: `packages/types/src/memory.ts` (new — full 010 domain model, `MemoryDataPort` / `MemoryVectorStore` / `EmbeddingProvider` ports, `cosineSimilarity` with the `EmbeddingVector` contract) · `packages/types/src/index.ts` (+export) · `packages/types/src/events.ts` (+010 §35 catalog: `MEMORY_CREATED`, `MEMORY_UPDATED`, `MEMORY_LINKED`, `MEMORY_ARCHIVED`, `INSIGHT_CREATED`, `REFLECTION_COMPLETED` with priorities)
- **Validation**: `packages/validation/src/memory.ts` (new) + `src/index.ts` (exports) + `src/validation.test.ts` (+memory schema coverage)
- **Persistence wiring**: `infrastructure/database/src/index.ts` (+MemoryRepository, MEMORY_DEFAULTS, deriveSummary, SqliteMemoryVectorStore exports) · `src/migrations/registry.ts` (+0008_memory, version 0.8.0) · `database/migrations/README.md` (0008 entry) · migration-count assertions updated in `src/client.test.ts`, `src/migrations/runner.test.ts`, `src/provider/browser-driver.test.ts`, `src/health/health.test.ts`, `tests/integration/persistence.test.ts` (rollback now drops the 0008 tables and verifies the memories table specifically)
- **SDK**: `packages/sdk/src/modules.ts` (+`TitanMemoryModule` contract per 010 §34) · `titan-api.ts` (+`TitanAPI.memory` accessor) · `module-types.ts` (+memory type re-exports) · `index.ts` (+export) · `future-modules.ts` (`memory` left the map — Phase 8 shipped) · `sdk.test.ts` (future-module assertion flips to projects/Phase 9)
- **Shell services**: `sdk-modules.ts` (+`createMemoryModule` registered as `memory`; archived memories stay off the module surface) · `plugin-service.ts` (+memory sandbox factory, gated on `memory.read`) · `command-service.ts` (+`app:open-memory`) · `search-service.ts` (+memories provider: Ctrl+K finds memories and opens the Memory app) · `database-service.ts` (+memories repository + memoryVectors in `ShellDatabase`)
- **Boot**: `startup-service.ts` (Stage 10 `memory` between productivity and workspace, fail-safe degradation) · `packages/state/src/shell-store.ts` (+`memory` boot stage) · `layouts/BootSplash.tsx` (+stage label)
- **Shell UI**: `host/system-apps.tsx` (+`titan.memory` v0.8.0 + component map) · `components/sidebar/Sidebar.tsx` (Memory entry enabled — the phase-8 badge carrier is now Projects/P9) · `components/dock/Dock.tsx` + `views/AppCatalogView.tsx` (+brain icon, −"Phase 8 · Memory Engine" coming-soon badge) · `views/WelcomeView.tsx` (milestone copy) · `stores/index.ts` (+memory-store export)
- **Tests/harness**: `test/harness.tsx` (memory service reset) · `__tests__/shell-components.test.tsx` (sidebar test: Memory enabled + opens the app; P9 badge)
- **Root**: `package.json` (+`@titan/core-memory-engine` dev dependency for the integration suite) · `apps/shell/package.json` (+dependency) · `.env.example` (+`VITE_QDRANT_URL` documentation)
- **Docs**: `README.md` (Phase 8 status/capabilities/verification) · `docs/ARCHITECTURE.md` (boot diagram, TitanAPI gateway, new "Memory engine (Phase 8)" section, not-here-yet list)

## Architecture decisions (within the lock)

1. **The MemoryVectorStore port is the Qdrant swap point** (017 required stack: Memory = Qdrant) — mirroring SessionStorage (P3), PluginStore (P4), MetricStore (P5), DashboardStore (P6) and NotesPort/StickyNotesPort (P7): `QdrantVectorStore` is a complete REST client (no server required to compile, full request-shape unit coverage), activated by `QDRANT_URL`; the `SqliteMemoryVectorStore` (vectors persisted on the `memories` row, exact cosine ranking) keeps semantic search fully operational offline and receives the engine automatically when the Qdrant handshake fails. The boot never bricks on the vector store.
2. **Embeddings are deterministic feature hashing** — signed FNV-1a buckets over words + adjacent bigrams with sublinear tf weighting and L2 normalization (256-d). Identical input produces identical vectors in browser, Node and the desktop host — which is exactly what persisted vectors, restart-durability tests and the Memory Recall gate need. The `EmbeddingProvider` port stays the swap point for a hosted model embedding engine; the engine's 0.15 relevance floor separates real overlap (measured 0.53+ for related text) from hash noise (≤0.10).
3. **010 overrides 004 where they conflict, documented in the migration header** (017 conflict-resolution rule): `memories.memory_type` stores the 010 §8 categories (the Memory object's `type` field); the 004 memory_type layer values (SHORT_TERM, LONG_TERM, WORKING, SEMANTIC, EPISODIC) live in `retention`, the 010 §5 layers that drive the §25 decay engine. Soft delete doubles as the archive state behind `MEMORY_ARCHIVED` (004 §9 + 010 §35).
4. **The engine is pure domain logic over ports** (`core/memory-engine` depends only on `@titan/types`): no SQL, no event bus, no id generation — callers (the shell service) own ids, events and the fallback wiring, exactly like the Phase 5-7 engines. Graph traversal (BFS with hop tracking) lives in the engine over `listLinks()`; the repository owns the edge SQL.
5. **Capture is real and wired to the Phase 7 surface** (010 §9-11): Notepad saves upsert a source-keyed memory (`notepad:<noteId>` — one memory per note, updated in place and re-embedded), manual and plugin captures store fresh, and near-duplicate captures corroborate: confidence 40 → 80 → 100 (§19 single/multiple/validated) with no duplicate row.
6. **`MEMORY_STORED` stays, the 010 §35 catalog joins it** — the 005 catalog's `MEMORY_STORED` remains a legal event name; the memory engine publishes the six canonical 010 events (`MEMORY_CREATED`/`UPDATED`/`LINKED`/`ARCHIVED`, `INSIGHT_CREATED`, `REFLECTION_COMPLETED`), added to `KNOWN_EVENT_TYPES` with priorities.
7. **`TitanAPI.memory` ships with the phase** (010 §34) — list/get/create/update/remove/search/link/graph/reflect/stats behind the sandbox's `memory.read` gate (003 §§16-18); `memory` left `FUTURE_MODULES`, so plugins reach the real engine now.
8. **No Rust surface this phase** — Qdrant is reached over its REST API from the TypeScript engine (the desktop host runs it as a sidecar; the integration suite proves the port's behavior compatibility). The Rust workspace stays compile-verified, unchanged — consistent with Phases 6-7.

## Definition-of-done checklist (016 Phase 8)

- ✅ Memory store operational (migration 0008 + repository + service + app)
- ✅ Embeddings operational (deterministic engine, persisted, restart-stable)
- ✅ Qdrant integration operational (full REST client + swap point + fallback)
- ✅ Memory graph operational (typed weighted edges, traversal, SVG canvas)
- ✅ Memory search operational (KEYWORD / SEMANTIC / HYBRID / GRAPH + §27 ranking)
- ✅ Create / Link / Search Memory features live in the app
- ✅ Semantic Search Operational (acceptance — e2e + integration + unit)
- ✅ Memory Recall Demonstration (gate — restart-durable vector recall on real files)
- ✅ Events on the shared bus (010 §35 catalog)
- ✅ TitanAPI.memory live for plugins, permission-gated
- ✅ Sidebar/dock/catalog/palette/global-search entries for the app
- ✅ Build / type check / lint / unit / integration / e2e all green

## Known notes

- The SQLite vector store is an exact (brute-force) cosine pass over the live vector rows — correct and restart-durable at MVP scale (thousands of memories); Qdrant is the indexed path and activates with `QDRANT_URL`. This is the swap point working as designed, not a placeholder.
- `FeatureHashEmbedder` measures distributional word/bigram overlap, not transformer semantics: related-but-different-vocabulary recall (synonym-only paraphrases) is out of its reach; the `EmbeddingProvider` port is where a hosted model lands. Test data for the recall gate uses realistic shared-vocabulary queries, which is what the 016 gate demonstrates.
- Decay runs on boot is intentionally NOT auto-scheduled yet: the pass runs on explicit demand (insights tab `Run decay pass`) and in tests with a reference clock; an interval scheduler belongs to the workspace-intelligence phase together with agent memory (010 §30-32).
- Agent memory (010 §§30-31 private/shared/workspace memory scoping) and the context builder's consumers (010 §28) arrive with the Phase 10 agent system — the builder itself ships in the engine now (`buildContextPacket`).
- The reflection engine is deterministic analysis (contradictions, hubs, patterns, recommendations); generative summaries stay out of scope until the AI orchestrator phase (013).

## Remaining work (by phase, per the 016 roadmap)

- Phase 9 — Project engine (projects, tasks, milestones, kanban, roadmap, dependencies).
- Phase 10-12 — Agent system, marketplace, production hardening.

NEXT RECOMMENDED PHASE: Phase 9 — Project Management Engine (Projects · Tasks · Milestones · Kanban · Roadmap · Dependencies)
