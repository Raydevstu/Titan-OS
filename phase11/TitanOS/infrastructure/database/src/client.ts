/**
 * DatabaseClient - the repository-facing database surface (007 section 2).
 *
 * Responsibilities:
 *  - open a driver (file-backed Node SQLite or image-backed WASM SQLite)
 *  - load a persisted image when one exists (browser durability), with
 *    automatic fresh-database recovery when the image is unreadable
 *  - run all pending migrations on open (fresh install just works)
 *  - expose transactional writes with savepoint nesting (007 sections
 *    29-30: no partial commits)
 *  - notify listeners after commits on given tables (auto-backup queue,
 *    007 section 38) and persist the database image after every
 *    committed transaction (browser runtimes)
 *  - maintain system_metadata (schema epoch, cipher description)
 */
import { getLogger } from '@titan/logging';
import type { SqlDriver, SqlRow, SqlRunResult, SqlValue } from './provider/driver';
import type { DatabaseImageStore } from './provider/image-store';
import { MigrationRunner } from './migrations/runner';
import type { MigrationDefinition } from './migrations/registry';
import { AesGcmCipher } from './crypto/cipher';
import type { CipherKeyProvider } from './crypto/cipher';

const log = getLogger('infrastructure-database');

export type WriteListener = (tables: ReadonlySet<string>) => void;

export interface DatabaseClientOptions {
  /** Factory so a corrupted image can be recovered with a fresh driver. */
  readonly createDriver: () => SqlDriver | Promise<SqlDriver>;
  /** Migration set, in execution order (use MIGRATIONS). */
  readonly migrations: readonly MigrationDefinition[];
  /** Logical database name; keys the persisted image. */
  readonly databaseName: string;
  /** Image store for WASM drivers (browser persistence). */
  readonly imageStore?: DatabaseImageStore;
  /** Key provider enabling settings encryption (004 section 12). */
  readonly keyProvider?: CipherKeyProvider;
}

export class DatabaseClient {
  public readonly databaseName: string;
  private readonly imageStore: DatabaseImageStore | null;
  private readonly runner: MigrationRunner;
  private readonly cipher: AesGcmCipher | null;
  private readonly writeListeners = new Set<WriteListener>();
  private transactionDepth = 0;
  private transactionTables = new Set<string>();
  private persistPromise: Promise<void> = Promise.resolve();
  private closed = false;

  /** Migrations applied while opening (fresh-install evidence). */
  public readonly migrationsAppliedAtOpen: readonly MigrationDefinition[];
  /** Milliseconds spent opening (target < 250 ms, 004 section 13). */
  public readonly openTimeMs: number;
  /** True when a previously persisted image was restored. */
  public readonly restoredFromImage: boolean;

  private constructor(
    public readonly driver: SqlDriver,
    options: DatabaseClientOptions,
    init: {
      readonly applied: readonly MigrationDefinition[];
      readonly cipher: AesGcmCipher | null;
      readonly openTimeMs: number;
      readonly restoredFromImage: boolean;
    },
  ) {
    this.databaseName = options.databaseName;
    this.imageStore = options.imageStore ?? null;
    this.runner = new MigrationRunner(driver, options.migrations);
    this.cipher = init.cipher;
    this.migrationsAppliedAtOpen = init.applied;
    this.openTimeMs = init.openTimeMs;
    this.restoredFromImage = init.restoredFromImage;
  }

  /** Open a client: driver -> image import -> migrations -> cipher. */
  static async open(options: DatabaseClientOptions): Promise<DatabaseClient> {
    const startedAt = Date.now();
    let driver = await options.createDriver();
    let restoredFromImage = false;

    if (options.imageStore) {
      const image = await options.imageStore.load(options.databaseName);
      if (image && image.length > 0) {
        try {
          driver.importImage(image);
          restoredFromImage = true;
        } catch (error) {
          log.warn('stored database image unreadable; starting fresh', {
            database: options.databaseName,
            error: String(error),
          });
          driver.close();
          driver = await options.createDriver();
        }
      }
    }

    // Fresh install (or unreadable image): every pending migration runs
    // inside open, so callers always see a migrated database.
    const probeRunner = new MigrationRunner(driver, options.migrations);
    const applied = probeRunner.applyAll();
    if (applied.length > 0) {
      log.info('migrations applied', {
        database: options.databaseName,
        origin: restoredFromImage ? 'image' : 'fresh',
        count: applied.length,
        latest: applied[applied.length - 1]?.id,
      });
    }

    const cipher = options.keyProvider ? await AesGcmCipher.create(options.keyProvider) : null;
    const client = new DatabaseClient(driver, options, {
      applied,
      cipher,
      openTimeMs: Date.now() - startedAt,
      restoredFromImage,
    });

    client.setSystemMetadata('titan.schema.latest', client.runner.status().latest ?? '(none)');
    client.setSystemMetadata('titan.cipher', cipher ? AesGcmCipher.description : 'none');
    if (client.imageStore) {
      await client.flush();
    }
    return client;
  }

