-- 0009_project (012-Project-and-Work-Management-Engine-Spec sections 6-23 /
-- 016 Phase 9: Projects, Tasks, Milestones, Kanban, Roadmap, Dependencies).
-- Creates: projects, tasks, task_dependencies, milestones, sprints,
-- agent_assignments + projects_fts / tasks_fts (SQLite FTS5).
--
-- Column mapping (012 sections 6-23): projects.status carries the section 7
-- lifecycle (Draft..Archived); projects.category the section 9 categories;
-- soft delete (deleted_at) doubles as the ARCHIVED terminal state, exactly
-- like notes and memories. tasks.status is the section 11 workflow
-- (Backlog/Ready/In Progress/Blocked/Review/Testing/Done/Archived) - the
-- Kanban engine renders these as board columns (012 section 19). The
-- `position` column orders cards inside a Kanban column.

CREATE TABLE IF NOT EXISTS projects (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    description   TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'PLANNED', 'ACTIVE', 'BLOCKED', 'PAUSED', 'COMPLETED', 'ARCHIVED')),
    priority       TEXT NOT NULL DEFAULT 'MEDIUM'
        CHECK (priority IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
    category       TEXT NOT NULL DEFAULT 'SOFTWARE'
        CHECK (category IN ('SOFTWARE', 'RESEARCH', 'BUSINESS', 'PERSONAL', 'KNOWLEDGE', 'OPERATIONS', 'INFRASTRUCTURE')),
    owner          TEXT NOT NULL DEFAULT '',
    workspace_id   TEXT NOT NULL DEFAULT '',
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL,
    deleted_at     INTEGER
);

CREATE INDEX IF NOT EXISTS projects_status_idx ON projects (status);
CREATE INDEX IF NOT EXISTS projects_priority_idx ON projects (priority);
CREATE INDEX IF NOT EXISTS projects_category_idx ON projects (category);
CREATE INDEX IF NOT EXISTS projects_workspace_idx ON projects (workspace_id);
CREATE INDEX IF NOT EXISTS projects_updated_idx ON projects (updated_at DESC);
CREATE INDEX IF NOT EXISTS projects_deleted_idx ON projects (deleted_at);

-- Tasks (012 sections 10-13): the work items; estimate in hours, due_date and
-- sprint/milestone references as nullable epoch columns. `position` keeps the
-- Kanban order stable per column; sprints and milestones hydrate by id.
CREATE TABLE IF NOT EXISTS tasks (
    id             TEXT PRIMARY KEY,
    project_id     TEXT NOT NULL,
    title          TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'BACKLOG'
        CHECK (status IN ('BACKLOG', 'READY', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'TESTING', 'DONE', 'ARCHIVED')),
    priority       TEXT NOT NULL DEFAULT 'MEDIUM'
        CHECK (priority IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'TRIVIAL')),
    task_type      TEXT NOT NULL DEFAULT 'FEATURE'
        CHECK (task_type IN ('FEATURE', 'BUG', 'RESEARCH', 'IMPROVEMENT', 'DOCUMENTATION', 'REFACTOR', 'TESTING', 'INFRASTRUCTURE')),
    assignee       TEXT NOT NULL DEFAULT '',
    estimate       REAL,
    due_date       INTEGER,
    sprint_id      TEXT,
    milestone_id   TEXT,
    position       INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL,
    deleted_at     INTEGER,
    FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS tasks_project_idx ON tasks (project_id);
CREATE INDEX IF NOT EXISTS tasks_status_idx ON tasks (status);
CREATE INDEX IF NOT EXISTS tasks_priority_idx ON tasks (priority);
CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON tasks (assignee);
CREATE INDEX IF NOT EXISTS tasks_sprint_idx ON tasks (sprint_id);
CREATE INDEX IF NOT EXISTS tasks_milestone_idx ON tasks (milestone_id);
CREATE INDEX IF NOT EXISTS tasks_position_idx ON tasks (project_id, status, position);
CREATE INDEX IF NOT EXISTS tasks_due_idx ON tasks (due_date);
CREATE INDEX IF NOT EXISTS tasks_deleted_idx ON tasks (deleted_at);
CREATE INDEX IF NOT EXISTS tasks_updated_idx ON tasks (updated_at DESC);

-- Task dependencies (012 sections 14-15): directed, typed edges. BLOCKS means
-- source must finish before target can start (the cycle detector treats
-- BLOCKS and REQUIRES as scheduling edges; RELATED/DUPLICATES/SUBTASK_OF are
-- informational).
CREATE TABLE IF NOT EXISTS task_dependencies (
    id               TEXT PRIMARY KEY,
    source_task_id   TEXT NOT NULL,
    target_task_id   TEXT NOT NULL,
    dependency_type  TEXT NOT NULL
        CHECK (dependency_type IN ('BLOCKS', 'REQUIRES', 'RELATED', 'DUPLICATES', 'SUBTASK_OF')),
    created_at       INTEGER NOT NULL,
    FOREIGN KEY (source_task_id) REFERENCES tasks (id) ON DELETE CASCADE,
    FOREIGN KEY (target_task_id) REFERENCES tasks (id) ON DELETE CASCADE,
    UNIQUE (source_task_id, target_task_id, dependency_type)
);

