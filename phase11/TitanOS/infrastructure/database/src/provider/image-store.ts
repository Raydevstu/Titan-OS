/**
 * DatabaseImageStore - persistence port for SQLite WASM database images
 * (browser runtime). The Node driver is file-backed and does not need
 * one; the browser driver serializes the whole database into an image
 * that is stored here.
 */

/** Contract for storing whole-database images. */
export interface DatabaseImageStore {
  load(name: string): Promise<Uint8Array | null>;
  save(name: string, image: Uint8Array): Promise<void>;
  remove(name: string): Promise<void>;
}

/** In-memory image store (tests, constrained environments). */
export class MemoryImageStore implements DatabaseImageStore {
  private readonly images = new Map<string, Uint8Array>();

  async load(name: string): Promise<Uint8Array | null> {
    const image = this.images.get(name);
    return image ? new Uint8Array(image) : null;
  }

  async save(name: string, image: Uint8Array): Promise<void> {
    this.images.set(name, new Uint8Array(image));
  }

  async remove(name: string): Promise<void> {
    this.images.delete(name);
  }

  /** Number of stored images (test assertions). */
  get size(): number {
    return this.images.size;
  }
}

/**
 * IndexedDbImageStore - browser persistence for database images
 * (durable across reloads and restarts; survives "database deleted"
 * recovery flows by simply starting from no image).
 */
export class IndexedDbImageStore implements DatabaseImageStore {
  static readonly OBJECT_STORE = 'titan-images';

  private constructor(private readonly database: IDBDatabase) {}

  static async create(databaseName = 'titanos'): Promise<IndexedDbImageStore> {
    if (typeof indexedDB === 'undefined') {
      throw new Error('IndexedDbImageStore requires a browser IndexedDB implementation');
    }
    const database = await openDatabase(databaseName);
    return new IndexedDbImageStore(database);
  }

  async load(name: string): Promise<Uint8Array | null> {
    const value = await requestToPromise(() =>
      this.database
        .transaction(IndexedDbImageStore.OBJECT_STORE, 'readonly')
        .objectStore(IndexedDbImageStore.OBJECT_STORE)
        .get(name),
    );
    return value instanceof Uint8Array ? new Uint8Array(value) : null;
  }

  async save(name: string, image: Uint8Array): Promise<void> {
    await requestToPromise(() =>
      this.database
        .transaction(IndexedDbImageStore.OBJECT_STORE, 'readwrite')
        .objectStore(IndexedDbImageStore.OBJECT_STORE)
        .put(new Uint8Array(image), name),
    );
  }

  async remove(name: string): Promise<void> {
    await requestToPromise(() =>
      this.database
        .transaction(IndexedDbImageStore.OBJECT_STORE, 'readwrite')
        .objectStore(IndexedDbImageStore.OBJECT_STORE)
        .delete(name),
    );
  }
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IndexedDbImageStore.OBJECT_STORE)) {
        request.result.createObjectStore(IndexedDbImageStore.OBJECT_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error(`IndexedDB open failed: ${name}`));
  });
}

function requestToPromise<T>(run: () => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = run();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}
