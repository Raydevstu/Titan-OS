import { describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { NodeSqliteDriver } from './node-driver';
import { MIGRATIONS } from '../migrations/registry';
import { MigrationRunner } from '../migrations/runner';

function tempFile(): string {
  return `${tmpdir()}/titanos-driver-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.db`;
}

function cleanup(path: string): void {
  rmSync(path, { force: true });
  rmSync(`${path}-wal`, { force: true });
  rmSync(`${path}-shm`, { force: true });
}

describe('NodeSqliteDriver (node:sqlite)', () => {
  it('executes SQL, binds parameters and returns normalized rows', () => {
    const driver = new NodeSqliteDriver({ file: ':memory:' });
    driver.exec('CREATE TABLE t (id TEXT, count INTEGER)');
    const result = driver.run('INSERT INTO t (id, count) VALUES (?, ?)', ['a', 41]);
    expect(result.changes).toBe(1);
    expect(driver.get('SELECT count FROM t WHERE id = ?', ['a'])).toEqual({ count: 41 });
    expect(driver.all('SELECT id, count FROM t')).toEqual([{ id: 'a', count: 41 }]);
    expect(driver.get('SELECT * FROM t WHERE id = ?', ['missing'])).toBeNull();
    driver.close();
    expect(driver.open).toBe(false);
  });

  it('enforces foreign keys (004 section 6)', () => {
    const driver = new NodeSqliteDriver({ file: ':memory:' });
    driver.exec(`
      CREATE TABLE parent (id TEXT PRIMARY KEY);
      CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL REFERENCES parent(id) ON DELETE CASCADE);
    `);
    driver.run('INSERT INTO parent (id) VALUES (?)', ['p1']);
    driver.run('INSERT INTO child (id, parent_id) VALUES (?, ?)', ['c1', 'p1']);
    // Inserting an orphan violates the foreign key.
    expect(() => driver.run('INSERT INTO child (id, parent_id) VALUES (?, ?)', ['c2', 'ghost'])).toThrow();
    driver.run('DELETE FROM parent WHERE id = ?', ['p1']);
    expect(driver.get('SELECT COUNT(*) AS n FROM child')?.n).toBe(0);
    driver.close();
  });

  it('round-trips the whole database through exportImage/importImage', () => {
    const source = new NodeSqliteDriver({ file: ':memory:' });
    new MigrationRunner(source, MIGRATIONS).applyAll();
    source.run(
      `INSERT INTO notes (id, title, content, format, folder_id, tags, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, 'MD', NULL, '["x"]', ?, ?, NULL)`,
      ['n1', 'Hello', 'World', 1, 2],
    );
    const image = source.exportImage();
    expect(image.length).toBeGreaterThan(0);
    source.close();

    const path = tempFile();
    try {
      const restored = new NodeSqliteDriver({ file: path });
      restored.importImage(image);
      expect(restored.get('SELECT title FROM notes WHERE id = ?', ['n1'])).toEqual({ title: 'Hello' });
      restored.close();
    } finally {
      cleanup(path);
    }
  });

  it('applies WAL mode to file-backed databases (004 section 3)', () => {
    const path = tempFile();
    try {
      const driver = new NodeSqliteDriver({ file: path });
      expect(String(driver.get('PRAGMA journal_mode')?.journal_mode)).toBe('wal');
      driver.run('CREATE TABLE probe (id TEXT)');
      driver.run("INSERT INTO probe (id) VALUES ('x')");
      driver.close();
    } finally {
      cleanup(path);
    }
  });
});
