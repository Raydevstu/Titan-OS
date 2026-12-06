-- 0010_agent rollback (016 Phase 10): drop the agent system tables in
-- reverse dependency order (artifacts -> steps -> runs -> agents).

DROP INDEX IF EXISTS agent_artifacts_created_idx;
DROP INDEX IF EXISTS agent_artifacts_kind_idx;
DROP INDEX IF EXISTS agent_artifacts_run_idx;
DROP TABLE IF EXISTS agent_artifacts;

DROP INDEX IF EXISTS agent_steps_kind_idx;
DROP INDEX IF EXISTS agent_steps_run_seq_idx;
DROP TABLE IF EXISTS agent_steps;

DROP INDEX IF EXISTS agent_runs_updated_idx;
DROP INDEX IF EXISTS agent_runs_created_idx;
DROP INDEX IF EXISTS agent_runs_priority_idx;
DROP INDEX IF EXISTS agent_runs_status_idx;
DROP INDEX IF EXISTS agent_runs_agent_idx;
DROP TABLE IF EXISTS agent_runs;

DROP INDEX IF EXISTS agents_enabled_idx;
DROP TABLE IF EXISTS agents;
