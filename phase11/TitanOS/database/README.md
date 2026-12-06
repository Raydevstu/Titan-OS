# database

Migrations, seed data, schemas (004-Database-Spec, 007-Database-Migrations-
and-Repository-Layer-Spec).

## migrations/

Sequential, immutable, checksum-tracked SQL migrations. Phase 3 ships the
016 MVP set; later phases append 0006+ (007 section 4 full list).

| Migration | Creates | Notes |
| --- | --- | --- |
| `0001_core` | `schema_migrations`, `users`, `settings`, `system_metadata` | encryption + system metadata (007 §7) |
| `0002_workspaces` | `workspaces`, `workspace_sessions` | `workspace_name_idx`, `workspace_default_idx`; sessions cascade on workspace delete |
| `0003_notes` | `notes`, `note_versions`, `note_attachments`, `notes_fts` | FTS5 external-content index kept in sync by triggers; notes use soft delete (`deleted_at`) |
| `0004_sticky_notes` | `sticky_notes` | desktop geometry, colors, pinning |
| `0005_dashboard` | `dashboards`, `dashboard_widgets` | JSON layout storage (007 §11) |

Each `<id>.sql` has a matching `<id>.down.sql` rollback script. The runner
(`@titan/infrastructure-database`) executes them strictly in order, records
an FNV-1a checksum of the up-script in `schema_migrations`, refuses to run
when an applied migration's checksum changed (tampering), and supports
rolling back n steps or fully. The registry test suite verifies the bundled
registry and these on-disk files stay identical.

Conventions: snake_case tables, TEXT primary keys (UUID v7), INTEGER
timestamps in Unix epoch milliseconds, `created_at`/`updated_at` indexes on
every table, foreign keys enforced (ON DELETE CASCADE for owned rows).
