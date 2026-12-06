import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DatabaseClient,
  MIGRATIONS,
  MIGRATION_FILE_NAMES,
  StaticKeyProvider,
  UserRepository,
  WorkspaceRepository,
} from '@titan/infrastructure-database';
import type { DatabaseImageStore } from '@titan/infrastructure-database';
import { NodeSqliteDriver } from '@titan/infrastructure-database/node';

/**
 * Phase 3 integration acceptance (016-MVP-Implementation-Roadmap):
 *   Fresh Install Works - Migration Works - Rollback Works
 *   Verification: Delete Database -> Restart Application -> Database
 *   Recreates.
 *
 * These tests run against real database files on disk through the
 * NodeSqliteDriver (WAL mode), exactly like the desktop host would.
 */

const TEST_KEY = new Uint8Array(32).fill(23);
let workDir: string;

function dbFile(tag: string): string {
  return join(workDir, `titanos-${tag}.db`);
}

function imageStoreFor(tag: string): DatabaseImageStore {
  // A file-backed image store mirrors the browser's IndexedDbImageStore
  // contract against real files (durability across "restarts").
  const path = join(workDir, `image-${tag}.bin`);
  return {
    async load() {
      try {
        return new Uint8Array(readFileSync(path));
      } catch {
        return null;
      }
    },
    async save(_name: string, image: Uint8Array) {
      writeFileSync(path, image);
    },
    async remove() {
      rmSync(path, { force: true });
    },
  };
}

function openClient(tag: string, imageStore?: DatabaseImageStore): Promise<DatabaseClient> {
  const file = dbFile(tag);
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file }),
    migrations: MIGRATIONS,
    databaseName: `titanos-${tag}`,
    keyProvider: new StaticKeyProvider(TEST_KEY),
    ...(imageStore ? { imageStore } : {}),
  });
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titanos-phase3-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('Phase 3 persistence integration', () => {
  it('fresh install: a brand-new database receives the full schema (016 acceptance)', async () => {
    const client = await openClient('fresh');
    expect(client.migrationsAppliedAtOpen.map((migration) => migration.id)).toEqual([
      '0001_core',
      '0002_workspaces',
      '0003_notes',
      '0004_sticky_notes',
      '0005_dashboard',
      '0006_plugins',
      '0007_monitoring',
      '0008_memory',
      '0009_project',
      '0010_agent',
      '0011_marketplace',
    ]);

    // Every Phase 3/4 table exists with its spec'd shape (004 section 6).
    const tables = new Set(
      client
        .all("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name")
        .map((row) => String(row.name)),
    );
    for (const expected of [
      'users',
      'settings',
      'system_metadata',
      'schema_migrations',
      'workspaces',
      'workspace_sessions',
      'notes',
      'note_versions',
      'note_attachments',
      'notes_fts',
      'sticky_notes',
      'dashboards',
      'dashboard_widgets',
      'plugins',
      'plugin_permissions',
      'plugin_metrics',
      'system_metrics',
      'process_metrics',
      'memories',
      'memory_links',
      'memory_tags',
      'projects',
      'tasks',
      'task_dependencies',
      'milestones',
      'sprints',
      'agent_assignments',
    ]) {
      expect(tables.has(expected), `table ${expected} should exist`).toBe(true);
    }

    // Spec'd indexes exist (007 sections 8-10).
    const indexes = new Set(
      client
        .all("SELECT name FROM sqlite_master WHERE type = 'index'")
        .map((row) => String(row.name)),
    );
    for (const expected of [
      'workspace_name_idx',
      'workspace_default_idx',
      'notes_title_idx',
      'notes_created_idx',
      'notes_updated_idx',
    ]) {
      expect(indexes.has(expected), `index ${expected} should exist`).toBe(true);
    }
    await client.close();
  });

  it('delete database -> restart -> database recreates (016 verification)', async () => {
    const store = imageStoreFor('recreate');
    const first = await openClient('recreate', store);
    first.run(
      `INSERT INTO workspaces (id, name, description, theme, layout_state, dashboard_state, is_default, created_at, updated_at)
       VALUES ('w1', 'Doomed data', '', 'titan-dark', NULL, NULL, 0, 1, 1)`,
    );
    await first.flush();
    expect(await store.load('titanos-recreate')).not.toBeNull();
    await first.deleteDatabase();

    // Restart: the schema recreates from zero migrations; user data is
    // gone because the database was deleted, not migrated.
    const second = await openClient('recreate', store);
    expect(second.migrationsAppliedAtOpen).toHaveLength(11);
    expect(second.get('SELECT COUNT(*) AS n FROM workspaces')?.n).toBe(0);
    await second.close();
  });

  it('a real database file survives process restarts (WAL durability)', async () => {
    const client = await openClient('restart');
    const workspaces = new WorkspaceRepository(
      client,
      { record: () => undefined },
    );
    workspaces.createWorkspace({
      id: 'ws_persist',
      name: 'Persisted',
      description: '',
      theme: 'titan-dark',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await client.close();

    // "Restart": open the very same file again.
    const restarted = await openClient('restart');
    expect(restarted.migrationsAppliedAtOpen).toHaveLength(0);
    expect(restarted.get('SELECT name FROM workspaces WHERE id = ?', ['ws_persist'])).toEqual({
      name: 'Persisted',
    });
    await restarted.close();
  });

  it('rollback works: step, full, and re-apply (016 acceptance)', async () => {
    const client = await openClient('rollback');
    expect(client.migrations.status().latest).toBe('0011_marketplace');

    // Roll back one step: the marketplace tables disappear...
    expect(client.migrations.rollback()).toEqual(['0011_marketplace']);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'marketplace_installs'")?.n,
    ).toBe(0);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'agent_runs'")?.n,
    ).toBe(1);

    // ...and re-apply restores them (the project tables never left).
    expect(client.migrations.applyAll()).toHaveLength(1);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'agent_runs'")?.n,
    ).toBe(1);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'projects'")?.n,
    ).toBe(1);

    // Full rollback empties the database; re-apply rebuilds everything.
    expect(client.migrations.rollbackAll()).toHaveLength(11);
    expect(
      client.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'schema_migrations'")?.n,
    ).toBe(0);
    expect(client.migrations.applyAll()).toHaveLength(11);
    expect(client.migrations.status().healthy).toBe(true);
    await client.close();
  });

  it('end-to-end: encrypted settings, sessions and notes on one database', async () => {
    const client = await openClient('e2e');
    const users = new UserRepository(client, { record: () => undefined });
    const workspaces = new WorkspaceRepository(client, { record: () => undefined });

    // Encrypted settings (004 section 12).
    await users.setSetting('titan.api.key', 'phase3-secret', 'credentials');
    const rawSetting = client.get('SELECT value FROM settings WHERE key = ?', ['titan.api.key']);
    expect(String(rawSetting?.value).startsWith('enc:v1:')).toBe(true);
    expect(await users.getSetting('titan.api.key')).toBe('phase3-secret');

    // Session persistence (the swap-point contract).
    workspaces.createWorkspace({
      id: 'ws_e2e',
      name: 'Integration',
      description: '',
      theme: 'titan-dark',
      createdAt: 1,
      updatedAt: 1,
    });
    workspaces.saveSession('ws_e2e', {
      workspaceId: 'ws_e2e',
      root: {
        id: 'pane_e2e',
        type: 'pane',
        tabs: [
          {
            id: 'tab_e2e',
            windowId: 'win_e2e',
            appId: 'titan.welcome',
            title: 'Welcome',
            openedAt: 5,
          },
        ],
        activeTabId: 'tab_e2e',
      },
      floatingWindows: [],
      focusedPaneId: 'pane_e2e',
      savedAt: 7,
    });
    const restored = workspaces.readSession('ws_e2e') as {
      root: { tabs: { appId: string }[] };
    };
    expect(restored.root.tabs[0]?.appId).toBe('titan.welcome');
    await client.close();
  });

  it('database opens within the 250 ms startup budget (004 section 13)', async () => {
    const client = await openClient('perf');
    expect(client.openTimeMs).toBeLessThan(250);
    await client.close();
  });
});

