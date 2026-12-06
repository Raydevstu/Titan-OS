-- 0010_agent (016-MVP-Implementation-Roadmap Phase 10: Agent Registry,
-- Supervisor, Task Router, Context Builder, Agent Runtime).
-- Creates: agents, agent_runs, agent_steps, agent_artifacts.
--
-- Design (016 Phase 10): the agents table persists the Agent Registry
-- state (capabilities as a JSON array; enabled is the user toggle).
-- agent_runs carries the delegation lifecycle (PENDING -> RUNNING ->
-- SUCCEEDED / FAILED / CANCELLED) with the context digest and the
-- outcome. agent_steps records every PLAN / ACT / OBSERVE / REPORT
-- phase in order (unique per run + seq). agent_artifacts stores the
-- durable outputs - one artifact kind per initial agent domain.

CREATE TABLE IF NOT EXISTS agents (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    capabilities        TEXT NOT NULL DEFAULT '[]',
    model               TEXT NOT NULL DEFAULT 'deterministic-planner-v1',
    system_prompt       TEXT NOT NULL DEFAULT '',
    max_concurrent_runs INTEGER NOT NULL DEFAULT 1
        CHECK (max_concurrent_runs >= 1 AND max_concurrent_runs <= 16),
    enabled             INTEGER NOT NULL DEFAULT 1
        CHECK (enabled IN (0, 1)),
    version             TEXT NOT NULL DEFAULT '1.0.0',
    created_at          INTEGER NOT NULL,
    updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS agents_enabled_idx ON agents (enabled);

-- Agent runs: one delegation = one row, written by the supervisor.
CREATE TABLE IF NOT EXISTS agent_runs (
    id              TEXT PRIMARY KEY,
    agent_id        TEXT NOT NULL,
    goal_id         TEXT NOT NULL,
    objective       TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
    priority        TEXT NOT NULL DEFAULT 'NORMAL'
        CHECK (priority IN ('CRITICAL', 'HIGH', 'NORMAL', 'LOW')),
    context_summary TEXT NOT NULL DEFAULT '',
    result_summary  TEXT NOT NULL DEFAULT '',
    error           TEXT,
    started_at      INTEGER,
    completed_at    INTEGER,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL,
    FOREIGN KEY (agent_id) REFERENCES agents (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS agent_runs_agent_idx ON agent_runs (agent_id);
CREATE INDEX IF NOT EXISTS agent_runs_status_idx ON agent_runs (status);
CREATE INDEX IF NOT EXISTS agent_runs_priority_idx ON agent_runs (priority);
CREATE INDEX IF NOT EXISTS agent_runs_created_idx ON agent_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS agent_runs_updated_idx ON agent_runs (updated_at DESC);

-- Runtime phase records; seq is unique per run so replays never
-- duplicate a phase.
CREATE TABLE IF NOT EXISTS agent_steps (
    id            TEXT PRIMARY KEY,
    run_id        TEXT NOT NULL,
    seq           INTEGER NOT NULL,
    kind          TEXT NOT NULL
        CHECK (kind IN ('PLAN', 'ACT', 'OBSERVE', 'REPORT')),
    title         TEXT NOT NULL,
    detail        TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL DEFAULT 'COMPLETED'
        CHECK (status IN ('COMPLETED', 'FAILED')),
    started_at    INTEGER NOT NULL,
    completed_at  INTEGER NOT NULL,
    FOREIGN KEY (run_id) REFERENCES agent_runs (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS agent_steps_run_seq_idx ON agent_steps (run_id, seq);
CREATE INDEX IF NOT EXISTS agent_steps_kind_idx ON agent_steps (kind);

-- Durable run outputs; content is JSON typed by kind.
CREATE TABLE IF NOT EXISTS agent_artifacts (
    id          TEXT PRIMARY KEY,
    run_id      TEXT NOT NULL,
    kind        TEXT NOT NULL
        CHECK (kind IN ('RESEARCH_SUMMARY', 'TASK_OUTCOME', 'MEMORY_SNAPSHOT', 'HEALTH_REPORT')),
    title       TEXT NOT NULL,
    content     TEXT NOT NULL DEFAULT '{}',
    created_at  INTEGER NOT NULL,
    FOREIGN KEY (run_id) REFERENCES agent_runs (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS agent_artifacts_run_idx ON agent_artifacts (run_id);
CREATE INDEX IF NOT EXISTS agent_artifacts_kind_idx ON agent_artifacts (kind);
CREATE INDEX IF NOT EXISTS agent_artifacts_created_idx ON agent_artifacts (created_at DESC);
