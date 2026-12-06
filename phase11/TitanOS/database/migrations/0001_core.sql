-- 0001_core (007-Database-Migrations-and-Repository-Layer-Spec section 7)
-- Creates: schema_migrations, users, settings, system_metadata.
-- Contains: core indexes, encryption metadata, system metadata.
-- Conventions (004-Database-Spec sections 5-6):
--   * snake_case tables, TEXT primary keys (UUID v7), INTEGER epoch-ms timestamps.

CREATE TABLE IF NOT EXISTS schema_migrations (
    id          TEXT PRIMARY KEY,
    version     TEXT NOT NULL,
    checksum    TEXT NOT NULL,
    executed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS schema_migrations_executed_at_idx
    ON schema_migrations (executed_at);

CREATE TABLE IF NOT EXISTS users (
    id           TEXT PRIMARY KEY,
    username     TEXT NOT NULL,
    email        TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    avatar       TEXT,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS users_username_uq ON users (username);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users (created_at);
CREATE INDEX IF NOT EXISTS idx_users_updated_at ON users (updated_at);

CREATE TABLE IF NOT EXISTS settings (
    id         TEXT PRIMARY KEY,
    key        TEXT NOT NULL,
    value      TEXT,
    category   TEXT NOT NULL DEFAULT 'general',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS settings_key_uq ON settings (key);
CREATE INDEX IF NOT EXISTS idx_settings_created_at ON settings (created_at);
CREATE INDEX IF NOT EXISTS idx_settings_updated_at ON settings (updated_at);

-- System + encryption metadata (007 section 7). Rows include the AES-256
-- cipher description, KDF parameters and the TitanOS schema epoch; the
-- persistence layer maintains them at database-open time.
CREATE TABLE IF NOT EXISTS system_metadata (
    key        TEXT PRIMARY KEY,
    value      TEXT,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_system_metadata_updated_at ON system_metadata (updated_at);
