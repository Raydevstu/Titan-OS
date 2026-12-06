-- 0005_dashboard (007 section 11 / 004 section 6)
-- Creates: dashboards, dashboard_widgets. Widget positioning, state and
-- layouts are stored as JSON (007 section 11: JSON storage allowed).

CREATE TABLE IF NOT EXISTS dashboards (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    layout      TEXT NOT NULL DEFAULT '{}',
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dashboards_created_at ON dashboards (created_at);
CREATE INDEX IF NOT EXISTS idx_dashboards_updated_at ON dashboards (updated_at);

CREATE TABLE IF NOT EXISTS dashboard_widgets (
    id            TEXT PRIMARY KEY,
    dashboard_id  TEXT NOT NULL,
    widget_type   TEXT NOT NULL,
    widget_config TEXT NOT NULL DEFAULT '{}',
    position      TEXT NOT NULL DEFAULT '{"x":0,"y":0}',
    size          TEXT NOT NULL DEFAULT '{"w":1,"h":1}',
    created_at    INTEGER NOT NULL,
    FOREIGN KEY (dashboard_id) REFERENCES dashboards (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_dashboard_widgets_dashboard_id ON dashboard_widgets (dashboard_id);
CREATE INDEX IF NOT EXISTS idx_dashboard_widgets_created_at ON dashboard_widgets (created_at);
