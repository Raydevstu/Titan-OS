import { describe, expect, it, vi } from 'vitest';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { BackupService, MemoryBackupStore, RETENTION } from './backup';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';

async function openClient(): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'backup-test',
  });
}

describe('BackupService (004 section 11 / 007 section 38)', () => {
  it('creates snapshots and enforces retention per kind', async () => {
    const client = await openClient();
    const store = new MemoryBackupStore();
    const service = new BackupService(client, store);

    for (let index = 0; index < RETENTION.hourly + 5; index += 1) {
      await service.createBackup('hourly', 1_000_000 + index * 60_000);
    }
    expect(await store.list('hourly')).toHaveLength(RETENTION.hourly + 5);

    const pruned = await service.prune('hourly');
    expect(pruned).toBe(5);
    expect(await store.list('hourly')).toHaveLength(RETENTION.hourly);
    // Newest backups survive; oldest were dropped.
    const remaining = await store.list('hourly');
    expect(remaining[0]?.id).toContain(String(1_000_000 + (RETENTION.hourly + 4) * 60_000));
    await client.close();
  });

  it('retention windows match the 004 spec (24 hourly / 30 daily / 12 monthly)', () => {
    expect(RETENTION.hourly).toBe(24);
    expect(RETENTION.daily).toBe(30);
    expect(RETENTION.monthly).toBe(12);
  });

  it('stores restorable images', async () => {
    const client = await openClient();
    client.run(
      `INSERT INTO workspaces (id, name, description, theme, layout_state, dashboard_state, is_default, created_at, updated_at)
       VALUES ('w1', 'BackupProbe', '', 'titan-dark', NULL, NULL, 0, 1, 1)`,
    );
    const store = new MemoryBackupStore();
    const service = new BackupService(client, store);
    const entry = await service.createBackup('manual');
    expect(entry.sizeBytes).toBeGreaterThan(0);

    // The backup image is a complete, openable database containing the row.
    const image = store.getImage(entry.id);
    expect(image).not.toBeNull();
    const path = `${tmpdir()}/titanos-backup-restore-${Date.now()}.db`;
    try {
      const restoreDriver = new NodeSqliteDriver({ file: path });
      restoreDriver.importImage(image!);
      expect(restoreDriver.get('SELECT name FROM workspaces WHERE id = ?', ['w1'])).toEqual({
        name: 'BackupProbe',
      });
      restoreDriver.close();
    } finally {
      rmSync(path, { force: true });
      rmSync(`${path}-wal`, { force: true });
      rmSync(`${path}-shm`, { force: true });
    }
    await client.close();
  });

  it('queues an automatic backup after critical writes and prunes', async () => {
    const client = await openClient();
    const store = new MemoryBackupStore();
    const service = new BackupService(client, store, { minIntervalMs: 0 });
    service.attachAutoBackup();

    client.setSystemMetadata('titan.startup', Date.now().toString()); // non-critical table
    expect(store.size).toBe(0);

    client.run(
      `INSERT INTO sticky_notes (id, title, content, color, position_x, position_y, width, height, pinned, created_at, updated_at)
       VALUES ('s1', 'Trigger', '', 'yellow', 0, 0, 220, 220, 0, 1, 1)`,
    );
    client.withTransaction(['sticky_notes'], () => {
      client.run(
        `UPDATE sticky_notes SET title = 'Triggered' WHERE id = 's1'`,
      );
    });
    await vi.waitFor(() => expect(store.size).toBeGreaterThan(0));

    const kinds = await store.list('hourly');
    expect(kinds.length).toBeGreaterThan(0);

    service.detachAutoBackup();
    await client.close();
  });
});
