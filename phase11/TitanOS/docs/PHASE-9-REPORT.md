# TitanOS — Phase 9 Completion Report

**Phase:** 9 — Project Management Engine (016-MVP-Implementation-Roadmap)
**Date:** 2026-12-06
**Governing specs:** 016-MVP-Implementation-Roadmap (Phase 9 definition: Projects · Tasks · Milestones · Kanban · Roadmap · Dependencies; acceptance: **Project Lifecycle Operational**), 012-Project-and-Work-Management-Engine-Spec (the whole engine: sections 6-23 objects and workflows, 25-26 project intelligence + decision tracking, 27 progress, 28 risk, 17 roadmap, 18 sprint, 19 Kanban, 30 dashboard surfaces, 34 events, 35 search, 37 health, 38 permissions, 41 definition of done), 004-Database-Spec + 007-Migrations-and-Repository-Layer-Spec (migration 0009, repository guarantees), 005-Event-Bus-and-IPC-Spec + 012 §34 (project event catalog), 003-Plugin-SDK-Spec (TitanAPI.projects / TitanAPI.tasks, `projects.read` / `tasks.read` sandbox gating), 008-Core-Shell-Implementation-Spec (boot sequence), 006-Monorepo-and-Codebase-Architecture-Spec (layering: app → service → repository → database)

## Scope delivered (016 Phase 9 definition + 012 §41 Definition of Done)

Generate: Projects (full lifecycle DRAFT → … → COMPLETED/ARCHIVED) · Tasks (the §11 workflow across 7 board columns) · Milestones (PLANNED → IN_PROGRESS → REACHED) · Kanban (drag-and-drop board + persisted column positions) · Roadmap (quarterly / monthly / weekly timeline groups) · Dependencies (typed directed edges with cycle rejection). Plus the 012 engine subsystems the phase's features run on: sprints (§18) with velocity / burndown / completion analytics, agent assignments (§§22-23), the Progress Engine (§27), the Risk Engine (§28), the Project Health Score (§37), readiness computation (§§14-15) and the Project Intelligence wiring (§§25-26: project / task / decision memories captured into the Phase 8 memory engine, tagged `project:<id>`).

## Verification results

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | PASS — clean |
| Type check | `pnpm typecheck` | PASS — 21/21 workspace packages (strict, noEmit; `@titan/core-project-engine` joined) |
| Build | `pnpm build` | PASS — tsc + Vite production build |
| Unit tests | `pnpm test` | PASS — 39 test tasks, 463 tests + 35 integration green: new `@titan/core-project-engine` suite 13 tests, infrastructure +31 (project/task/milestone/sprint repositories), validation +1 (012 §6-23 schemas), shell 102 (13 new project tests over the real jsdom SQLite engine) |
| Integration | `vitest -c vitest.integration.config.ts` | PASS — 35/35 (31 previous + 4 new: 0009 schema on a fresh database, the full lifecycle with dependency cycle rejection + FTS5 + agent assignments surviving a full client restart, soft delete/restore + in-memory degradation, 0009 rollback + re-apply on a real file) |
| E2E | `pnpm e2e` | PASS — 27/27 Playwright specs (2 new: the full project lifecycle across a reload with the milestone/sprint/board/roadmap/decision surfaces, cyclic dependency rejection in the board detail panel; 25 previous specs still green) |
| Rust workspace | `src-tauri` | unchanged this phase; compiles via CI (no Rust surface touched) |

### Acceptance evidence (016 Phase 9 criteria)

