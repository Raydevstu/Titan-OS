import { afterEach, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseClient } from './client';
import { MIGRATIONS } from './migrations/registry';
import { MemoryImageStore } from './provider/image-store';
import { NodeSqliteDriver } from './provider/node-driver';
import { StaticKeyProvider } from './crypto/cipher';

const TEST_KEY = new Uint8Array(32).fill(11);

const tempFiles: string[] = [];

function tempFile(): string {
  const path = `${tmpdir()}/titanos-client-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.db`;
  tempFiles.push(path);
  return path;
}

afterEach(() => {
  for (const path of tempFiles.splice(0)) {
    rmSync(path, { force: true });
    rmSync(`${path}-wal`, { force: true });
    rmSync(`${path}-shm`, { force: true });
  }
});

function options(imageStore?: MemoryImageStore, file?: string) {
  return {
    createDriver: () => new NodeSqliteDriver({ file: file ?? ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'test-db',
    ...(imageStore ? { imageStore } : {}),
  };
}

describe('DatabaseClient', () => {
  it('opens a fresh database with every migration applied', async () => {
    const client = await DatabaseClient.open(options());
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
    expect(client.restoredFromImage).toBe(false);
    expect(client.openTimeMs).toBeLessThan(250);
    expect(client.open).toBe(true);
    await client.close();
  });

  it('restores a persisted image without re-applying migrations', async () => {
    const imageStore = new MemoryImageStore();
    const first = await DatabaseClient.open(options(imageStore, tempFile()));
    first.run(
      `INSERT INTO workspaces (id, name, description, theme, layout_state, dashboard_state, is_default, created_at, updated_at)
       VALUES ('w1', 'Work', '', 'titan-dark', NULL, NULL, 0, 1, 1)`,
    );
    await first.flush();
    await first.close();

    const second = await DatabaseClient.open(options(imageStore, tempFile()));
    expect(second.restoredFromImage).toBe(true);
    expect(second.migrationsAppliedAtOpen).toHaveLength(0);
    expect(second.get('SELECT name FROM workspaces WHERE id = ?', ['w1'])).toEqual({ name: 'Work' });
    await second.close();
  });

  it('recovers with a fresh database when the stored image is unreadable', async () => {
    const imageStore = new MemoryImageStore();
    await imageStore.save('test-db', new Uint8Array([1, 2, 3, 0x25, 0x50]));

    const client = await DatabaseClient.open(options(imageStore, tempFile()));
    expect(client.restoredFromImage).toBe(false);
    expect(client.migrationsAppliedAtOpen).toHaveLength(11);
    expect(client.get('SELECT COUNT(*) AS n FROM workspaces')?.n).toBe(0);
    await client.close();
  });

  it('rolls back a failed transaction atomically (007 section 30)', async () => {
    const client = await DatabaseClient.open(options());
    expect(() =>
      client.withTransaction(['notes'], () => {
        client.run(
          `INSERT INTO notes (id, title, content, format, folder_id, tags, created_at, updated_at, deleted_at)
           VALUES ('n1', 'A', 'a', 'MD', NULL, '[]', 1, 1, NULL)`,
        );
        // Constraint failure aborts the transaction.
        client.run(
          `INSERT INTO notes (id, title, content, format, folder_id, tags, created_at, updated_at, deleted_at)
           VALUES ('n1', 'Duplicate', 'a', 'MD', NULL, '[]', 1, 1, NULL)`,
        );
      }),
    ).toThrow();
    expect(client.get('SELECT COUNT(*) AS n FROM notes')?.n).toBe(0);
    await client.close();
  });

  it('nests transactions with savepoints and rolls back only the failed scope', async () => {
    const client = await DatabaseClient.open(options());
    client.withTransaction(['settings'], () => {
      client.run(
        `INSERT INTO settings (id, key, value, category, created_at, updated_at)
         VALUES ('s:outer', 'outer', '1', 'test', 1, 1)`,
      );
      try {
        client.withTransaction(['settings'], () => {
          client.run(
            `INSERT INTO settings (id, key, value, category, created_at, updated_at)
             VALUES ('s:inner', 'inner', '2', 'test', 1, 1)`,
          );
          throw new Error('inner scope fails');
        });
      } catch {
        // expected: only the savepoint rolls back
      }
    });
    expect(client.get('SELECT value FROM settings WHERE key = ?', ['outer'])).toEqual({ value: '1' });
    expect(client.get('SELECT value FROM settings WHERE key = ?', ['inner'])).toBeNull();
    await client.close();
  });

  it('notifies write listeners with the committed tables', async () => {
    const client = await DatabaseClient.open(options());
    const commits: ReadonlySet<string>[] = [];
    client.onWrite((tables) => commits.push(tables));
    client.setSystemMetadata('titan.probe', 'x');
    expect(commits).toHaveLength(1);
    expect([...commits[0]!]).toContain('system_metadata');
    await client.close();
  });

  it('maintains system metadata (007 section 7)', async () => {
    const client = await DatabaseClient.open(options());
    expect(client.getSystemMetadata('titan.schema.latest')).toBe('0011_marketplace');
    expect(client.getSystemMetadata('titan.cipher')).toContain('none');
    client.setSystemMetadata('titan.custom', 'value');
    expect(client.getSystemMetadata('titan.custom')).toBe('value');
    await client.close();
  });

  it('exposes the column cipher when a key provider is configured', async () => {
    const client = await DatabaseClient.open({
      ...options(),
      keyProvider: new StaticKeyProvider(TEST_KEY),
    });
    expect(client.getCipher()).not.toBeNull();
    expect(client.getSystemMetadata('titan.cipher')).toContain('AES-256-GCM');
    await client.close();
  });

  it('deleteDatabase removes the image; reopening recreates the schema (016 Phase 3)', async () => {
    const imageStore = new MemoryImageStore();
    const client = await DatabaseClient.open(options(imageStore));
    client.run(
      `INSERT INTO workspaces (id, name, description, theme, layout_state, dashboard_state, is_default, created_at, updated_at)
       VALUES ('w1', 'Doomed', '', 'titan-dark', NULL, NULL, 0, 1, 1)`,
    );
    await client.flush();
    await client.deleteDatabase();
    expect(client.open).toBe(false);
    expect(await imageStore.load('test-db')).toBeNull();

    const reopened = await DatabaseClient.open(options(imageStore));
    expect(reopened.migrationsAppliedAtOpen).toHaveLength(11);
    expect(reopened.get('SELECT COUNT(*) AS n FROM workspaces')?.n).toBe(0);
    await reopened.close();
  });

  it('persists the image after committed transactions (browser durability)', async () => {
    const imageStore = new MemoryImageStore();
    const client = await DatabaseClient.open(options(imageStore, tempFile()));
    client.run(
      `INSERT INTO sticky_notes (id, title, content, color, position_x, position_y, width, height, pinned, created_at, updated_at)
       VALUES ('s1', 'A', '', 'yellow', 0, 0, 220, 220, 0, 1, 1)`,
    );
    await client.flush();
    const image = await imageStore.load('test-db');
    expect(image).not.toBeNull();
    expect(image!.length).toBeGreaterThan(0);
    await client.close();
  });
});
