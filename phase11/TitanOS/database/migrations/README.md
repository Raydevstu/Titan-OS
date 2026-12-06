# migrations

Sequential immutable SQL migrations (007 sections 4-6; Phase 3 shipped
0001-0005, Phase 4 added 0006, Phase 5 added 0007, Phase 11 added 0011
per the 016 roadmap).
Every `<id>.sql` pairs with `<id>.down.sql`.

- `0001_core.sql` — schema_migrations, users, settings, system_metadata
- `0002_workspaces.sql` — workspaces, workspace_sessions
- `0003_notes.sql` — notes, note_versions, note_attachments, notes_fts (FTS5)
- `0004_sticky_notes.sql` — sticky_notes
- `0005_dashboard.sql` — dashboards, dashboard_widgets (consumed by the
  Phase 6 dashboard platform through `SqliteDashboardStore`)
- `0006_plugins.sql` — plugins, plugin_permissions, plugin_metrics (Phase 4)
- `0007_monitoring.sql` — system_metrics, process_metrics (Phase 5)
- `0008_memory.sql` — memories, memory_links, memory_tags,
  memories_fts (FTS5) (Phase 8, consumed by the MemoryRepository and the
  memory engine's SQLite vector store)
- `0009_project.sql` — projects, tasks, task_dependencies, milestones,
  sprints, agent_assignments, projects_fts + tasks_fts (FTS5) (Phase 9,
  consumed by the ProjectRepository, TaskRepository, MilestoneRepository
  and SprintRepository of the project engine)
- `0010_agent.sql` — agents, agent_runs, agent_steps, agent_artifacts
  (Phase 10, consumed by the AgentRepository of the agent system: the
  registry, the delegation run lifecycle, the step log and artifacts)
- `0011_marketplace.sql` — marketplace_installs, marketplace_ratings,
  marketplace_events, marketplace_published (Phase 11, consumed by the
  MarketplaceRepository: the install ledger with retained previous
  versions for rollback, user ratings, the analytics trail and the
  developer console publications)