- **Project Lifecycle Operational** — the e2e drives the whole lifecycle through the real Projects app: create project → name it ACTIVE through the detail editor → create a milestone with target date → create + start a sprint → add two tasks on the board → walk one through Backlog → Ready → In Progress → Done → read 35% blended progress on the Intelligence tab → record a decision → verify roadmap groups + quarterly granularity → **reload the page** → project, milestone, sprint, both task cards and the done status all persist through the SQLite image in IndexedDB. The integration suite proves the same lifecycle against real database files on disk across a full client *process* restart (WAL mode, file-backed image store), including FTS5 search hits after the restart.
- **Projects** (012 §6-9) — CRUD over migration 0009 with the §7 status set, §8 priorities, §9 categories; soft delete doubles as ARCHIVED, restore included; FTS5 search (§35).
- **Tasks** (012 §10-13) — the §11 workflow (BACKLOG/READY/IN_PROGRESS/BLOCKED/REVIEW/TESTING/DONE/ARCHIVED) with §12 priorities and §13 types; estimates in hours, due dates, sprint and milestone references; Kanban `position` re-sequencing at the target column's end on every status change.
- **Kanban** (012 §19) — seven board columns rendered from the §11 workflow; native drag-and-drop cards (plus ← → buttons and a status select for a11y and tests); per-column counts; empty-state honesty; the board never renders archived cards.
- **Dependencies** (012 §14-15) — typed directed edges (BLOCKS/REQUIRES/RELATED/DUPLICATES/SUBTASK_OF) with self-edge and duplicate rejection at the boundary; **cycles over the scheduling edges (BLOCKS/REQUIRES) are rejected before they reach storage** (repository walk + engine-level `createsCycle`); the readiness panel shows which tasks are unblocked (§§14-15); e2e-verified honest cycle error surfacing.
- **Milestones** (012 §16) — CRUD with target dates, PLANNED → IN_PROGRESS → REACHED transitions publishing `MILESTONE_REACHED`.
- **Roadmap** (012 §17) — quarterly / monthly / weekly granularity over the anchor set (task due dates, milestone target dates, sprint windows), sprint dedup inside a group, e2e-verified group switching.
- **Sprints** (012 §18) — create (window validation: end after start), start (`SPRINT_STARTED`), complete (`SPRINT_COMPLETED`); velocity (done/elapsed-day), burndown (remaining per sprint day) and completion-rate analytics surfaced on the Intelligence tab.
- **Agent Assignment** (012 §§22-23) — agent ids + instructions recorded per task with duplicate rejection; assignments survive restarts (integration-proven). Agents execute in Phase 10; the UI says so honestly.
- **Analytics / Project Intelligence** (012 §§27-28, 37) — the Progress Engine (tasks 70% / milestones 30% blend), the Risk Engine (missed deadlines, blocked tasks, stalled projects, dependency bottlenecks → 0-100 score + findings) and the Project Health Score (completion 55% / blocked work 20% / missed deadlines 15% / stall 10% → HEALTHY/WATCH/AT_RISK/CRITICAL) — all unit-tested with a fixed clock, integration-tested at the arithmetic level (33% completion + one blocked of two open → AT_RISK 48/100) and e2e-verified through the UI.
- **Project Memory Integration** (012 §§25-26) — project creation captures a PROJECT memory, task completion a TASK memory, and decisions (decision + rationale + alternatives) DECISION memories into the Phase 8 engine, all tagged `project:<id>`; the Intelligence tab lists the project's memory log. Integration- and e2e-verified.

## Definition of Done cross-check (012 §41)

Project CRUD ✅ · Task Management ✅ · Kanban ✅ · Milestones ✅ · Roadmaps ✅ · Sprint Management ✅ · Dependency Tracking ✅ · Agent Assignment ✅ · Analytics ✅ · Project Intelligence ✅

## Files created

**Core engine (`core/project-engine/`, new package `@titan/core-project-engine`):**
`src/engine.ts` (ProjectEngine + pure functions: `progressOf` §27, `assessRisk` §28, `computeHealth` §37, `buildBoard` §19, `buildRoadmap` §17 with quarterly/monthly/weekly unit math, `sprintAnalytics` §18 with velocity + burndown, `readinessMap` + `isTaskReady` + `createsCycle` §§14-15) · `src/in-memory.ts` (InMemoryProjectDataPort fallback) · `src/index.ts` · `src/engine.test.ts` (13 tests) · `package.json`, `tsconfig.json`, `vitest.config.ts`

**Persistence (infrastructure/database):**
`src/repositories/project_repository.ts` (§§6-9 lifecycle + filters + FTS5 `searchProjects` + soft delete/restore) · `src/repositories/task_repository.ts` (§§10-13 workflow + Kanban position management + filters + FTS5 `searchTasks` + `task_dependencies` with cycle rejection on BLOCKS/REQUIRES + `agent_assignments` with duplicate rejection) · `src/repositories/milestone_repository.ts` (§16) · `src/repositories/sprint_repository.ts` (§18 + `findActiveSprint`) · tests `project_repository.test.ts` (9), `task_repository.test.ts` (13)

**Migration:** `database/migrations/0009_project.sql` (projects, tasks, task_dependencies, milestones, sprints, agent_assignments with CHECK constraints on every §6-23 enum + foreign keys + indexes + `projects_fts` / `tasks_fts` FTS5 with sync triggers) · `database/migrations/0009_project.down.sql`

