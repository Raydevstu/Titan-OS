import type { EpochMs, PluginManifest, PluginState } from '@titan/types';

/**
 * PluginStore - the persistence port for plugin state (the Phase 4
 * swap point, mirroring Phase 3's SessionStorage). Core defines the
 * contract; infrastructure/database ships the SQLite implementation
 * (plugins / plugin_permissions / plugin_metrics, 004 spec).
 */
export interface StoredPluginRecord {
  readonly manifest: PluginManifest;
  readonly enabled: boolean;
  readonly state: PluginState;
  readonly installedAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** One sandbox metrics sample persisted to plugin_metrics (003 section 15). */
export interface StoredPluginMetric {
  readonly pluginId: string;
  readonly capturedAt: EpochMs;
  readonly invocations: number;
  readonly errors: number;
  readonly subscriptions: number;
  readonly published: number;
  readonly lastResponseMs: number | null;
}

export interface PluginStore {
  /** Every persisted plugin record (boot-time reconciliation). */
  listRecords(): readonly StoredPluginRecord[];
  /** Upsert one plugin record. */
  saveRecord(record: StoredPluginRecord): void;
  /** Remove a plugin record and its grants (uninstall). */
  removeRecord(pluginId: string): void;
  /** Append a metrics sample (metrics table, newest last). */
  appendMetric(metric: StoredPluginMetric): void;
  /** Newest-first metrics samples for a plugin. */
  listMetrics(pluginId: string, limit?: number): readonly StoredPluginMetric[];
}

/** In-memory PluginStore (tests, and the no-database fallback at boot). */
export class InMemoryPluginStore implements PluginStore {
  private readonly records = new Map<string, StoredPluginRecord>();
  private readonly metrics = new Map<string, StoredPluginMetric[]>();

  listRecords(): readonly StoredPluginRecord[] {
    return [...this.records.values()].sort((a, b) => a.installedAt - b.installedAt);
  }

  saveRecord(record: StoredPluginRecord): void {
    this.records.set(record.manifest.id, record);
  }

  removeRecord(pluginId: string): void {
    this.records.delete(pluginId);
    this.metrics.delete(pluginId);
  }

  appendMetric(metric: StoredPluginMetric): void {
    const list = this.metrics.get(metric.pluginId) ?? [];
    list.push(metric);
    this.metrics.set(metric.pluginId, list);
  }

  listMetrics(pluginId: string, limit = 20): readonly StoredPluginMetric[] {
    const list = this.metrics.get(pluginId) ?? [];
    return list.slice(-limit).reverse();
  }
}
