/**
 * PluginRepository - plugin framework persistence (004 plugin schema /
 * 003 sections 7, 15, 16): installed records, permission grants and
 * sandbox metric samples.
 *
 * Methods are synchronous: both SQLite drivers are synchronous engines,
 * and the PluginStore swap point (core plugin-manager) is a synchronous
 * contract - the same design as WorkspaceRepository's session storage.
 * Manifests round-trip as validated JSON: every read re-parses through
 * pluginManifestSchema (007 section 36: the database never returns
 * unvalidated payloads).
 */
import type { PluginManifest, PluginState, TitanPermission } from '@titan/types';
import { pluginManifestSchema } from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import type { SqlRow } from '../provider/driver';
import { flag, integer, integerOrNull, text, textOrNull } from './rows';

/** Persisted plugin record (structurally the core PluginStore record). */
export interface PluginRecordRow {
  readonly manifest: PluginManifest;
  readonly enabled: boolean;
  readonly state: PluginState;
  readonly installedAt: number;
  readonly updatedAt: number;
}

/** Persisted permission grant row. */
export interface PluginPermissionRow {
  readonly pluginId: string;
  readonly permission: TitanPermission;
  readonly granted: boolean;
}

/** Persisted sandbox metrics sample (structurally the core sample). */
export interface PluginMetricRow {
  readonly pluginId: string;
  readonly capturedAt: number;
  readonly invocations: number;
  readonly errors: number;
  readonly subscriptions: number;
  readonly published: number;
  readonly lastResponseMs: number | null;
}

const RECORD_COLUMNS =
  'id, plugin_id, version, name, manifest_json, state, enabled, health_score, installed_at, updated_at';

export class PluginRepository {
  constructor(
    private readonly client: DatabaseClient,
    private readonly audit: AuditSink,
  ) {}

