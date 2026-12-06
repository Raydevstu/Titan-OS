import type { TitanPermission } from '@titan/types';
import { PermissionDeniedError, UnknownPermissionError } from './errors';

/** The full supported permission catalog (003 section 16). */
export const ALL_PERMISSIONS: readonly TitanPermission[] = [
  'filesystem.read',
  'filesystem.write',
  'memory.read',
  'memory.write',
  'projects.read',
  'projects.write',
  'notes.read',
  'notes.write',
  'monitoring.read',
  'monitoring.write',
  'network.http',
  'network.websocket',
  'dashboard.create',
];

export type PermissionChangeListener = (
  pluginId: string,
  granted: readonly TitanPermission[],
) => void;

/**
 * PermissionSystem - install-time permission review and runtime
 * enforcement (003 sections 16, 22: declare -> review -> grant).
 *
 * Grants live per plugin id; the sandbox calls `assert` on every gated
 * API access so undeclared or revoked permissions fail closed.
 */
export class PermissionSystem {
  private readonly grants = new Map<string, Set<TitanPermission>>();
  private readonly listeners = new Set<PermissionChangeListener>();

  /** Validate a permission identifier against the catalog. */
  static validatePermission(permission: string): TitanPermission {
    if (!ALL_PERMISSIONS.includes(permission as TitanPermission)) {
      throw new UnknownPermissionError(permission);
    }
    return permission as TitanPermission;
  }

  /** Grant one permission (install flow / user review). */
  grant(pluginId: string, permission: TitanPermission): void {
    PermissionSystem.validatePermission(permission);
    this.bucket(pluginId).add(permission);
    this.notify(pluginId);
  }

  /** Revoke one permission; further gated access fails closed. */
  revoke(pluginId: string, permission: TitanPermission): void {
    this.bucket(pluginId).delete(permission);
    this.notify(pluginId);
  }

  /** Replace the full grant set (manifest review at install time). */
  setGrants(pluginId: string, permissions: readonly TitanPermission[]): void {
    const bucket = new Set(permissions.map((permission) => PermissionSystem.validatePermission(permission)));
    this.grants.set(pluginId, bucket);
    this.notify(pluginId);
  }

  /** True when the plugin holds the permission. */
  has(pluginId: string, permission: TitanPermission): boolean {
    return this.grants.get(pluginId)?.has(permission) ?? false;
  }

  /** Fail closed: throws PermissionDeniedError without the grant. */
  assert(pluginId: string, permission: TitanPermission): void {
    if (!this.has(pluginId, permission)) {
      throw new PermissionDeniedError(pluginId, permission);
    }
  }

  /** Snapshot of the plugin's grants (UI, persistence). */
  grantsFor(pluginId: string): readonly TitanPermission[] {
    return [...(this.grants.get(pluginId) ?? [])];
  }

  /** Drop every grant for a plugin (uninstall). */
  clear(pluginId: string): void {
    this.grants.delete(pluginId);
    this.notify(pluginId);
  }

  /** Grant-change subscription (plugin manager UI, audit surfaces). */
  onChange(listener: PermissionChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private bucket(pluginId: string): Set<TitanPermission> {
    let bucket = this.grants.get(pluginId);
    if (!bucket) {
      bucket = new Set<TitanPermission>();
      this.grants.set(pluginId, bucket);
    }
    return bucket;
  }

  private notify(pluginId: string): void {
    const snapshot = this.grantsFor(pluginId);
    for (const listener of this.listeners) {
      try {
        listener(pluginId, snapshot);
      } catch {
        // Listener failures never break the permission system.
      }
    }
  }
}
