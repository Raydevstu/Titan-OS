/**
 * MigrationRunner - versioned, immutable, checksum-tracked schema
 * evolution (007 sections 5-6). Mirrors the Rust database-core model
 * (plan_migrations / checksum / detect_corruption) so the desktop
 * runtime and the web runtime agree byte-for-byte on migration state.
 *
 * Rules:
 *  - migrations execute strictly in file order, never skipping
 *  - every applied migration is recorded in schema_migrations with an
 *    FNV-1a checksum of its up-script
 *  - tampering with an already-applied migration is a hard error
 *  - each apply/rollback runs in its own transaction
 */
import type { SqlDriver } from '../provider/driver';
import { MigrationCorruptionError, MigrationError } from '../errors';
import type { MigrationDefinition } from './registry';

/** A row of schema_migrations as persisted. */
export interface AppliedMigrationRecord {
  readonly id: string;
  readonly version: string;
  readonly checksum: string;
  readonly executedAt: number;
}

/** Current migration state of a database. */
export interface MigrationStatus {
  readonly applied: readonly AppliedMigrationRecord[];
  readonly pending: readonly MigrationDefinition[];
  /** Identifier of the newest applied migration, null on a fresh database. */
  readonly latest: string | null;
  /** False when checksums or ordering reveal corruption. */
  readonly healthy: boolean;
  /** Corruption details when unhealthy. */
  readonly issues: readonly string[];
}

/** Stable FNV-1a checksum, identical to database-core::checksum (Rust). */
export function fnv1aChecksum(content: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < content.length; index += 1) {
    hash ^= BigInt(content.charCodeAt(index) & 0xff);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, '0');
}

export class MigrationRunner {
  constructor(
    private readonly driver: SqlDriver,
    private readonly definitions: readonly MigrationDefinition[],
  ) {
    this.assertSequentialOrder();
  }

  /**
   * Apply every pending migration in order. Returns the migrations
   * applied during this call (empty when up to date).
   */
  applyAll(): readonly MigrationDefinition[] {
    this.assertNoCorruption();
    const appliedIds = new Set(this.listApplied().map((record) => record.id));
    const pending = this.definitions.filter((definition) => !appliedIds.has(definition.id));
    for (const migration of pending) {
      this.applyOne(migration);
    }
    return pending;
  }

  /**
   * Roll back the last `steps` applied migrations (default 1) using the
   * down-scripts. Returns the rolled-back identifiers in rollback order.
   */
  rollback(steps = 1): readonly string[] {
    if (!Number.isInteger(steps) || steps < 1) {
      throw new MigrationError(`rollback requires a positive step count, received ${String(steps)}`);
    }
    const applied = this.listApplied();
    if (steps > applied.length) {
      throw new MigrationError(
        `cannot roll back ${String(steps)} migrations, only ${String(applied.length)} applied`,
      );
    }
    const rolledBack: string[] = [];
    for (const record of applied.slice(applied.length - steps).reverse()) {
      const definition = this.definitions.find((candidate) => candidate.id === record.id);
      if (!definition) {
        throw new MigrationCorruptionError(
          `applied migration ${record.id} is missing from the migration set`,
        );
      }
      this.inTransaction(() => {
        // Remove the tracking row before running the down-script: the
        // 0001 down-script drops schema_migrations itself.
        this.driver.run('DELETE FROM schema_migrations WHERE id = ?', [record.id]);
        this.driver.exec(definition.down);
      });
      rolledBack.push(record.id);
    }
    return rolledBack;
  }

  /** Roll back every applied migration, ending with an empty database. */
  rollbackAll(): readonly string[] {
    return this.rollback(this.listApplied().length);
  }

  /** Read the migration state without touching it. */
  status(): MigrationStatus {
    const applied = this.listApplied();
    const issues: string[] = [];
    const appliedIds = new Set(applied.map((record) => record.id));
    for (const record of applied) {
      const definition = this.definitions.find((candidate) => candidate.id === record.id);
      if (!definition) {
        issues.push(`applied migration ${record.id} is missing from the migration set`);
        continue;
      }
      const current = fnv1aChecksum(definition.up);
      if (current !== record.checksum) {
        issues.push(
          `migration ${record.id} checksum mismatch: applied ${record.checksum} != current ${current}`,
        );
      }
    }
    // Applied migrations must be a prefix of the definition order: a
    // gap means a skipped migration, which the runner never produces.
    const prefix = this.definitions.slice(0, applied.length);
    if (
      prefix.some((definition, index) => applied[index]?.id !== definition.id) ||
      applied.length > this.definitions.length
    ) {
      issues.push('applied migrations are not a prefix of the migration order (skipped step)');
    }
    const pending = this.definitions.filter((definition) => !appliedIds.has(definition.id));
    return {
      applied,
      pending,
      latest: applied.length > 0 ? applied[applied.length - 1]!.id : null,
      healthy: issues.length === 0,
      issues,
    };
  }

  /** Throw when the schema history shows tampering or gaps. */
  assertNoCorruption(): void {
    const { healthy, issues } = this.status();
    if (!healthy) {
      throw new MigrationCorruptionError(`schema_migrations corruption: ${issues.join('; ')}`);
    }
  }

  private applyOne(migration: MigrationDefinition): void {
    this.inTransaction(() => {
      this.driver.exec(migration.up);
      this.driver.run(
        'INSERT INTO schema_migrations (id, version, checksum, executed_at) VALUES (?, ?, ?, ?)',
        [migration.id, migration.version, fnv1aChecksum(migration.up), Date.now()],
      );
    });
  }

  private inTransaction(action: () => void): void {
    this.driver.exec('BEGIN IMMEDIATE');
    try {
      action();
      this.driver.exec('COMMIT');
    } catch (error) {
      this.driver.exec('ROLLBACK');
      throw error;
    }
  }

  private listApplied(): readonly AppliedMigrationRecord[] {
    // Before 0001_core runs, the tracking table does not exist yet.
    if (!this.trackingTableExists()) return [];
    const rows = this.driver.all('SELECT id, version, checksum, executed_at FROM schema_migrations');
    return rows.map((row) => ({
      id: String(row.id),
      version: String(row.version),
      checksum: String(row.checksum),
      executedAt: Number(row.executed_at),
    }));
  }

  private trackingTableExists(): boolean {
    const row = this.driver.get(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
    );
    return row !== null;
  }

  private assertSequentialOrder(): void {
    for (let index = 0; index < this.definitions.length; index += 1) {
      const expectedPrefix = String(index + 1).padStart(4, '0');
      const definition = this.definitions[index]!;
      if (!definition.id.startsWith(expectedPrefix)) {
        throw new MigrationError(
          `migration ${definition.id} breaks sequential ordering (expected prefix ${expectedPrefix})`,
        );
      }
      if (definition.up.trim().length === 0 || definition.down.trim().length === 0) {
        throw new MigrationError(`migration ${definition.id} must define up and down scripts`);
      }
    }
  }
}
