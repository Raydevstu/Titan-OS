-- 0004_sticky_notes (016-MVP-Implementation-Roadmap Phase 3 / 004 section 6)
-- Creates: sticky_notes (Alpha sticky-notes app backing table).

CREATE TABLE IF NOT EXISTS sticky_notes (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL DEFAULT '',
    content    TEXT NOT NULL DEFAULT '',
    color      TEXT NOT NULL DEFAULT 'yellow'
        CHECK (color IN ('yellow', 'blue', 'green', 'pink', 'purple', 'orange')),
    position_x INTEGER NOT NULL DEFAULT 0,
    position_y INTEGER NOT NULL DEFAULT 0,
    width      INTEGER NOT NULL DEFAULT 220,
    height     INTEGER NOT NULL DEFAULT 220,
    pinned     INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sticky_notes_created_at ON sticky_notes (created_at);
CREATE INDEX IF NOT EXISTS idx_sticky_notes_updated_at ON sticky_notes (updated_at);
CREATE INDEX IF NOT EXISTS idx_sticky_notes_pinned ON sticky_notes (pinned);
