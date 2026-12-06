/**
 * Migration registry - the sequential, immutable set of TitanOS schema
 * migrations (007 sections 4-5; 0001-0005 shipped in Phase 3,
 * 0006_plugins in Phase 4 per the 016 roadmap).
 *
 * The SQL files in database/migrations/ are the source of truth; this
 * module bundles them with Vite `?raw` imports so the same migrations
 * run in Node (tests, desktop host) and the browser runtime. The
 * integration test suite verifies on-disk files and registry stay in
 * sync.
 */
import coreUp from '../../../../database/migrations/0001_core.sql?raw';
import coreDown from '../../../../database/migrations/0001_core.down.sql?raw';
import workspacesUp from '../../../../database/migrations/0002_workspaces.sql?raw';
import workspacesDown from '../../../../database/migrations/0002_workspaces.down.sql?raw';
import notesUp from '../../../../database/migrations/0003_notes.sql?raw';
import notesDown from '../../../../database/migrations/0003_notes.down.sql?raw';
import stickyNotesUp from '../../../../database/migrations/0004_sticky_notes.sql?raw';
import stickyNotesDown from '../../../../database/migrations/0004_sticky_notes.down.sql?raw';
import dashboardUp from '../../../../database/migrations/0005_dashboard.sql?raw';
import dashboardDown from '../../../../database/migrations/0005_dashboard.down.sql?raw';
import pluginsUp from '../../../../database/migrations/0006_plugins.sql?raw';
import pluginsDown from '../../../../database/migrations/0006_plugins.down.sql?raw';
import monitoringUp from '../../../../database/migrations/0007_monitoring.sql?raw';
import monitoringDown from '../../../../database/migrations/0007_monitoring.down.sql?raw';
import memoryUp from '../../../../database/migrations/0008_memory.sql?raw';
import memoryDown from '../../../../database/migrations/0008_memory.down.sql?raw';
import projectUp from '../../../../database/migrations/0009_project.sql?raw';
import projectDown from '../../../../database/migrations/0009_project.down.sql?raw';
import agentUp from '../../../../database/migrations/0010_agent.sql?raw';
import agentDown from '../../../../database/migrations/0010_agent.down.sql?raw';
import marketplaceUp from '../../../../database/migrations/0011_marketplace.sql?raw';
import marketplaceDown from '../../../../database/migrations/0011_marketplace.down.sql?raw';

/** One versioned schema step with its rollback script. */
export interface MigrationDefinition {
  /** Sequential identifier, e.g. '0001_core'. */
  readonly id: string;
  /** TitanOS release that introduced the migration. */
  readonly version: string;
  /** Forward DDL, executed inside one transaction. */
  readonly up: string;
  /** Rollback DDL, executed inside one transaction. */
  readonly down: string;
}

/** Migration set in mandatory execution order (007 section 5). */
export const MIGRATIONS: readonly MigrationDefinition[] = [
  {
    id: '0001_core',
    version: '0.3.0',
    up: coreUp,
    down: coreDown,
  },
  {
    id: '0002_workspaces',
    version: '0.3.0',
    up: workspacesUp,
    down: workspacesDown,
  },
  {
    id: '0003_notes',
    version: '0.3.0',
    up: notesUp,
    down: notesDown,
  },
  {
    id: '0004_sticky_notes',
    version: '0.3.0',
    up: stickyNotesUp,
    down: stickyNotesDown,
  },
  {
    id: '0005_dashboard',
    version: '0.3.0',
    up: dashboardUp,
    down: dashboardDown,
  },
  {
    id: '0006_plugins',
    version: '0.4.0',
    up: pluginsUp,
    down: pluginsDown,
  },
  {
    id: '0007_monitoring',
    version: '0.5.0',
    up: monitoringUp,
    down: monitoringDown,
  },
  {
    id: '0008_memory',
    version: '0.8.0',
    up: memoryUp,
    down: memoryDown,
  },
  {
    id: '0009_project',
    version: '0.9.0',
    up: projectUp,
    down: projectDown,
  },
  {
    id: '0010_agent',
    version: '0.10.0',
    up: agentUp,
    down: agentDown,
  },
  {
    id: '0011_marketplace',
    version: '0.11.0',
    up: marketplaceUp,
    down: marketplaceDown,
  },
];

/** File names on disk, in order (verified against the registry by tests). */
export const MIGRATION_FILE_NAMES: readonly string[] = [
  '0001_core.sql',
  '0002_workspaces.sql',
  '0003_notes.sql',
  '0004_sticky_notes.sql',
  '0005_dashboard.sql',
  '0006_plugins.sql',
  '0007_monitoring.sql',
  '0008_memory.sql',
  '0009_project.sql',
  '0010_agent.sql',
  '0011_marketplace.sql',
];
