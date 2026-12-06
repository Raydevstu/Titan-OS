# infrastructure

External systems below the core layer (006): database access, and later
qdrant, websocket, ipc, filesystem, encryption, backup. Only repositories
access storage (007 section 2 DATABASE RULES).

## database/ — @titan/infrastructure-database (Phase 3)

The persistence layer: SQLite providers, migration runner, repositories,
health checks, encryption and backups. Consumed by app services only.

- `src/provider/` — `SqlDriver` port; `NodeSqliteDriver` (node:sqlite, WAL,
  file-backed; subpath `./node`) and `BrowserSqliteDriver` (official SQLite
  WASM with FTS5; subpath `./browser`); image stores (memory, IndexedDB).
- `src/migrations/` — registry (Vite `?raw` bundles of database/migrations)
  and the checksum-tracked `MigrationRunner` with corruption detection and
  rollback.
- `src/repositories/` — user, workspace, note, sticky_note, dashboard
  repositories over the shared base (soft delete, pagination, audit).
- `src/crypto/` — AES-256-GCM column cipher + key providers (WebCrypto).
- `src/health/` — structured database health checks (004 section 13 targets).
- `src/backup/` — snapshot service with 24/30/12 retention + auto-backup queue.
- `src/adapters/` — `SqliteSessionStorage` (the core SessionStorage swap
  point) and `SqliteStateStorage` (zustand persist → encrypted settings).
