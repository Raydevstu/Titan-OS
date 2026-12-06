/**
 * SqlitePluginStore - the Phase 4 swap point for the core
 * plugin-manager's PluginStore contract (003 sections 7, 15-16):
 * installed records, permission grants and metric samples persist to
 * the plugins / plugin_permissions / plugin_metrics tables (migration
 * 0006).
 *
 * TypeScript structural typing keeps the layering clean: this adapter
 * satisfies core's PluginStore interface without infrastructure
 * importing core (007 section 2: infrastructure sits below core) - the
 * same pattern as SqliteSessionStorage in Phase 3.
 */
import type { PluginState, TitanPermission } from '@titan/types';
import type { PluginRepository, PluginMetricRow, PluginRecordRow } from '../repositories/plugin_repository';

export class SqlitePluginStore {
  constructor(private readonly repository: PluginRepository) {}

  /** Every persisted plugin record (boot-time reconciliation). */
  listRecords(): readonly PluginRecordRow[] {
    return this.repository.listRecords();
  }

  /** Upsert one plugin record. */
  saveRecord(record: PluginRecordRow): void {
    this.repository.saveRecord(record);
  }

  /** Remove a plugin record and its grants (uninstall). */
  removeRecord(pluginId: string): void {
    this.repository.removeRecord(pluginId);
  }

  /** Append a metrics sample (plugin_metrics table). */
  appendMetric(metric: PluginMetricRow): void {
    this.repository.appendMetric(metric);
  }

  /** Newest-first metrics samples for a plugin. */
  listMetrics(pluginId: string, limit?: number): readonly PluginMetricRow[] {
    return this.repository.listMetrics(pluginId, limit);
  }

  /** Replace the grant set for a plugin (install-time review). */
  replaceGrants(pluginId: string, permissions: readonly TitanPermission[]): void {
    this.repository.replacePermissions(pluginId, permissions);
  }

  /** Granted permissions for a plugin (revocation history kept). */
  listGrants(pluginId: string): readonly TitanPermission[] {
    return this.repository.listGrants(pluginId);
  }

  /** Current persisted state for one plugin, or null when unknown. */
  stateOf(pluginId: string): PluginState | null {
    return this.repository.getRecord(pluginId)?.state ?? null;
  }
}
