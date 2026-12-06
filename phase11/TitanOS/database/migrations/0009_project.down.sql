-- 0009_project rollback: drops the Phase 9 project engine schema in
-- reverse dependency order (search indexes, join tables, then entities).

DROP TRIGGER IF EXISTS tasks_fts_au;
DROP TRIGGER IF EXISTS tasks_fts_ad;
DROP TRIGGER IF EXISTS tasks_fts_ai;
DROP TABLE IF EXISTS tasks_fts;

DROP TRIGGER IF EXISTS projects_fts_au;
DROP TRIGGER IF EXISTS projects_fts_ad;
DROP TRIGGER IF EXISTS projects_fts_ai;
DROP TABLE IF EXISTS projects_fts;

DROP TABLE IF EXISTS agent_assignments;
DROP TABLE IF EXISTS sprints;
DROP TABLE IF EXISTS milestones;
DROP TABLE IF EXISTS task_dependencies;
DROP TABLE IF EXISTS tasks;
DROP TABLE IF EXISTS projects;
