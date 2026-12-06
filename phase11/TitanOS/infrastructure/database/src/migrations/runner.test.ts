import { describe, expect, it } from 'vitest';
import { MigrationRunner, fnv1aChecksum } from './runner';
import { MIGRATIONS } from './registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { MigrationCorruptionError, MigrationError } from '../errors';

/** A tiny out-of-order set to prove the ordering guard. */
function reversedDefinitions() {
  return [...MIGRATIONS].reverse();
}

describe('fnv1aChecksum', () => {
  it('returns the FNV offset basis for empty input', () => {
    expect(fnv1aChecksum('')).toBe('cbf29ce484222325');
  });

  it('is deterministic and content-sensitive', () => {
    expect(fnv1aChecksum('CREATE TABLE a;')).toBe(fnv1aChecksum('CREATE TABLE a;'));
    expect(fnv1aChecksum('CREATE TABLE a;')).not.toBe(fnv1aChecksum('CREATE TABLE b;'));
  });

  it('produces 64-bit hex digests', () => {
    expect(fnv1aChecksum('titanos')).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('MigrationRunner (007 sections 4-6)', () => {
  function freshRunner(): MigrationRunner {
    return new MigrationRunner(new NodeSqliteDriver({ file: ':memory:' }), MIGRATIONS);
  }

  it('applies every migration on a fresh database, in order', () => {
    const runner = freshRunner();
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

    const status = runner.status();
    expect(status.applied).toHaveLength(11);
    expect(status.pending).toHaveLength(0);
    expect(status.latest).toBe('0011_marketplace');
    expect(status.healthy).toBe(true);
  });

  it('is idempotent: a second applyAll run applies nothing', () => {
    const runner = freshRunner();
    runner.applyAll();
    expect(runner.applyAll()).toHaveLength(0);
    expect(runner.status().applied).toHaveLength(11);
  });

  it('records checksums and execution timestamps in schema_migrations', () => {
    const runner = freshRunner();
    runner.applyAll();
    const status = runner.status();
    for (const record of status.applied) {
      expect(record.checksum).toBe(fnv1aChecksum(MIGRATIONS.find((m) => m.id === record.id)!.up));
      expect(record.executedAt).toBeGreaterThan(0);
      expect(['0.3.0', '0.4.0', '0.5.0', '0.8.0', '0.9.0', '0.10.0', '0.11.0']).toContain(record.version);
    }
  });

  it('rejects a non-sequential migration set (007 section 5)', () => {
    expect(() => new MigrationRunner(new NodeSqliteDriver({ file: ':memory:' }), reversedDefinitions())).toThrow(
      MigrationError,
    );
  });

  it('detects a tampered applied migration (007 section 6)', () => {
    const driver = new NodeSqliteDriver({ file: ':memory:' });
    const runner = new MigrationRunner(driver, MIGRATIONS);
    runner.applyAll();
    driver.run('UPDATE schema_migrations SET checksum = ? WHERE id = ?', ['deadbeefdeadbeef', '0001_core']);

    const status = runner.status();
    expect(status.healthy).toBe(false);
    expect(status.issues[0]).toContain('checksum mismatch');
    expect(() => runner.applyAll()).toThrow(MigrationCorruptionError);
  });

  it('detects applied migrations missing from the definition set', () => {
    const driver = new NodeSqliteDriver({ file: ':memory:' });
    const runner = new MigrationRunner(driver, MIGRATIONS);
    runner.applyAll();
    driver.run('DELETE FROM schema_migrations WHERE id = ?', ['0002_workspaces']);

    const status = runner.status();
    expect(status.healthy).toBe(false);
    expect(status.issues.join(' ')).toContain('not a prefix');
  });

  it('rolls back one step and re-applies it', () => {
    const driver = new NodeSqliteDriver({ file: ':memory:' });
    const runner = new MigrationRunner(driver, MIGRATIONS);
    runner.applyAll();

    expect(runner.rollback()).toEqual(['0011_marketplace']);
    let status = runner.status();
    expect(status.latest).toBe('0010_agent');
    expect(status.pending.map((migration) => migration.id)).toEqual(['0011_marketplace']);

    expect(runner.applyAll()).toHaveLength(1);
    status = runner.status();
    expect(status.latest).toBe('0011_marketplace');
    // The project engine tables are back and usable.
    driver.run(
      `INSERT INTO projects (id, name, description, status, priority, category, owner, workspace_id, created_at, updated_at, deleted_at)
       VALUES ('prj_x', 'Restored', '', 'DRAFT', 'MEDIUM', 'SOFTWARE', '', '', 1, 1, NULL)`,
    );
    expect(driver.get('SELECT COUNT(*) AS n FROM projects')?.n).toBe(1);
  });

  it('rolls back the entire history, leaving an empty database (rollbackAll)', () => {
    const runner = freshRunner();
    runner.applyAll();
    expect(runner.rollbackAll()).toEqual([
      '0011_marketplace',
      '0010_agent',
      '0009_project',
      '0008_memory',
      '0007_monitoring',
      '0006_plugins',
      '0005_dashboard',
      '0004_sticky_notes',
      '0003_notes',
      '0002_workspaces',
      '0001_core',
    ]);
    expect(runner.status().applied).toHaveLength(0);
    expect(runner.applyAll()).toHaveLength(11);
  });

  it('refuses to roll back more steps than were applied', () => {
    const runner = freshRunner();
    runner.applyAll();
    expect(() => runner.rollback(12)).toThrow(MigrationError);
  });
});
