-- 0001_core (rollback)
-- Removes the core tables. schema_migrations is dropped last so the
-- migration runner can remove its own tracking row inside the rollback
-- transaction before the table disappears.

DROP TABLE IF EXISTS system_metadata;
DROP TABLE IF EXISTS settings;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS schema_migrations;