  /** Upsert one installed-plugin record keyed on plugin_id. */
  saveRecord(record: PluginRecordRow): void {
    const manifest = pluginManifestSchema.parse(record.manifest);
    this.client.withTransaction(['plugins'], () => {
      this.client.run(
        `INSERT INTO plugins (id, plugin_id, version, name, manifest_json, state, enabled, health_score, installed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 100, ?, ?)
         ON CONFLICT (plugin_id) DO UPDATE SET
           version = excluded.version,
           name = excluded.name,
           manifest_json = excluded.manifest_json,
           state = excluded.state,
           enabled = excluded.enabled,
           updated_at = excluded.updated_at`,
        [
          pluginRowId(manifest.id),
          manifest.id,
          manifest.version,
          manifest.name,
          JSON.stringify(manifest),
          record.state,
          record.enabled ? 1 : 0,
          record.installedAt,
          record.updatedAt,
        ],
      );
    });
    this.audit.record({
      entity: 'plugin',
      entityId: manifest.id,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
  }

  /** One record by plugin id, or null. */
  getRecord(pluginId: string): PluginRecordRow | null {
    const row = this.client.get(
      `SELECT ${RECORD_COLUMNS} FROM plugins WHERE plugin_id = ?`,
      [pluginId],
    );
    return row ? mapRecordRow(row) : null;
  }

  /** All installed records, oldest install first. */
  listRecords(): PluginRecordRow[] {
    const rows = this.client.all(
      `SELECT ${RECORD_COLUMNS} FROM plugins ORDER BY installed_at ASC`,
    );
    return rows.map((row) => mapRecordRow(row));
  }

  /** Remove a plugin record (cascades to permissions and metrics). */
  removeRecord(pluginId: string): void {
    this.client.withTransaction(['plugins', 'plugin_permissions', 'plugin_metrics'], () => {
      this.client.run('DELETE FROM plugins WHERE plugin_id = ?', [pluginId]);
    });
    this.audit.record({
      entity: 'plugin',
      entityId: pluginId,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  /** Replace the full grant set for a plugin (install-time review). */
  replacePermissions(pluginId: string, permissions: readonly TitanPermission[]): void {
    this.client.withTransaction(['plugin_permissions'], () => {
      this.client.run('DELETE FROM plugin_permissions WHERE plugin_id = ?', [pluginId]);
      const now = Date.now();
      for (const permission of permissions) {
        this.client.run(
          `INSERT INTO plugin_permissions (id, plugin_id, permission, granted, created_at)
           VALUES (?, ?, ?, 1, ?)`,
          [permissionRowId(pluginId, permission), pluginId, permission, now],
        );
      }
    });
  }

  /** Granted permissions for a plugin (revoked rows excluded). */
  listGrants(pluginId: string): TitanPermission[] {
    const rows = this.client.all(
      `SELECT plugin_id, permission, granted FROM plugin_permissions
       WHERE plugin_id = ? AND granted = 1 ORDER BY permission ASC`,
      [pluginId],
    );
    return rows.map((row) => text(row, 'permission') as TitanPermission);
  }

  /** Mark one permission granted or revoked (fail-closed revocation). */
  setGrant(pluginId: string, permission: TitanPermission, granted: boolean): void {
    this.client.withTransaction(['plugin_permissions'], () => {
      this.client.run(
        `INSERT INTO plugin_permissions (id, plugin_id, permission, granted, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (plugin_id, permission) DO UPDATE SET granted = excluded.granted`,
        [permissionRowId(pluginId, permission), pluginId, permission, granted ? 1 : 0, Date.now()],
      );
    });
  }

  /** Append a sandbox metrics sample (plugin_metrics, 003 section 15). */
  appendMetric(metric: PluginMetricRow): void {
    this.client.withTransaction(['plugin_metrics'], () => {
      this.client.run(
        `INSERT INTO plugin_metrics
           (id, plugin_id, memory_usage, cpu_usage, error_count, response_time, invocations, subscriptions, published, timestamp)
         VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)`,
        [
          metricRowId(),
          metric.pluginId,
          metric.errors,
          metric.lastResponseMs,
          metric.invocations,
          metric.subscriptions,
          metric.published,
          metric.capturedAt,
        ],
      );
    });
  }

  /** Newest-first metrics samples for a plugin (default last 20). */
  listMetrics(pluginId: string, limit = 20): PluginMetricRow[] {
    const rows = this.client.all(
      `SELECT plugin_id, error_count, response_time, invocations, subscriptions, published, timestamp
       FROM plugin_metrics WHERE plugin_id = ? ORDER BY timestamp DESC LIMIT ?`,
      [pluginId, limit],
    );
    return rows.map((row) => mapMetricRow(row));
  }
}

function mapRecordRow(row: SqlRow): PluginRecordRow {
  const raw = textOrNull(row, 'manifest_json');
  const manifest = pluginManifestSchema.parse(raw ? JSON.parse(raw) : null);
  return {
    manifest,
    enabled: flag(row, 'enabled'),
    state: text(row, 'state') as PluginState,
    installedAt: integer(row, 'installed_at'),
    updatedAt: integer(row, 'updated_at'),
  };
}

function mapMetricRow(row: SqlRow): PluginMetricRow {
  return {
    pluginId: text(row, 'plugin_id'),
    capturedAt: integer(row, 'timestamp'),
    invocations: integer(row, 'invocations'),
    errors: integer(row, 'error_count'),
    subscriptions: integer(row, 'subscriptions'),
    published: integer(row, 'published'),
    lastResponseMs: integerOrNull(row, 'response_time'),
  };
}

/** Deterministic row id (UUID-shaped, stable across upserts). */
function pluginRowId(pluginId: string): string {
  return `plg_${pluginId.replace(/[^a-z0-9-]/gi, '_')}`;
}

function permissionRowId(pluginId: string, permission: string): string {
  return `prm_${pluginId.replace(/[^a-z0-9-]/gi, '_')}_${permission.replace(/[^a-z0-9-]/gi, '_')}`;
}

function metricRowId(): string {
  return `pmt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
