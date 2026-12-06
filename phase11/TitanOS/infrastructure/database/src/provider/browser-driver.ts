/**
 * BrowserSqliteDriver - SQLite provider for the web and desktop webview
 * runtimes, built on the official SQLite WASM build
 * (@sqlite.org/sqlite-wasm: real SQLite, FTS5 enabled).
 *
 * The database lives in WASM memory; DatabaseClient persists the full
 * database image through a DatabaseImageStore (IndexedDB in browsers,
 * memory in constrained test environments).
 *
 * Import from '@titan/infrastructure-database/browser'.
 */
import { default as sqlite3InitModule } from '@sqlite.org/sqlite-wasm';
import type { Database, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import type { SqlDriver, SqlRow, SqlRunResult, SqlValue } from './driver';
import { toSqlRow } from './driver';

export interface BrowserSqliteDriverConfig {
  /**
   * Resolves `sqlite3.wasm` for environments where the default
   * module-relative URL does not work (Vite builds): pass a `?url`
   * imported asset URL. Ignored under Node, which loads the wasm
   * from the package directory.
   */
  readonly locateWasm?: (file: string) => string;
}

type InitModuleFn = (config?: {
  readonly print?: (text: string) => void;
  readonly printErr?: (text: string) => void;
  readonly locateFile?: (file: string) => string;
}) => Promise<Sqlite3Static>;

const initModule = sqlite3InitModule as unknown as InitModuleFn;

export class BrowserSqliteDriver implements SqlDriver {
  readonly kind = 'browser' as const;
  readonly fileBacked = false;

  private constructor(
    private readonly sqlite3: Sqlite3Static,
    private readonly db: Database,
  ) {
    db.exec('PRAGMA foreign_keys = ON;');
  }

  /** Initialize the SQLite WASM engine and open an in-memory database. */
  static async create(config: BrowserSqliteDriverConfig = {}): Promise<BrowserSqliteDriver> {
    const sqlite3 = await initModule({
      print: () => undefined,
      printErr: () => undefined,
      ...(config.locateWasm ? { locateFile: config.locateWasm } : {}),
    });
    const db = new sqlite3.oo1.DB({ filename: ':memory:' });
    return new BrowserSqliteDriver(sqlite3, db);
  }

  get open(): boolean {
    return this.db.isOpen();
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: readonly SqlValue[] = []): SqlRunResult {
    const statement = this.db.prepare(sql);
    try {
      if (params.length > 0) {
        statement.bind([...params]);
      }
      statement.step();
      const changes = this.db.changes(false) as unknown as number;
      const lastInsertRowid = this.db.selectValue(
        'SELECT last_insert_rowid()',
        undefined,
        this.sqlite3.capi.SQLITE_INTEGER,
      ) as number;
      return { changes, lastInsertRowid };
    } finally {
      statement.finalize();
    }
  }

  all(sql: string, params: readonly SqlValue[] = []): SqlRow[] {
    const bind = params.length > 0 ? [...params] : undefined;
    const rows = this.db.selectObjects(sql, bind);
    return rows.map((row) => toSqlRow(row as Record<string, unknown>));
  }

  get(sql: string, params: readonly SqlValue[] = []): SqlRow | null {
    const bind = params.length > 0 ? [...params] : undefined;
    const row = this.db.selectObject(sql, bind);
    return row ? toSqlRow(row as Record<string, unknown>) : null;
  }

  exportImage(): Uint8Array {
    return this.sqlite3.capi.sqlite3_js_db_export(this.db);
  }

  importImage(image: Uint8Array): void {
    const pImage = this.sqlite3.wasm.allocFromTypedArray(image);
    const flags =
      this.sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE |
      this.sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
    const rc = this.sqlite3.capi.sqlite3_deserialize(
      this.db,
      'main',
      pImage,
      image.length,
      image.length,
      flags,
    );
    if (rc !== this.sqlite3.capi.SQLITE_OK) {
      throw new Error(`sqlite3_deserialize failed with code ${String(rc)}`);
    }
    // The image replaces any prior schema; reapply connection pragmas.
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  close(): void {
    if (this.db.isOpen()) {
      this.db.close();
    }
  }

  destroy(): void {
    // The image store owns the durable copy; closing is enough here.
    this.close();
  }
}
