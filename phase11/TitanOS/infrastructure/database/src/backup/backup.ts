/**
 * Backup service (004-Database-Spec section 11, 007 section 38):
 * automatic hourly/daily/weekly snapshots with retention 24 hourly,
 * 30 daily, 12 monthly; repository write-commits enqueue an automatic
 * backup through the client's write notifications.
 */
import { getLogger } from '@titan/logging';
import type { DatabaseClient } from '../client';

const log = getLogger('infrastructure-database');

export type BackupKind = 'hourly' | 'daily' | 'monthly' | 'manual';

export interface BackupEntry {
  readonly id: string;
  readonly kind: BackupKind;
  readonly createdAt: number;
  readonly sizeBytes: number;
}

/** Port for backup storage backends. */
export interface BackupStore {
  put(entry: BackupEntry, image: Uint8Array): Promise<void>;
  list(kind: BackupKind): Promise<readonly BackupEntry[]>;
  remove(id: string): Promise<void>;
}

/** Retention per automatic kind (004 section 11). */
export const RETENTION: Readonly<Record<BackupKind, number>> = {
  hourly: 24,
  daily: 30,
  monthly: 12,
  manual: 100,
};

/**
 * IndexedDbBackupStore - browser persistence for backup images, kept in
 * a dedicated IndexedDB database so deleting the live database image
 * never touches the backups.
 */
export class IndexedDbBackupStore implements BackupStore {
  private static readonly STORE = 'titan-backups';

  private constructor(private readonly database: IDBDatabase) {}

  static async create(databaseName = 'titanos-backups'): Promise<IndexedDbBackupStore> {
    if (typeof indexedDB === 'undefined') {
      throw new Error('IndexedDbBackupStore requires a browser IndexedDB implementation');
    }
    return new IndexedDbBackupStore(
      await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(databaseName, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(IndexedDbBackupStore.STORE)) {
            request.result.createObjectStore(IndexedDbBackupStore.STORE, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(request.error ?? new Error(`IndexedDB open failed: ${databaseName}`));
      }),
    );
  }

  async put(entry: BackupEntry, image: Uint8Array): Promise<void> {
    await this.request(() =>
      this.database
        .transaction(IndexedDbBackupStore.STORE, 'readwrite')
        .objectStore(IndexedDbBackupStore.STORE)
        .put({ id: entry.id, kind: entry.kind, createdAt: entry.createdAt, sizeBytes: entry.sizeBytes, image: new Uint8Array(image) }),
    );
  }

  async list(kind: BackupKind): Promise<readonly BackupEntry[]> {
    const records = (await this.request(() =>
      this.database
        .transaction(IndexedDbBackupStore.STORE, 'readonly')
        .objectStore(IndexedDbBackupStore.STORE)
        .getAll(),
    )) as readonly { id: string; kind: string; createdAt: number; sizeBytes: number }[];
    return records
      .filter((record) => record.kind === kind)
      .map((record) => ({
        id: record.id,
        kind: record.kind as BackupKind,
        createdAt: record.createdAt,
        sizeBytes: record.sizeBytes,
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async remove(id: string): Promise<void> {
    await this.request(() =>
      this.database
        .transaction(IndexedDbBackupStore.STORE, 'readwrite')
        .objectStore(IndexedDbBackupStore.STORE)
        .delete(id),
    );
  }

  private request<T>(run: () => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const request = run();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
    });
  }
}

/** Tables whose writes queue an automatic backup (007 section 38). */
export const CRITICAL_TABLES: ReadonlySet<string> = new Set([
  'workspaces',
  'workspace_sessions',
  'notes',
  'note_versions',
  'note_attachments',
  'sticky_notes',
  'dashboards',
  'dashboard_widgets',
  'settings',
]);

/** In-memory backup store (tests). */
export class MemoryBackupStore implements BackupStore {
  private readonly entries = new Map<string, { entry: BackupEntry; image: Uint8Array }>();

  async put(entry: BackupEntry, image: Uint8Array): Promise<void> {
    this.entries.set(entry.id, { entry, image: new Uint8Array(image) });
  }

  async list(kind: BackupKind): Promise<readonly BackupEntry[]> {
    return [...this.entries.values()]
      .map((record) => record.entry)
      .filter((entry) => entry.kind === kind)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async remove(id: string): Promise<void> {
    this.entries.delete(id);
  }

  /** Raw stored image (test verification). */
  getImage(id: string): Uint8Array | null {
    const record = this.entries.get(id);
    return record ? new Uint8Array(record.image) : null;
  }

  get size(): number {
    return this.entries.size;
  }
}

export class BackupService {
  private autoBackupTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeWrites: (() => void) | null = null;
  private lastAutoBackupAt = 0;

  constructor(
    private readonly client: DatabaseClient,
    private readonly store: BackupStore,
    private readonly options: { readonly minIntervalMs?: number } = {},
  ) {}

  /** Create and store a full database snapshot. */
  async createBackup(kind: BackupKind, at: number = Date.now()): Promise<BackupEntry> {
    const image = this.client.driver.exportImage();
    const entry: BackupEntry = {
      id: `titanos-${kind}-${String(at)}`,
      kind,
      createdAt: at,
      sizeBytes: image.length,
    };
    await this.store.put(entry, image);
    log.info('backup created', { kind, bytes: image.length, id: entry.id });
    return entry;
  }

  /** Enforce the retention window for a kind (004 section 11). */
  async prune(kind: BackupKind): Promise<number> {
    const entries = await this.store.list(kind);
    const excess = entries.slice(RETENTION[kind]);
    for (const entry of excess) {
      await this.store.remove(entry.id);
    }
    return excess.length;
  }

  /**
   * Arm the auto-backup queue: critical-data write commits schedule a
   * debounced hourly backup (007 section 38).
   */
  attachAutoBackup(): void {
    if (this.unsubscribeWrites) return;
    this.unsubscribeWrites = this.client.onWrite((tables) => {
      const critical = [...tables].some((table) => CRITICAL_TABLES.has(table));
      if (!critical) return;
      this.scheduleAutoBackup();
    });
  }

  /** Tear down auto-backup wiring (tests, close paths). */
  detachAutoBackup(): void {
    this.unsubscribeWrites?.();
    this.unsubscribeWrites = null;
    if (this.autoBackupTimer) {
      clearTimeout(this.autoBackupTimer);
      this.autoBackupTimer = null;
    }
  }

  private scheduleAutoBackup(): void {
    const minIntervalMs = this.options.minIntervalMs ?? 60_000;
    const elapsed = Date.now() - this.lastAutoBackupAt;
    if (elapsed >= minIntervalMs) {
      void this.runAutoBackup();
      return;
    }
    if (this.autoBackupTimer) return;
    this.autoBackupTimer = setTimeout(() => {
      this.autoBackupTimer = null;
      void this.runAutoBackup();
    }, minIntervalMs - elapsed);
  }

  private async runAutoBackup(): Promise<void> {
    this.lastAutoBackupAt = Date.now();
    try {
      await this.createBackup('hourly');
      await this.prune('hourly');
    } catch (error) {
      log.error('automatic backup failed', { error: String(error) });
    }
  }
}
