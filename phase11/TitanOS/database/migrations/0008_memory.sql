-- 0008_memory (007 section 4 / 004-Database-Spec memories schema / 010 sections 5, 7-8, 14-15, 17, 25)
-- Creates: memories, memory_links, memory_tags + memories_fts (SQLite FTS5).
-- Purpose: Phase 8 agentic memory engine storage - the memory object with
-- its scoring axes (importance / confidence / stability, 010 section 17),
-- the knowledge-graph edges (010 section 15) and the FTS5 keyword index
-- (004 section 8).
--
-- Column mapping (010 overrides 004 where they conflict, per the 017
-- master build prompt): memories.memory_type stores the 010 section 8
-- memory categories (the Memory object's `type`); the 004 memory_type
-- layer values (SHORT_TERM, LONG_TERM, WORKING, SEMANTIC, EPISODIC) live
-- in `retention`, the retention layers of 010 section 5 that drive the
-- decay engine (010 section 25). Soft delete (deleted_at) doubles as the
-- archive state (004 section 9 / 010 section 35 MEMORY_ARCHIVED).

CREATE TABLE IF NOT EXISTS memories (
    id                TEXT PRIMARY KEY,
    title             TEXT NOT NULL DEFAULT '',
    content           TEXT NOT NULL DEFAULT '',
    summary           TEXT NOT NULL DEFAULT '',
    memory_type       TEXT NOT NULL DEFAULT 'OBSERVATION'
        CHECK (memory_type IN ('FACT', 'DECISION', 'TASK', 'PROJECT', 'CONVERSATION',
                               'DOCUMENT', 'OBSERVATION', 'RELATIONSHIP', 'PREDICTION', 'INSIGHT')),
    retention         TEXT NOT NULL DEFAULT 'LONG_TERM'
        CHECK (retention IN ('WORKING', 'SHORT_TERM', 'LONG_TERM', 'SEMANTIC', 'EPISODIC')),
    importance        INTEGER NOT NULL DEFAULT 50
        CHECK (importance BETWEEN 0 AND 100),
    confidence        INTEGER NOT NULL DEFAULT 40
        CHECK (confidence BETWEEN 0 AND 100),
    stability         INTEGER NOT NULL DEFAULT 50
        CHECK (stability BETWEEN 0 AND 100),
    source            TEXT NOT NULL DEFAULT 'memory-app',
    pinned            INTEGER NOT NULL DEFAULT 0
        CHECK (pinned IN (0, 1)),
    access_count      INTEGER NOT NULL DEFAULT 0,
    last_accessed_at  INTEGER,
    embedding         TEXT,
    embedding_model   TEXT,
    created_at        INTEGER NOT NULL,
    updated_at        INTEGER NOT NULL,
    deleted_at        INTEGER
);

CREATE INDEX IF NOT EXISTS memories_type_idx ON memories (memory_type);
CREATE INDEX IF NOT EXISTS memories_retention_idx ON memories (retention);
CREATE INDEX IF NOT EXISTS memories_source_idx ON memories (source);
CREATE INDEX IF NOT EXISTS memories_created_idx ON memories (created_at);
CREATE INDEX IF NOT EXISTS memories_updated_idx ON memories (updated_at);
CREATE INDEX IF NOT EXISTS memories_deleted_idx ON memories (deleted_at);
CREATE INDEX IF NOT EXISTS memories_pinned_idx ON memories (pinned, updated_at DESC);

-- Knowledge graph (010 sections 14-15): directed, typed, weighted edges.
CREATE TABLE IF NOT EXISTS memory_links (
    id                 TEXT PRIMARY KEY,
    source_memory_id   TEXT NOT NULL,
    target_memory_id   TEXT NOT NULL,
    relationship_type  TEXT NOT NULL
        CHECK (relationship_type IN ('DEPENDS_ON', 'RELATED_TO', 'CREATED_BY', 'SUPPORTS',
                                    'CONTRADICTS', 'REFERENCES', 'INFLUENCES')),
    strength           INTEGER NOT NULL DEFAULT 50
        CHECK (strength BETWEEN 0 AND 100),
    created_at         INTEGER NOT NULL,
    FOREIGN KEY (source_memory_id) REFERENCES memories (id) ON DELETE CASCADE,
    FOREIGN KEY (target_memory_id) REFERENCES memories (id) ON DELETE CASCADE,
    UNIQUE (source_memory_id, target_memory_id, relationship_type)
);

CREATE INDEX IF NOT EXISTS idx_memory_links_source ON memory_links (source_memory_id);
CREATE INDEX IF NOT EXISTS idx_memory_links_target ON memory_links (target_memory_id);
CREATE INDEX IF NOT EXISTS idx_memory_links_created ON memory_links (created_at);

-- Tags (004 memory_tags schema).
CREATE TABLE IF NOT EXISTS memory_tags (
    id         TEXT PRIMARY KEY,
    memory_id  TEXT NOT NULL,
    tag        TEXT NOT NULL,
    FOREIGN KEY (memory_id) REFERENCES memories (id) ON DELETE CASCADE,
    UNIQUE (memory_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_memory_tags_memory ON memory_tags (memory_id);
CREATE INDEX IF NOT EXISTS idx_memory_tags_tag ON memory_tags (tag);

-- Full-text search (004 section 8: Memories are FTS-indexed). External
-- content table kept in sync through triggers, like notes_fts.
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
    title,
    content,
    summary,
    content='memories',
    content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS memories_fts_ai AFTER INSERT ON memories BEGIN
    INSERT INTO memories_fts (rowid, title, content, summary)
    VALUES (new.rowid, new.title, new.content, new.summary);
END;

CREATE TRIGGER IF NOT EXISTS memories_fts_ad AFTER DELETE ON memories BEGIN
    INSERT INTO memories_fts (memories_fts, rowid, title, content, summary)
    VALUES ('delete', old.rowid, old.title, old.content, old.summary);
END;

CREATE TRIGGER IF NOT EXISTS memories_fts_au AFTER UPDATE ON memories BEGIN
    INSERT INTO memories_fts (memories_fts, rowid, title, content, summary)
    VALUES ('delete', old.rowid, old.title, old.content, old.summary);
    INSERT INTO memories_fts (rowid, title, content, summary)
    VALUES (new.rowid, new.title, new.content, new.summary);
END;
