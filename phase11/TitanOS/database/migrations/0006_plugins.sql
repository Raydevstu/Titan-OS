-- 0006_plugins (007 section 4 / 004-Database-Spec plugin schema / 003 section 7)
-- Creates: plugins, plugin_permissions, plugin_metrics.
-- Purpose: Phase 4 plugin framework persistence - installed records,
-- permission grants and sandbox metrics samples.

CREATE TABLE IF NOT EXISTS plugins (
    id             TEXT PRIMARY KEY,
    plugin_id      TEXT NOT NULL,
    version        TEXT NOT NULL,
    name           TEXT NOT NULL,
    manifest_json  TEXT NOT NULL,
    state          TEXT NOT NULL DEFAULT 'installed',
    enabled        INTEGER NOT NULL DEFAULT 1,
    health_score   INTEGER NOT NULL DEFAULT 100,
    installed_at   INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS plugins_plugin_id_uq ON plugins (plugin_id);
CREATE INDEX IF NOT EXISTS idx_plugins_enabled ON plugins (enabled);
CREATE INDEX IF NOT EXISTS idx_plugins_state ON plugins (state);
CREATE INDEX IF NOT EXISTS idx_plugins_updated_at ON plugins (updated_at);

CREATE TABLE IF NOT EXISTS plugin_permissions (
    id          TEXT PRIMARY KEY,
    plugin_id   TEXT NOT NULL,
    permission  TEXT NOT NULL,
    granted     INTEGER NOT NULL DEFAULT 1,
    created_at  INTEGER NOT NULL,
    FOREIGN KEY (plugin_id) REFERENCES plugins (plugin_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS plugin_permissions_uq
    ON plugin_permissions (plugin_id, permission);
CREATE INDEX IF NOT EXISTS idx_plugin_permissions_granted ON plugin_permissions (granted);

CREATE TABLE IF NOT EXISTS plugin_metrics (
    id            TEXT PRIMARY KEY,
    plugin_id     TEXT NOT NULL,
    memory_usage  REAL,
    cpu_usage     REAL,
    error_count   INTEGER NOT NULL DEFAULT 0,
    response_time REAL,
    invocations   INTEGER NOT NULL DEFAULT 0,
    subscriptions INTEGER NOT NULL DEFAULT 0,
    published     INTEGER NOT NULL DEFAULT 0,
    timestamp     INTEGER NOT NULL,
    FOREIGN KEY (plugin_id) REFERENCES plugins (plugin_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_plugin_metrics_plugin_ts
    ON plugin_metrics (plugin_id, timestamp DESC);
