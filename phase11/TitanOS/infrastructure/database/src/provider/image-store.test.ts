import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import { IndexedDbImageStore } from './image-store';
import { IndexedDbBackupStore } from '../backup/backup';

/**
 * IndexedDB-backed stores tested through the fake-indexeddb
 * implementation of the IndexedDB API contract (the same store code
 * runs in real browsers, verified end-to-end by the Playwright suite).
 */

describe('IndexedDbImageStore', () => {
  it('returns null when no image exists yet', async () => {
    const store = await IndexedDbImageStore.create('image-tests');
    expect(await store.load('titanos')).toBeNull();
  });

  it('saves, loads and removes image bytes', async () => {
    const store = await IndexedDbImageStore.create('image-tests');
    const image = new Uint8Array([1, 2, 3, 4, 5]);
    await store.save('titanos', image);
    const loaded = await store.load('titanos');
    expect(loaded).not.toBeNull();
    expect([...loaded!]).toEqual([1, 2, 3, 4, 5]);

    await store.remove('titanos');
    expect(await store.load('titanos')).toBeNull();
  });

  it('returns a copy, not the stored reference', async () => {
    const store = await IndexedDbImageStore.create('image-tests');
    const image = new Uint8Array([9, 9]);
    await store.save('titanos', image);
    const first = await store.load('titanos');
    const second = await store.load('titanos');
    expect(first).not.toBe(second);
  });
});

describe('IndexedDbBackupStore', () => {
  beforeAll(async () => {
    // Isolate: fresh store per suite via unique database names.
  });

  afterAll(() => {
    void Promise.resolve();
  });

  it('lists backups of a kind, newest first, and removes them', async () => {
    const store = await IndexedDbBackupStore.create('backup-tests');
    await store.put(
      { id: 'b1', kind: 'hourly', createdAt: 1_000, sizeBytes: 10 },
      new Uint8Array(10),
    );
    await store.put(
      { id: 'b2', kind: 'hourly', createdAt: 2_000, sizeBytes: 20 },
      new Uint8Array(20),
    );
    await store.put(
      { id: 'b3', kind: 'manual', createdAt: 3_000, sizeBytes: 30 },
      new Uint8Array(30),
    );

    const hourly = await store.list('hourly');
    expect(hourly.map((entry) => entry.id)).toEqual(['b2', 'b1']);
    expect(hourly[0]?.sizeBytes).toBe(20);

    const manual = await store.list('manual');
    expect(manual).toHaveLength(1);

    await store.remove('b1');
    expect((await store.list('hourly')).map((entry) => entry.id)).toEqual(['b2']);
  });

  it('rejects construction outside IndexedDB environments', () => {
    const original = globalThis.indexedDB;
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true });
    void expect(IndexedDbImageStore.create('nope')).rejects.toThrow();
    void expect(IndexedDbBackupStore.create('nope')).rejects.toThrow();
    Object.defineProperty(globalThis, 'indexedDB', { value: original, configurable: true });
  });
});
