import { describe, expect, it } from 'vitest';
import { BrowserSqliteDriver } from './browser-driver';
import { MIGRATIONS } from '../migrations/registry';
import { MigrationRunner } from '../migrations/runner';

describe('BrowserSqliteDriver (official SQLite WASM)', () => {
  it('creates a driver with the real SQLite engine', async () => {
    const driver = await BrowserSqliteDriver.create();
    expect(driver.kind).toBe('browser');
    expect(driver.open).toBe(true);
    const version = driver.get('SELECT sqlite_version() AS version');
    expect(String(version?.version)).toMatch(/^\d+\.\d+\.\d+$/);
    driver.close();
  });

  it('executes SQL, binds parameters and returns rows', async () => {
    const driver = await BrowserSqliteDriver.create();
    driver.exec('CREATE TABLE t (id TEXT, count INTEGER)');
    const result = driver.run('INSERT INTO t (id, count) VALUES (?, ?)', ['a', 41]);
    expect(result.changes).toBe(1);
    expect(driver.get('SELECT count FROM t WHERE id = ?', ['a'])).toEqual({ count: 41 });
    expect(driver.all('SELECT id, count FROM t')).toEqual([{ id: 'a', count: 41 }]);
    driver.close();
  });

  it('supports FTS5 full-text search (004 section 8)', async () => {
    const driver = await BrowserSqliteDriver.create();
    driver.exec(`
      CREATE VIRTUAL TABLE fts USING fts5(title, content);
      INSERT INTO fts (title, content) VALUES ('Release notes', 'TitanOS ships SQLite');
      INSERT INTO fts (title, content) VALUES ('Recipes', 'Chocolate cake with cream');
    `);
    const rows = driver.all(
      `SELECT title FROM fts WHERE fts MATCH ? ORDER BY rank`,
      ['"chocolate"'],
    );
    expect(rows).toEqual([{ title: 'Recipes' }]);
    driver.close();
  });

  it('round-trips through exportImage/importImage (browser persistence core)', async () => {
    const driver = await BrowserSqliteDriver.create();
    new MigrationRunner(driver, MIGRATIONS).applyAll();
    driver.run(
      `INSERT INTO sticky_notes (id, title, content, color, position_x, position_y, width, height, pinned, created_at, updated_at)
       VALUES (?, ?, ?, 'pink', 10, 20, 220, 220, 1, ?, ?)`,
      ['s1', 'Todo', 'Ship Phase 3', 1, 2],
    );
    const image = driver.exportImage();
    driver.close();

    const restored = await BrowserSqliteDriver.create();
    restored.importImage(image);
    const row = restored.get('SELECT title, pinned FROM sticky_notes WHERE id = ?', ['s1']);
    expect(row).toEqual({ title: 'Todo', pinned: 1 });
    // Writes continue after import (RESIZEABLE deserialize flag).
    restored.run(
      `INSERT INTO sticky_notes (id, title, content, color, position_x, position_y, width, height, pinned, created_at, updated_at)
       VALUES (?, ?, ?, 'blue', 0, 0, 220, 220, 0, ?, ?)`,
      ['s2', 'Second', '', 3, 3],
    );
    expect(restored.get('SELECT COUNT(*) AS n FROM sticky_notes')?.n).toBe(2);
    restored.close();
  });

  it('runs the full migration set (driver parity with node:sqlite)', async () => {
    const driver = await BrowserSqliteDriver.create();
    const runner = new MigrationRunner(driver, MIGRATIONS);
    const applied = runner.applyAll();
    expect(applied.map((migration) => migration.id)).toEqual([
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
    driver.close();
  });
});
