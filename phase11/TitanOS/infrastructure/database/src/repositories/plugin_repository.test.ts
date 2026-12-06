import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';
import { InMemoryAuditSink } from './audit';
import { PluginRepository, type PluginRecordRow } from './plugin_repository';
import { SqlitePluginStore } from '../adapters/plugin-store';
import type { PluginManifest } from '@titan/types';

const TEST_KEY = new Uint8Array(32).fill(17);
const audit = new InMemoryAuditSink();
let client: DatabaseClient;
let repository: PluginRepository;
let store: SqlitePluginStore;

function manifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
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
    ...overrides,
  };
}

function record(overrides: Partial<PluginRecordRow> = {}): PluginRecordRow {
  return {
    manifest: manifest(),
    enabled: true,
    state: 'installed',
    installedAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

beforeEach(async () => {
  client = await DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'plugin-repo-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
  repository = new PluginRepository(client, audit);
  store = new SqlitePluginStore(repository);
  audit.clear();
});

describe('PluginRepository records (004 plugin schema)', () => {
  it('saves and reads back validated plugin records', () => {
    repository.saveRecord(record());
    const loaded = repository.getRecord('titan.hello-titan');
    expect(loaded?.manifest).toEqual(manifest());
    expect(loaded?.state).toBe('installed');
    expect(loaded?.enabled).toBe(true);
    expect(repository.listRecords()).toHaveLength(1);
  });

  it('upserts on plugin_id and tracks state changes', () => {
    repository.saveRecord(record());
    repository.saveRecord(record({ state: 'active', updatedAt: 2000 }));
    const rows = repository.listRecords();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.state).toBe('active');
    expect(rows[0]?.updatedAt).toBe(2000);
  });

  it('refuses to persist an invalid manifest (007 section 36)', () => {
    expect(() =>
      repository.saveRecord(record({ manifest: { ...manifest(), version: 'not-semver' } })),
    ).toThrowError(/version/);
  });

  it('removes a record and cascades to grants and metrics', () => {
    repository.saveRecord(record());
    repository.replacePermissions('titan.hello-titan', ['notes.read', 'notes.write']);
    repository.appendMetric({
      pluginId: 'titan.hello-titan',
      capturedAt: Date.now(),
      invocations: 5,
      errors: 0,
      subscriptions: 1,
      published: 2,
      lastResponseMs: 3,
    });
    repository.removeRecord('titan.hello-titan');
    expect(repository.getRecord('titan.hello-titan')).toBeNull();
    expect(repository.listGrants('titan.hello-titan')).toEqual([]);
    expect(repository.listMetrics('titan.hello-titan')).toEqual([]);
  });
});

describe('PluginRepository permissions (003 section 16)', () => {
  it('replaces the grant set and lists sorted grants', () => {
    repository.saveRecord(record());
    repository.replacePermissions('titan.hello-titan', ['notes.write', 'notes.read']);
    expect(repository.listGrants('titan.hello-titan')).toEqual(['notes.read', 'notes.write']);
    // Replacing again does not duplicate rows.
    repository.replacePermissions('titan.hello-titan', ['notes.read']);
    expect(repository.listGrants('titan.hello-titan')).toEqual(['notes.read']);
  });

  it('revocation removes the grant without losing history', () => {
    repository.saveRecord(record());
    repository.replacePermissions('titan.hello-titan', ['notes.read']);
    repository.setGrant('titan.hello-titan', 'notes.read', false);
    expect(repository.listGrants('titan.hello-titan')).toEqual([]);
    const rawRow = client.get(
      'SELECT granted FROM plugin_permissions WHERE plugin_id = ? AND permission = ?',
      ['titan.hello-titan', 'notes.read'],
    );
    expect(Number(rawRow?.granted)).toBe(0);
  });
});

describe('PluginRepository metrics (003 section 15)', () => {
  it('appends samples and lists them newest-first with a limit', () => {
    repository.saveRecord(record());
    for (let index = 0; index < 5; index += 1) {
      repository.appendMetric({
        pluginId: 'titan.hello-titan',
        capturedAt: 1000 + index,
        invocations: index,
        errors: index === 4 ? 1 : 0,
        subscriptions: 1,
        published: index,
        lastResponseMs: index,
      });
    }
    const latest = repository.listMetrics('titan.hello-titan', 3);
    expect(latest).toHaveLength(3);
    expect(latest[0]?.capturedAt).toBe(1004);
    expect(latest[0]?.errors).toBe(1);
    const all = repository.listMetrics('titan.hello-titan', 50);
    expect(all).toHaveLength(5);
    expect(all[0]?.invocations).toBe(4);
  });
});

describe('SqlitePluginStore swap point', () => {
  it('structurally implements the core PluginStore contract', () => {
    store.saveRecord(record({ state: 'active' }));
    store.replaceGrants('titan.hello-titan', manifest().permissions);
    store.appendMetric({
      pluginId: 'titan.hello-titan',
      capturedAt: 1234,
      invocations: 9,
      errors: 0,
      subscriptions: 2,
      published: 3,
      lastResponseMs: 4,
    });

    expect(store.listRecords()).toHaveLength(1);
    expect(store.stateOf('titan.hello-titan')).toBe('active');
    expect(store.listGrants('titan.hello-titan')).toEqual(['notes.read']);
    expect(store.listMetrics('titan.hello-titan')[0]?.invocations).toBe(9);

    store.removeRecord('titan.hello-titan');
    expect(store.stateOf('titan.hello-titan')).toBeNull();
    expect(store.listRecords()).toHaveLength(0);
  });
});
