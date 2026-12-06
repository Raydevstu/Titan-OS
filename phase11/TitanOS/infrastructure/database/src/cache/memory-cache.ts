/**
 * MemoryCache - the current-tier caching layer (007 section 37):
 * settings, workspace layouts, plugin registry, recent notes.
 */

export interface CacheEntry<T> {
  readonly value: T;
  readonly expiresAt: number;
}

export class MemoryCache<T> {
  private readonly entries = new Map<string, CacheEntry<T>>();

  constructor(
    private readonly options: {
      readonly maxEntries?: number;
      readonly ttlMs?: number;
    } = {},
  ) {
    if ((options.maxEntries ?? 128) < 1) {
      throw new Error('MemoryCache maxEntries must be at least 1');
    }
  }

  get(key: string): T | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    // Refresh recency (Map preserves insertion order).
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.entries.size >= (this.options.maxEntries ?? 128) && !this.entries.has(key)) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) {
        this.entries.delete(oldest.value);
      }
    }
    const ttlMs = this.options.ttlMs ?? 60_000;
    this.entries.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
