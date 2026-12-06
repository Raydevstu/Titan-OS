-- 0003_notes (007 section 9 / 004-Database-Spec section 6)
-- Creates: notes, note_versions, note_attachments + notes_fts (SQLite FTS5).
-- notes use soft delete (004 section 9): deleteNote() sets deleted_at.

CREATE TABLE IF NOT EXISTS notes (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL DEFAULT '',
    content    TEXT NOT NULL DEFAULT '',
    format     TEXT NOT NULL DEFAULT 'MD'
        CHECK (format IN ('TXT', 'MD', 'JSON', 'HTML', 'YAML', 'XML')),
    folder_id  TEXT,
    tags       TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS notes_title_idx ON notes (title);
CREATE INDEX IF NOT EXISTS notes_created_idx ON notes (created_at);
CREATE INDEX IF NOT EXISTS notes_updated_idx ON notes (updated_at);
CREATE INDEX IF NOT EXISTS idx_notes_folder_id ON notes (folder_id);
CREATE INDEX IF NOT EXISTS idx_notes_deleted_at ON notes (deleted_at);

CREATE TABLE IF NOT EXISTS note_versions (
    id         TEXT PRIMARY KEY,
    note_id    TEXT NOT NULL,
    version    INTEGER NOT NULL,
    content    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE,
    UNIQUE (note_id, version)
);

CREATE INDEX IF NOT EXISTS idx_note_versions_note_id ON note_versions (note_id);
CREATE INDEX IF NOT EXISTS idx_note_versions_created_at ON note_versions (created_at);

CREATE TABLE IF NOT EXISTS note_attachments (
    id         TEXT PRIMARY KEY,
    note_id    TEXT NOT NULL,
    file_name  TEXT NOT NULL,
    file_path  TEXT NOT NULL,
    file_size  INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (note_id) REFERENCES notes (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_note_attachments_note_id ON note_attachments (note_id);
CREATE INDEX IF NOT EXISTS idx_note_attachments_created_at ON note_attachments (created_at);

-- Full-text search (004 section 8): external-content FTS5 kept in sync
-- with notes through triggers; the repository joins back to notes and
-- filters soft-deleted rows.
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
    title,
    content,
    content='notes',
    content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS notes_fts_ai AFTER INSERT ON notes BEGIN
    INSERT INTO notes_fts (rowid, title, content)
    VALUES (new.rowid, new.title, new.content);
END;

CREATE TRIGGER IF NOT EXISTS notes_fts_ad AFTER DELETE ON notes BEGIN
    INSERT INTO notes_fts (notes_fts, rowid, title, content)
    VALUES ('delete', old.rowid, old.title, old.content);
END;

CREATE TRIGGER IF NOT EXISTS notes_fts_au AFTER UPDATE ON notes BEGIN
    INSERT INTO notes_fts (notes_fts, rowid, title, content)
    VALUES ('delete', old.rowid, old.title, old.content);
    INSERT INTO notes_fts (rowid, title, content)
    VALUES (new.rowid, new.title, new.content);
END;