  /** Column-level cipher (null when no key provider was configured). */
  getCipher(): AesGcmCipher | null {
    return this.cipher;
  }

  /** Migration runner access (health checks, tooling). */
  get migrations(): MigrationRunner {
    return this.runner;
  }

  get open(): boolean {
    return !this.closed && this.driver.open;
  }

  exec(sql: string): void {
    this.assertOpen();
    this.driver.exec(sql);
  }

  run(sql: string, params?: readonly SqlValue[]): SqlRunResult {
    this.assertOpen();
    return this.driver.run(sql, params);
  }

  all(sql: string, params?: readonly SqlValue[]): SqlRow[] {
    this.assertOpen();
    return this.driver.all(sql, params);
  }

  get(sql: string, params?: readonly SqlValue[]): SqlRow | null {
    this.assertOpen();
    return this.driver.get(sql, params);
  }

  /**
   * Run `action` inside a transaction. Nested calls use savepoints so a
   * failure rolls back exactly the failed scope (007 section 30: no
   * partial commits). `tables` feeds the post-commit write
   * notification consumed by the auto-backup queue (007 section 38).
   */
  withTransaction<T>(tables: readonly string[], action: () => T): T {
    this.assertOpen();
    if (this.transactionDepth > 0) {
      const savepoint = `titan_sp_${String(this.transactionDepth)}`;
      this.transactionDepth += 1;
      this.transactionTables = new Set([...this.transactionTables, ...tables]);
      this.driver.exec(`SAVEPOINT ${savepoint}`);
      try {
        const result = action();
        this.driver.exec(`RELEASE SAVEPOINT ${savepoint}`);
        return result;
      } catch (error) {
        this.driver.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        this.driver.exec(`RELEASE SAVEPOINT ${savepoint}`);
        throw error;
      }
    }
    this.driver.exec('BEGIN IMMEDIATE');
    this.transactionDepth = 1;
    this.transactionTables = new Set(tables);
    try {
      const result = action();
      this.driver.exec('COMMIT');
      const touched = this.transactionTables;
      this.transactionDepth = 0;
      this.transactionTables = new Set<string>();
      this.notifyCommit(touched);
      return result;
    } catch (error) {
      this.driver.exec('ROLLBACK');
      this.transactionDepth = 0;
      this.transactionTables = new Set<string>();
      throw error;
    }
  }

  /** Subscribe to post-commit write notifications (auto-backup queue). */
  onWrite(listener: WriteListener): () => void {
    this.writeListeners.add(listener);
    return () => {
      this.writeListeners.delete(listener);
    };
  }

  /** Read a system_metadata row (007 section 7). */
  getSystemMetadata(key: string): string | null {
    this.assertOpen();
    const row = this.driver.get('SELECT value FROM system_metadata WHERE key = ?', [key]);
    return row && row.value !== null ? String(row.value) : null;
  }

  /** Upsert a system_metadata row (007 section 7). */
  setSystemMetadata(key: string, value: string): void {
    this.assertOpen();
    this.withTransaction(['system_metadata'], () => {
      this.driver.run(
        `INSERT INTO system_metadata (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, value, Date.now()],
      );
    });
  }

  /** Ensure any persisted image reflects the current database state. */
  async flush(): Promise<void> {
    if (this.imageStore && !this.closed) {
      await this.persistImage();
    }
    await this.persistPromise;
  }

  /**
   * Remove the persisted image and close the connection. The next open
   * recreates the database from scratch (016 Phase 3 verification:
   * "Delete Database -> Restart Application -> Database Recreates").
   */
  async deleteDatabase(): Promise<void> {
    this.assertOpen();
    if (this.imageStore) {
      await this.imageStore.remove(this.databaseName);
    }
    this.closed = true;
    this.driver.destroy();
  }

  /** Close the connection, persisting the final image first. */
  async close(): Promise<void> {
    if (this.closed) return;
    if (this.imageStore) {
      await this.persistImage();
    }
    this.closed = true;
    this.driver.close();
  }

  private notifyCommit(tables: ReadonlySet<string>): void {
    if (tables.size === 0) return;
    for (const listener of this.writeListeners) {
      try {
        listener(tables);
      } catch (error) {
        log.warn('write listener failed', { error: String(error) });
      }
    }
    if (this.imageStore) {
      void this.persistImage();
    }
  }

  private persistImage(): Promise<void> {
    if (!this.imageStore || this.closed) return Promise.resolve();
    this.persistPromise = this.imageStore
      .save(this.databaseName, this.driver.exportImage())
      .catch((error: unknown) => {
        log.error('database image persist failed', { error: String(error) });
      });
    return this.persistPromise;
  }

  private assertOpen(): void {
    if (this.closed || !this.driver.open) {
      throw new Error(`database '${this.databaseName}' is not open`);
    }
  }
}
