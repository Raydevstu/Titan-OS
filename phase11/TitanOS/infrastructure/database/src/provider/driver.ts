/**
 * SqlDriver - the Database Provider port (007 section 2):
 * Application -> Service -> Repository -> Database Provider -> SQLite.
 *
 * Both TitanOS drivers implement this contract:
 *  - NodeSqliteDriver   (node:sqlite, real file-backed SQLite + WAL)
 *  - BrowserSqliteDriver (@sqlite.org/sqlite-wasm, official SQLite WASM)
 *
 * The port keeps every upper layer driver-agnostic so the desktop
 * runtime can swap in the Rust SQLCipher provider (src-tauri/crates/
 * database-core) without touching repositories or services.
 */

/** Values bindable to a prepared statement parameter. */
export type SqlValue = string | number | null | Uint8Array;

/** A single result row; column name -> value. */
export interface SqlRow {
  readonly [column: string]: SqlValue;
}

/** Result of an INSERT/UPDATE/DELETE statement. */
export interface SqlRunResult {
  readonly changes: number;
  readonly lastInsertRowid: number;
}

/**
 * Synchronous SQLite access surface.
 *
 * Synchronous by design: both node:sqlite and the loaded SQLite WASM
 * instance execute synchronously, which keeps the workspace-session
 * storage adapter (a sync swap-point contract) real instead of
 * cache-and-hope. Async orchestration lives in DatabaseClient.
 */
export interface SqlDriver {
  /** Which engine is serving this connection. */
  readonly kind: 'node' | 'browser';
  /** True when the database lives in a real file (WAL checkpointable). */
  readonly fileBacked: boolean;
  /** False once close() has been called. */
  readonly open: boolean;

  /** Execute one or more statements (DDL batches, migration scripts). */
  exec(sql: string): void;
  /** Execute a single statement with bound parameters. */
  run(sql: string, params?: readonly SqlValue[]): SqlRunResult;
  /** Query all rows. */
  all(sql: string, params?: readonly SqlValue[]): SqlRow[];
  /** Query the first row, or null when the result is empty. */
  get(sql: string, params?: readonly SqlValue[]): SqlRow | null;

  /** Raw bytes of the whole database image (serialize). */
  exportImage(): Uint8Array;
  /** Replaces the current database with the given image (deserialize). */
  importImage(image: Uint8Array): void;

  /** Release the connection. Safe to call twice. */
  close(): void;
  /**
   * Destroy the database itself: close and remove any durable storage
   * backing this driver (files, side files). The next open recreates the
   * schema from zero (016 Phase 3 verification: Delete Database ->
   * Restart Application -> Database Recreates).
   */
  destroy(): void;
}

/** Normalize driver-specific JS values to the SqlValue contract. */
export function toSqlValue(value: unknown): SqlValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Int8Array) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  // SQLite booleans arrive as 0/1 already; anything else is a driver bug.
  if (typeof value === 'boolean') return value ? 1 : 0;
  throw new Error(`Unsupported SQLite value: ${String(value)}`);
}

/** Normalize a raw driver row into a plain SqlRow. */
export function toSqlRow(raw: Record<string, unknown>): SqlRow {
  const row: Record<string, SqlValue> = {};
  for (const [column, value] of Object.entries(raw)) {
    row[column] = toSqlValue(value);
  }
  return row;
}