CREATE INDEX IF NOT EXISTS idx_task_deps_source ON task_dependencies (source_task_id);
CREATE INDEX IF NOT EXISTS idx_task_deps_target ON task_dependencies (target_task_id);

-- Milestones (012 section 16): major achievements with target dates.
CREATE TABLE IF NOT EXISTS milestones (
    id           TEXT PRIMARY KEY,
    project_id   TEXT NOT NULL,
    title        TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    target_date  INTEGER,
    status       TEXT NOT NULL DEFAULT 'PLANNED'
        CHECK (status IN ('PLANNED', 'IN_PROGRESS', 'REACHED')),
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    deleted_at   INTEGER,
    FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS milestones_project_idx ON milestones (project_id);
CREATE INDEX IF NOT EXISTS milestones_status_idx ON milestones (status);
CREATE INDEX IF NOT EXISTS milestones_target_idx ON milestones (target_date);
CREATE INDEX IF NOT EXISTS milestones_deleted_idx ON milestones (deleted_at);

-- Sprints (012 section 18): time-boxed execution windows.
CREATE TABLE IF NOT EXISTS sprints (
    id           TEXT PRIMARY KEY,
    project_id   TEXT NOT NULL,
    name         TEXT NOT NULL,
    start_date   INTEGER NOT NULL,
    end_date     INTEGER NOT NULL,
    status       TEXT NOT NULL DEFAULT 'PLANNED'
        CHECK (status IN ('PLANNED', 'ACTIVE', 'COMPLETED')),
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    deleted_at   INTEGER,
    FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS sprints_project_idx ON sprints (project_id);
CREATE INDEX IF NOT EXISTS sprints_status_idx ON sprints (status);
CREATE INDEX IF NOT EXISTS sprints_window_idx ON sprints (start_date, end_date);
CREATE INDEX IF NOT EXISTS sprints_deleted_idx ON sprints (deleted_at);

-- Agent assignments (012 sections 22-23): work delegated to agents ahead of
-- the Phase 10 agent system; the assignment engine only records intent.
CREATE TABLE IF NOT EXISTS agent_assignments (
    id            TEXT PRIMARY KEY,
    task_id       TEXT NOT NULL,
    agent_id      TEXT NOT NULL,
    instructions  TEXT NOT NULL DEFAULT '',
    created_at    INTEGER NOT NULL,
    FOREIGN KEY (task_id) REFERENCES tasks (id) ON DELETE CASCADE,
    UNIQUE (task_id, agent_id)
);

CREATE INDEX IF NOT EXISTS idx_agent_assignments_task ON agent_assignments (task_id);
CREATE INDEX IF NOT EXISTS idx_agent_assignments_agent ON agent_assignments (agent_id);

-- Full-text search (012 section 35: global search reaches projects and
-- tasks). External content tables kept in sync through triggers, like
-- notes_fts / memories_fts.
CREATE VIRTUAL TABLE IF NOT EXISTS projects_fts USING fts5(
    name,
    description,
    content='projects',
    content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS projects_fts_ai AFTER INSERT ON projects BEGIN
    INSERT INTO projects_fts (rowid, name, description)
    VALUES (new.rowid, new.name, new.description);
END;

CREATE TRIGGER IF NOT EXISTS projects_fts_ad AFTER DELETE ON projects BEGIN
    INSERT INTO projects_fts (projects_fts, rowid, name, description)
    VALUES ('delete', old.rowid, old.name, old.description);
END;

CREATE TRIGGER IF NOT EXISTS projects_fts_au AFTER UPDATE ON projects BEGIN
    INSERT INTO projects_fts (projects_fts, rowid, name, description)
    VALUES ('delete', old.rowid, old.name, old.description);
    INSERT INTO projects_fts (rowid, name, description)
    VALUES (new.rowid, new.name, new.description);
END;

CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
    title,
    description,
    content='tasks',
    content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS tasks_fts_ai AFTER INSERT ON tasks BEGIN
    INSERT INTO tasks_fts (rowid, title, description)
    VALUES (new.rowid, new.title, new.description);
END;

CREATE TRIGGER IF NOT EXISTS tasks_fts_ad AFTER DELETE ON tasks BEGIN
    INSERT INTO tasks_fts (tasks_fts, rowid, title, description)
    VALUES ('delete', old.rowid, old.title, old.description);
END;

CREATE TRIGGER IF NOT EXISTS tasks_fts_au AFTER UPDATE ON tasks BEGIN
    INSERT INTO tasks_fts (tasks_fts, rowid, title, description)
    VALUES ('delete', old.rowid, old.title, old.description);
    INSERT INTO tasks_fts (rowid, title, description)
    VALUES (new.rowid, new.title, new.description);
END;