**Shell app:** `src/services/project-service.ts` (the ProjectDataPort swap point: SqliteProjectPort over the four Phase 9 repositories, InMemoryProjectDataPort otherwise; the 012 §34 event catalog; §§25-26 memory capture wiring) · `src/stores/project-store.ts` (workspace mirror: projects, tasks, milestones, sprints, dependencies, assignments, board, roadmap, progress/health/risk, project memories, stats) · `src/views/ProjectView.tsx` (Projects / Board / Roadmap / Intelligence tabs: project rail + detail editor + milestone & sprint panels, drag-and-drop Kanban + task editor + dependency + agent-assignment + readiness panels, granularity switch + grouped timeline, progress/health/risk/velocity/decision-log cards) · `src/__tests__/projects.test.tsx` (13 tests)

**Tests + tooling:** `tests/integration/projects.test.ts` (4 real-file tests incl. the full-restart lifecycle) · `tests/e2e/projects.spec.ts` (2 specs) · `scripts/capture-phase9.mjs` (delivery screenshots 18-19)

**Docs:** `docs/PHASE-9-REPORT.md` (this file)

## Files modified

- **Types/contracts**: `packages/types/src/project.ts` (new — the full 012 domain model: Project/Task/TaskDependency/Milestone/Sprint/AgentAssignment/ProjectDecision, §27 progress, §28 risk findings, §37 health, §19 board columns, §17 roadmap model, §18 sprint analytics, create/update inputs, `ListTasksFilter`/`ListProjectsFilter`, `ProjectDataPort`) · `packages/types/src/index.ts` (+export) · `packages/types/src/events.ts` (+012 §34 catalog: `PROJECT_CREATED`, `PROJECT_UPDATED`, `MILESTONE_CREATED`, `MILESTONE_REACHED`, `SPRINT_STARTED`, `SPRINT_COMPLETED`) · `packages/types/src/plugin.ts` (+`tasks.read`, `tasks.write`, `sprints.manage`, `roadmaps.manage` permissions, 012 §38)
- **Validation**: `packages/validation/src/project.ts` (new — zod schemas for every entity + input, sprint window and self-edge refinements) · `packages/validation/src/index.ts` (+exports) · `packages/validation/src/validation.test.ts` (+012 §6-23 suite)
- **Infrastructure**: `infrastructure/database/src/index.ts` (+4 repository exports) · migrations registry (+0009_project) · `src/migrations/runner.test.ts`, `src/client.test.ts`, `src/health/health.test.ts`, `src/provider/browser-driver.test.ts` (9-migration expectations) · `apps/shell/src/services/database-service.ts` (+projects/tasks/milestones/sprints wiring on `ShellDatabase`)
- **Shell**: system apps (+`titan.projects`), Dock icon map (+`folder-kanban`), Sidebar (Projects enabled — no more Phase 9 badge), command palette (+`app:open-projects`), search service (+projects + tasks providers), SDK modules (+`createProjectsModule` / `createTasksModule`), plugin sandbox (+`tasks.read` gating, +projects/tasks factories), startup service (Stage 11 `projects` boot), shell store (+`projects` boot stage), BootSplash (+stage label), Welcome/AppCatalog phase copy, test harness (+project reset)
- **SDK**: `packages/sdk/src/modules.ts` (+`TitanProjectsModule`, `TitanTasksModule`), `module-types.ts`, `titan-api.ts` (+`projects`, `tasks` accessors), `future-modules.ts` (projects/tasks left the map — now `ai: 10`, `benchmarks: 12`, …), `sdk.test.ts` (phase-10 assertion), `index.ts`
- **Root**: `package.json` (+`@titan/core-project-engine` workspace dep for the integration suite) · `tests/integration/persistence.test.ts` (9-migration + Phase 9 table expectations) · `database/migrations/README.md`

## Architecture compliance

- **App → Service → Repository → Database** (007 §2): the view/store never touch storage; `project-service` owns the swap point, exactly mirroring NotesPort (P7) and MemoryDataPort (P8).
- **Only repositories execute SQL**: all Phase 9 SQL lives in the four repositories.
- **Event bus only** (005): no direct cross-service calls; the §34 catalog flows on the shared bus.
- **Apps depend only on packages/core/sdk**: the Projects app consumes `@titan/core-project-engine` + `@titan/types` + `@titan/ui`, never another app.
- **Zod at the boundary** (006 §24): every write validates before it reaches SQL.
- **Honest degradation**: no database → in-memory port, the engine keeps working; cycle/duplicate rejections surface as honest errors, never silent drops.
