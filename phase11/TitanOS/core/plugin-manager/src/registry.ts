import type {
  EpochMs,
  InstalledPlugin,
  PluginManifest,
  PluginState,
} from '@titan/types';
import { DuplicatePluginError, IllegalPluginTransitionError, UnknownPluginError } from './errors';
import { canTransitionPlugin } from './lifecycle';

export type PluginRecordListener = (record: InstalledPlugin, previous: PluginState) => void;

/**
 * PluginRegistry - the in-memory book of installed plugins and their
 * lifecycle states (003 sections 8-9). All state moves pass through
 * `setState`, which enforces the legal transition table; listeners
 * (the plugin manager service) fan changes out to the event bus.
 */
export class PluginRegistry {
  private readonly records = new Map<string, InstalledPlugin>();
  private readonly listeners = new Set<PluginRecordListener>();

  /** Install a new record; duplicate ids are rejected. */
  register(record: InstalledPlugin): InstalledPlugin {
    if (this.records.has(record.id)) {
      throw new DuplicatePluginError(record.id);
    }
    this.records.set(record.id, record);
    return record;
  }

  /** Replace a record wholesale (persisted-state reconciliation at boot). */
  replace(record: InstalledPlugin): void {
    this.records.set(record.id, record);
  }

  /** Look up a plugin; undefined when not installed. */
  get(pluginId: string): InstalledPlugin | undefined {
    return this.records.get(pluginId);
  }

  /** Look up a plugin; UnknownPluginError when not installed. */
  require(pluginId: string): InstalledPlugin {
    const record = this.records.get(pluginId);
    if (!record) throw new UnknownPluginError(pluginId);
    return record;
  }

  /** True when a plugin with this id is installed. */
  has(pluginId: string): boolean {
    return this.records.has(pluginId);
  }

  /** All installed records, insertion ordered. */
  list(): readonly InstalledPlugin[] {
    return [...this.records.values()];
  }

  /** Records filtered by state (plugin manager UI). */
  listByState(state: PluginState): readonly InstalledPlugin[] {
    return this.list().filter((record) => record.state === state);
  }

  /**
   * Transition a plugin's state. Illegal moves throw
   * IllegalPluginTransitionError; legal moves update the record and
   * notify listeners with the previous state.
   */
  setState(pluginId: string, next: PluginState, updatedAt: EpochMs = Date.now()): InstalledPlugin {
    const current = this.require(pluginId);
    if (current.state === next) return current;
    if (!canTransitionPlugin(current.state, next)) {
      throw new IllegalPluginTransitionError(pluginId, current.state, next);
    }
    const updated: InstalledPlugin = { ...current, state: next, updatedAt };
    this.records.set(pluginId, updated);
    for (const listener of this.listeners) {
      try {
        listener(updated, current.state);
      } catch {
        // Listener failures never break the registry.
      }
    }
    return updated;
  }

  /** Patch a record (enabled flag flips do not move the state machine). */
  patch(pluginId: string, patch: Partial<Pick<InstalledPlugin, 'enabled'>>, updatedAt: EpochMs = Date.now()): InstalledPlugin {
    const current = this.require(pluginId);
    const updated: InstalledPlugin = { ...current, ...patch, updatedAt };
    this.records.set(pluginId, updated);
    return updated;
  }

  /** Remove a record entirely (uninstall). */
  remove(pluginId: string): void {
    this.records.delete(pluginId);
  }

  /** Number of installed records. */
  get size(): number {
    return this.records.size;
  }

  /** Subscribe to state transitions. */
  onChange(listener: PluginRecordListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Manifest accessor for loader dependency resolution. */
  manifestOf(pluginId: string): PluginManifest {
    return this.require(pluginId).manifest;
  }
}
