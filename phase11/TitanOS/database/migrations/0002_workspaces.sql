-- 0002_workspaces (007 section 8 / 004-Database-Spec section 6)
-- Creates: workspaces, workspace_sessions.
-- Purpose: workspace persistence, layout recovery, session management.

CREATE TABLE IF NOT EXISTS workspaces (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    theme           TEXT NOT NULL DEFAULT 'titan-dark',
    layout_state    TEXT,
    dashboard_state TEXT,
    is_default      INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS workspace_name_idx ON workspaces (name);
CREATE INDEX IF NOT EXISTS workspace_default_idx ON workspaces (is_default);
CREATE INDEX IF NOT EXISTS idx_workspaces_created_at ON workspaces (created_at);
CREATE INDEX IF NOT EXISTS idx_workspaces_updated_at ON workspaces (updated_at);

CREATE TABLE IF NOT EXISTS workspace_sessions (
    id            TEXT PRIMARY KEY,
    workspace_id  TEXT NOT NULL,
    opened_apps   TEXT NOT NULL DEFAULT '[]',
    active_tabs   TEXT NOT NULL DEFAULT '[]',
    layout_state  TEXT NOT NULL DEFAULT '{}',
    last_accessed INTEGER NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS workspace_sessions_workspace_uq
    ON workspace_sessions (workspace_id);
CREATE INDEX IF NOT EXISTS idx_workspace_sessions_last_accessed
    ON workspace_sessions (last_accessed);