describe('migration source integrity', () => {
  it('the registry bundles exactly the SQL files that exist on disk', async () => {
    const migrationsDir = join(process.cwd(), 'database', 'migrations');
    const files = readdirSync(migrationsDir).filter((file) => file.endsWith('.sql')).sort();
    expect(files).toEqual([
      '0001_core.down.sql',
      '0001_core.sql',
      '0002_workspaces.down.sql',
      '0002_workspaces.sql',
      '0003_notes.down.sql',
      '0003_notes.sql',
      '0004_sticky_notes.down.sql',
      '0004_sticky_notes.sql',
      '0005_dashboard.down.sql',
      '0005_dashboard.sql',
      '0006_plugins.down.sql',
      '0006_plugins.sql',
      '0007_monitoring.down.sql',
      '0007_monitoring.sql',
      '0008_memory.down.sql',
      '0008_memory.sql',
      '0009_project.down.sql',
      '0009_project.sql',
      '0010_agent.down.sql',
      '0010_agent.sql',
      '0011_marketplace.down.sql',
      '0011_marketplace.sql',
    ]);

    // Registry content matches the on-disk source of truth.
    for (let index = 0; index < MIGRATIONS.length; index += 1) {
      const definition = MIGRATIONS[index]!;
      const expectedFile = MIGRATION_FILE_NAMES[index]!;
      expect(definition.id).toBe(expectedFile.replace('.sql', ''));
      const up = readFileSync(join(migrationsDir, expectedFile), 'utf8');
      const down = readFileSync(join(migrationsDir, expectedFile.replace('.sql', '.down.sql')), 'utf8');
      expect(definition.up).toBe(up);
      expect(definition.down).toBe(down);
    }
  });
});
