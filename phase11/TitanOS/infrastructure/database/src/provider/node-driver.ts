/**
 * NodeSqliteDriver - SQLite provider for Node runtimes, tests and the
 * desktop host (node:sqlite, the real SQLite library compiled into Node;
 * WAL journal mode, foreign keys ON).
 *
 * Import from '@titan/infrastructure-database/node' so browser bundles
 * never pull this module.
 */
import { createRequire } from 'node:module';
import type { SqlDriver, SqlRow, SqlRunResult, SqlValue } from './driver';
import { toSqlRow } from './driver';

export interface NodeSqliteDriverConfig {
  /**
   * Database file path, or ':memory:' for a throwaway in-memory database.
   * Real files enable WAL mode (004-Database-Spec section 3).
   */
  readonly file: string;
}

interface NodeSqliteStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  close(): void;
}

interface NodeSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): NodeSqliteStatement;
  close(): void;
}

interface NodeFsModule {
  readFileSync(path: string): Uint8Array;
  writeFileSync(path: string, data: Uint8Array): void;
  rmSync(path: string, options?: { force?: boolean }): void;
  renameSync(from: string, to: string): void;
}
interface NodeOsModule {
  tmpdir(): string;
}

const nodeRequire = createRequire(import.meta.url);
const fsModule = nodeRequire('node:fs') as NodeFsModule;
const osModule = nodeRequire('node:os') as NodeOsModule;

function openDatabase(file: string): NodeSqliteDatabase {
  const sqlite = nodeRequire('node:sqlite') as {
    DatabaseSync: new (filename: string) => NodeSqliteDatabase;
  };
  const db = new sqlite.DatabaseSync(file);
  // Production pragmas (004-Database-Spec section 3): WAL for desktop-grade
  // durability; NORMAL sync is the WAL companion. Memory databases keep
  // the memory journal. Foreign keys are enforced on every connection.
  if (file !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

function tempExportPath(): string {
  return `${osModule.tmpdir()}/titanos-image-${process.pid}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 10)}.db`;
}

export class NodeSqliteDriver implements SqlDriver {
  readonly kind = 'node' as const;
  readonly fileBacked: boolean;
  private db: NodeSqliteDatabase;
  private closed = false;

  constructor(private readonly config: NodeSqliteDriverConfig) {
    this.fileBacked = config.file !== ':memory:';
    this.db = openDatabase(config.file);
  }

  /** Connection liveness (tracked locally; node:sqlite exposes no flag). */
  get open(): boolean {
    return !this.closed;
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: readonly SqlValue[] = []): SqlRunResult {
    const statement = this.db.prepare(sql);
    try {
      const result = statement.run(...params);
      return {
        changes: Number(result.changes),
        lastInsertRowid: Number(result.lastInsertRowid),
      };
    } finally {
      statement.close();
    }
  }

  all(sql: string, params: readonly SqlValue[] = []): SqlRow[] {
    const statement = this.db.prepare(sql);
    try {
      const rows = statement.all(...params) as Record<string, unknown>[];
      return rows.map((row) => toSqlRow(row));
    } finally {
      statement.close();
    }
  }

  get(sql: string, params: readonly SqlValue[] = []): SqlRow | null {
    const statement = this.db.prepare(sql);
    try {
      const row = statement.get(...params) as Record<string, unknown> | undefined;
      return row ? toSqlRow(row) : null;
    } finally {
      statement.close();
    }
  }

  exportImage(): Uint8Array {
    // VACUUM INTO writes a compact, checkpointed snapshot of the whole
    // database (including in-memory ones) without touching the live file.
    const path = tempExportPath();
    try {
      this.db.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
      return new Uint8Array(fsModule.readFileSync(path));
    } finally {
      fsModule.rmSync(path, { force: true });
    }
  }

  importImage(image: Uint8Array): void {
    if (!this.fileBacked) {
      throw new Error('NodeSqliteDriver.importImage requires a file-backed database');
    }
    // Validate the image by opening it before touching the live
    // database: an unreadable image must not break the connection.
    const staging = `${this.config.file}.titan-import`;
    fsModule.rmSync(staging, { force: true });
    fsModule.writeFileSync(staging, image);
    const probe = openDatabase(staging);
    try {
      probe.exec('PRAGMA schema_version;');
    } finally {
      probe.close();
    }
    // Swap: close, replace the file (WAL side files belong to the old
    // image and go with it), reopen.
    this.db.close();
    this.closed = true;
    try {
      fsModule.rmSync(`${this.config.file}-wal`, { force: true });
      fsModule.rmSync(`${this.config.file}-shm`, { force: true });
      fsModule.renameSync(staging, this.config.file);
      this.db = openDatabase(this.config.file);
      this.closed = false;
    } finally {
      fsModule.rmSync(staging, { force: true });
    }
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }

  destroy(): void {
    this.close();
    if (this.fileBacked) {
      fsModule.rmSync(this.config.file, { force: true });
      fsModule.rmSync(`${this.config.file}-wal`, { force: true });
      fsModule.rmSync(`${this.config.file}-shm`, { force: true });
    }
  }
}
