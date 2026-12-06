import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseClient, MIGRATIONS, StaticKeyProvider } from '@titan/infrastructure-database';
import { PluginRepository } from '@titan/infrastructure-database';
import { SqlitePluginStore } from '@titan/infrastructure-database';
import { NodeSqliteDriver } from '@titan/infrastructure-database/node';

/**
 * Phase 4 integration acceptance (016-MVP-Implementation-Roadmap):
 * plugin state persists across restarts through the PluginStore swap
 * point - install/load state survives, disabled plugins stay disabled,
 * grants and metrics round-trip through migration 0006.
 */

const TEST_KEY = new Uint8Array(32).fill(41);
let workDir: string;

const MANIFEST = {
  id: 'titan.hello-titan',
  name: 'Hello Titan',
  version: '1.0.0',
  author: 'Titan Team',
  description: 'Phase 4 example plugin',
  category: 'application',
  entry: 'src/main.tsx',
  icon: 'puzzle',
  permissions: ['notes.read'],
  dependencies: [],
  minTitanVersion: '0.2.0',
} as const;

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titanos-phase4-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

async function openClient(tag: string): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: join(workDir, `titanos-${tag}.db`) }),
    migrations: MIGRATIONS,
    databaseName: `titanos-${tag}`,
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
}

describe('Phase 4 plugin persistence integration', () => {
  it('plugin records, grants and metrics survive a process restart', async () => {
    const first = await openClient('restart');
    const repository = new PluginRepository(first, { record: () => undefined });
    const store = new SqlitePluginStore(repository);

    // Boot 1: install + activate the example plugin, snapshot metrics.
    store.saveRecord({
      manifest: MANIFEST,
      enabled: true,
      state: 'active',
      installedAt: 1,
      updatedAt: 2,
    });
    store.replaceGrants(MANIFEST.id, MANIFEST.permissions);
    store.appendMetric({
      pluginId: MANIFEST.id,
      capturedAt: 3,
      invocations: 12,
      errors: 0,
      subscriptions: 2,
      published: 4,
      lastResponseMs: 5,
    });
    await first.close();

    // Boot 2 ("restart"): the same file, fresh client + repository.
    const second = await openClient('restart');
    expect(second.migrationsAppliedAtOpen).toHaveLength(0);
    const restored = new SqlitePluginStore(new PluginRepository(second, { record: () => undefined }));

    const records = restored.listRecords();
    expect(records).toHaveLength(1);
    expect(records[0]?.manifest).toEqual(MANIFEST);
    expect(records[0]?.state).toBe('active');
    expect(records[0]?.enabled).toBe(true);
    expect(restored.listGrants(MANIFEST.id)).toEqual(['notes.read']);
    expect(restored.listMetrics(MANIFEST.id)[0]?.invocations).toBe(12);
    await second.close();
  });

  it('a disabled plugin stays disabled across restarts', async () => {
    const first = await openClient('disabled');
    const store = new SqlitePluginStore(new PluginRepository(first, { record: () => undefined }));
    store.saveRecord({
      manifest: MANIFEST,
      enabled: false,
      state: 'disabled',
      installedAt: 1,
      updatedAt: 2,
    });
    await first.close();

    const second = await openClient('disabled');
    const restored = new SqlitePluginStore(new PluginRepository(second, { record: () => undefined }));
    const record = restored.listRecords()[0];
    expect(record?.enabled).toBe(false);
    expect(record?.state).toBe('disabled');
    await second.close();
  });

  it('uninstall removes every trace from the database', async () => {
    const client = await openClient('uninstall');
    const store = new SqlitePluginStore(new PluginRepository(client, { record: () => undefined }));
    store.saveRecord({
      manifest: MANIFEST,
      enabled: true,
      state: 'active',
      installedAt: 1,
      updatedAt: 2,
    });
    store.replaceGrants(MANIFEST.id, MANIFEST.permissions);
    store.appendMetric({
      pluginId: MANIFEST.id,
      capturedAt: 3,
      invocations: 1,
      errors: 0,
      subscriptions: 0,
      published: 0,
      lastResponseMs: null,
    });
    store.removeRecord(MANIFEST.id);

    expect(client.get('SELECT COUNT(*) AS n FROM plugins')?.n).toBe(0);
    expect(client.get('SELECT COUNT(*) AS n FROM plugin_permissions')?.n).toBe(0);
    expect(client.get('SELECT COUNT(*) AS n FROM plugin_metrics')?.n).toBe(0);
    await client.close();
  });

  it('revoked permissions fail closed after a restart', async () => {
    const first = await openClient('revoked');
    const store = new SqlitePluginStore(new PluginRepository(first, { record: () => undefined }));
    store.saveRecord({
      manifest: MANIFEST,
      enabled: true,
      state: 'active',
      installedAt: 1,
      updatedAt: 2,
    });
    store.replaceGrants(MANIFEST.id, ['notes.read', 'notes.write']);
    store.replaceGrants(MANIFEST.id, []);
    await first.close();

    const second = await openClient('revoked');
    const restored = new SqlitePluginStore(new PluginRepository(second, { record: () => undefined }));
    expect(restored.listGrants(MANIFEST.id)).toEqual([]);
    await second.close();
  });
});
