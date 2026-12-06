import type {
  InstalledPlugin,
  PluginManifest,
  RegisteredApp,
} from '@titan/types';
import {
  CircularDependencyError,
  DuplicatePluginError,
  MissingDependencyError,
  PluginLoadError,
  PluginRuntimeError,
} from './errors';
import { isPluginCompatible, parsePluginManifest } from './manifest';
import type { PluginRegistry } from './registry';
import type { PermissionSystem } from './permissions';
import type { PluginSandbox, SandboxRuntime } from './sandbox';
import type { PluginStore } from './store';

/**
 * PluginLoader - the install / load / unload engine (003 sections 8, 22, 24).
 *
 *  Install: validate manifest -> compatibility check -> register ->
 *           permission review (auto-grant, documented policy) -> persist.
 *  Load:    resolve dependencies (topological, cycle-detected) ->
 *           sandbox -> entry module -> onLoad -> register app -> activate.
 *  Unload:  deactivate -> onUnload -> dispose sandbox -> unregister app.
 *
 * Hook failures mark the plugin `failed` and publish PLUGIN_FAILED; they
 * never take the shell down (003 section 30).
 */

/** Minimal logger contract handed to plugin lifecycle hooks. */
export interface PluginLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/** Context passed to plugin onLoad / onActivate hooks. */
export interface PluginLifecycleContext {
  readonly pluginId: string;
  readonly api: Record<string, unknown>;
  readonly logger: PluginLogger;
}

/** App descriptor a plugin entry module may override (003 section 10). */
export interface PluginAppDescriptor {
  readonly name?: string;
  readonly description?: string;
  readonly icon?: string;
  readonly openable?: boolean;
}

/** Structural contract every plugin entry module satisfies (003 section 10). */
export interface PluginEntryModule {
  readonly app?: PluginAppDescriptor;
  readonly component?: unknown;
  onLoad?(context: PluginLifecycleContext): void | Promise<void>;
  onActivate?(context: PluginLifecycleContext): void | Promise<void>;
  onDeactivate?(): void | Promise<void>;
  onUnload?(): void | Promise<void>;
}

/** One installable plugin discovered from a source. */
export interface PluginCandidate {
  /** Source identifier surfaced in the UI (e.g. 'bundled'). */
  readonly sourceId: string;
  /** Raw manifest JSON - untrusted until the loader validates it. */
  readonly manifest: unknown;
  /** Load the entry module (dynamic import, worker, ...). */
  loadEntry(): Promise<unknown>;
}

/** A place plugins come from (bundled directory today, marketplace in Phase 11). */
export interface PluginSource {
  readonly id: string;
  readonly label: string;
  discover(): readonly PluginCandidate[];
}

/** Shell bridges loader calls back into the app host and event bus. */
export interface PluginLoaderHost {
  registerPluginApp(app: RegisteredApp, component: unknown): void;
  unregisterPluginApp(appId: string, entry: string): void;
  publish(eventType: string, payload: Record<string, unknown>): void;
}

interface LivePlugin {
  readonly module: PluginEntryModule;
  readonly sandbox: PluginSandbox;
  readonly registeredApp: RegisteredApp | null;
}

export interface PluginLoaderOptions {
  readonly registry: PluginRegistry;
  readonly permissions: PermissionSystem;
  readonly store: PluginStore;
  readonly sandboxRuntime: SandboxRuntime;
  readonly titanVersion: string;
  readonly host: PluginLoaderHost;
  readonly logger?: PluginLogger;
}

export class PluginLoader {
  private readonly live = new Map<string, LivePlugin>();
  private readonly candidates = new Map<string, PluginCandidate>();

  constructor(private readonly options: PluginLoaderOptions) {}

  /** Registry of installed plugin records. */
  get registry(): PluginRegistry {
    return this.options.registry;
  }

  /** Permission system backing the sandbox gate. */
  get permissions(): PermissionSystem {
    return this.options.permissions;
  }

  /**
   * Install a discovered candidate: manifest validation, compatibility
   * gate, registry insert and permission review, then persist (003
   * section 22). Re-installing a previously unloaded record is allowed.
   */
  install(candidate: PluginCandidate, installOptions?: { enabled?: boolean }): InstalledPlugin {
    const manifest = parsePluginManifest(candidate.manifest);
    if (!isPluginCompatible(manifest, this.options.titanVersion)) {
      throw new PluginLoadError(
        manifest.id,
        `requires TitanOS ${manifest.minTitanVersion}, this shell runs ${this.options.titanVersion}`,
      );
    }
    const existing = this.options.registry.get(manifest.id);
    if (existing && existing.state !== 'unloaded') {
      throw new DuplicatePluginError(manifest.id);
    }
    if (existing) {
      this.options.registry.remove(manifest.id);
    }
    const now = Date.now();
    const record: InstalledPlugin = {
      id: manifest.id,
      manifest,
      state: 'installed',
      enabled: installOptions?.enabled ?? true,
      installedAt: now,
      updatedAt: now,
    };
    this.options.registry.register(record);
    this.candidates.set(manifest.id, candidate);
    // Permission review (003 section 22): the current policy grants
    // every declared permission at install time; the Phase 11
    // marketplace replaces this with explicit user review.
    this.options.permissions.setGrants(manifest.id, manifest.permissions);
    this.persist(record);
    this.options.host.publish('PLUGIN_INSTALLED', {
      pluginId: manifest.id,
      sourceId: candidate.sourceId,
      version: manifest.version,
    });
    return record;
  }

  /** Bind a candidate to an already-registered record (boot reconciliation). */
  bindCandidate(candidate: PluginCandidate): void {
    const manifest = parsePluginManifest(candidate.manifest);
    this.candidates.set(manifest.id, candidate);
  }

  /**
   * Load a plugin: resolve dependencies, create the sandbox, import the
   * entry module, run onLoad, register the app and activate (003
   * sections 8, 24). Moves installed/disabled -> loaded -> active.
   */
  async load(pluginId: string): Promise<InstalledPlugin> {
    const order = this.resolveLoadOrderSafely(pluginId);
    const loaded: InstalledPlugin[] = [];
    try {
      for (const id of order) {
        loaded.push(await this.loadOne(id));
      }
    } catch (error) {
      // Whatever loaded before the failure stays loaded; the failed
      // plugin is marked, reported and rethrown to its caller.
      this.fail(pluginId, error);
      throw error;
    }
    return loaded[loaded.length - 1] ?? this.options.registry.require(pluginId);
  }

  /**
   * Resolve the topological load order. Dependency failures mark the
   * target plugin failed without touching anything it depends on.
   */
  private resolveLoadOrderSafely(pluginId: string): string[] {
    try {
      return this.resolveLoadOrder(pluginId);
    } catch (error) {
      this.fail(pluginId, error);
      throw error;
    }
  }

  /** Deactivate a running plugin: onDeactivate, active -> loaded. */
  async deactivate(pluginId: string): Promise<InstalledPlugin> {
    const record = this.options.registry.require(pluginId);
    if (record.state !== 'active') return record;
    await this.runHook(pluginId, 'onDeactivate');
    const updated = this.options.registry.setState(pluginId, 'loaded');
    this.persist(updated);
    return updated;
  }

  /**
   * Unload a plugin: deactivate, run onUnload, dispose the sandbox and
   * unregister the app (003 section 8). The record stays installed with
   * state `unloaded`; `install` accepts it again for a fresh load.
   */
  async unload(pluginId: string): Promise<InstalledPlugin> {
    const record = this.options.registry.require(pluginId);
    if (record.state === 'active') {
      await this.runHook(pluginId, 'onDeactivate');
      this.options.registry.setState(pluginId, 'loaded');
    }
    if (this.registry.require(pluginId).state === 'loaded') {
      await this.runHook(pluginId, 'onUnload');
    }
    this.teardown(pluginId);
    const updated = this.options.registry.setState(pluginId, 'unloaded');
    this.persist(updated);
    this.options.host.publish('PLUGIN_UNLOADED', {
      pluginId,
      version: updated.manifest.version,
    });
    return updated;
  }

  /**
   * Disable a plugin: full teardown, then the record lands in
   * `disabled` with enabled=false so the next boot skips it (003 section 9).
   */
  async disable(pluginId: string): Promise<InstalledPlugin> {
    let record = this.options.registry.require(pluginId);
    if (record.state === 'active') {
      await this.runHook(pluginId, 'onDeactivate');
      this.options.registry.setState(pluginId, 'loaded');
    }
    if (this.options.registry.require(pluginId).state === 'loaded') {
      await this.runHook(pluginId, 'onUnload');
    }
    this.teardown(pluginId);
    this.options.registry.setState(pluginId, 'disabled');
    record = this.options.registry.patch(pluginId, { enabled: false });
    this.persist(record);
    this.options.host.publish('PLUGIN_DISABLED', { pluginId });
    return record;
  }

  /** Re-enable a disabled plugin and load it again. */
  async enable(pluginId: string): Promise<InstalledPlugin> {
    const record = this.options.registry.require(pluginId);
    if (record.state !== 'disabled') return record;
    const patched = this.options.registry.patch(pluginId, { enabled: true });
    this.persist(patched);
    return this.load(pluginId);
  }

  /**
   * Uninstall: teardown, remove the record, drop grants and persisted
   * state (003 section 8). The plugin can be installed fresh again.
   */
  async uninstall(pluginId: string): Promise<void> {
    const record = this.options.registry.require(pluginId);
    if (record.state === 'active') {
      await this.runHook(pluginId, 'onDeactivate');
      this.options.registry.setState(pluginId, 'loaded');
    }
    if (this.options.registry.require(pluginId).state === 'loaded') {
      await this.runHook(pluginId, 'onUnload');
    }
    this.teardown(pluginId);
    this.options.registry.remove(pluginId);
    this.options.permissions.clear(pluginId);
    this.options.store.removeRecord(pluginId);
    this.candidates.delete(pluginId);
    this.options.host.publish('PLUGIN_UNINSTALLED', { pluginId });
  }

  /** Live sandbox metrics for a loaded plugin (null otherwise). */
  metrics(pluginId: string): ReturnType<PluginSandbox['metrics']> | null {
    const live = this.live.get(pluginId);
    return live ? live.sandbox.metrics() : null;
  }

  /** Persist a metrics sample for observability surfaces. */
  snapshotMetrics(pluginId: string): void {
    const live = this.live.get(pluginId);
    if (!live) return;
    this.options.store.appendMetric(live.sandbox.snapshot());
  }

  /** True when the plugin currently owns a live sandbox. */
  isLoaded(pluginId: string): boolean {
    return this.live.has(pluginId);
  }

  /**
   * Topological load order for `pluginId` and its unloaded
   * dependencies (003 section 24): dependencies first, cycles rejected.
   */
  private resolveLoadOrder(
    pluginId: string,
    visiting: readonly string[] = [],
    seen: ReadonlySet<string> = new Set<string>(),
  ): string[] {
    if (seen.has(pluginId)) return [];
    if (visiting.includes(pluginId)) {
      throw new CircularDependencyError([...visiting, pluginId]);
    }
    const record = this.options.registry.require(pluginId);
    if (this.live.has(pluginId)) return [];
    const order: string[] = [];
    const nextVisiting = [...visiting, pluginId];
    const nextSeen = new Set(seen);
    for (const dependency of record.manifest.dependencies) {
      if (!this.options.registry.has(dependency)) {
        throw new MissingDependencyError(pluginId, dependency);
      }
      order.push(...this.resolveLoadOrder(dependency, nextVisiting, nextSeen));
    }
    nextSeen.add(pluginId);
    order.push(pluginId);
    return order;
  }

  private async loadOne(pluginId: string): Promise<InstalledPlugin> {
    const record = this.options.registry.require(pluginId);
    if (this.live.has(pluginId)) return record;

    const sandbox = this.options.sandboxRuntime.createSandbox(record.manifest);
    const context: PluginLifecycleContext = {
      pluginId,
      api: sandbox.api,
      logger: this.childLogger(pluginId),
    };

    let module: PluginEntryModule;
    try {
      module = await this.loadEntry(pluginId, record.manifest);
    } catch (error) {
      sandbox.dispose();
      throw error;
    }

    const registeredApp = buildRegisteredApp(record.manifest, module);
    this.live.set(pluginId, { module, sandbox, registeredApp });

    // installed/disabled -> loaded
    const loaded = this.options.registry.setState(pluginId, 'loaded');
    this.persist(loaded);
    this.options.host.publish('PLUGIN_LOADED', {
      pluginId,
      version: loaded.manifest.version,
    });

    const load = sandbox.runGuarded('onLoad', () => module.onLoad?.(context));
    if (!load.ok) {
      throw new PluginRuntimeError(pluginId, 'onLoad', load.error);
    }

    if (registeredApp) {
      this.options.host.registerPluginApp(registeredApp, module.component ?? null);
    }

    // loaded -> active
    const activate = sandbox.runGuarded('onActivate', () => module.onActivate?.(context));
    if (!activate.ok) {
      throw new PluginRuntimeError(pluginId, 'onActivate', activate.error);
    }
    const active = this.options.registry.setState(pluginId, 'active');
    this.persist(active);
    this.options.host.publish('PLUGIN_ACTIVATED', { pluginId });
    this.snapshotMetrics(pluginId);
    return active;
  }

  private async loadEntry(
    pluginId: string,
    manifest: PluginManifest,
  ): Promise<PluginEntryModule> {
    this.options.logger?.info('loading plugin entry', { pluginId, entry: manifest.entry });
    let entry: unknown;
    try {
      entry = await this.fetchEntry(pluginId);
    } catch (error) {
      throw new PluginLoadError(pluginId, `entry module could not be imported (${String(error)})`, {
        cause: error,
      });
    }
    const module = normalizeEntryModule(entry);
    if (!module) {
      throw new PluginLoadError(
        pluginId,
        `entry "${manifest.entry}" must export a plugin module object with optional onLoad/onActivate/onDeactivate/onUnload hooks, app metadata and a component`,
      );
    }
    return module;
  }

  private async fetchEntry(pluginId: string): Promise<unknown> {
    const candidate = this.candidates.get(pluginId);
    if (!candidate) {
      throw new PluginLoadError(pluginId, 'no entry loader registered for this plugin');
    }
    return candidate.loadEntry();
  }

  private async runHook(pluginId: string, hook: 'onDeactivate' | 'onUnload'): Promise<void> {
    const live = this.live.get(pluginId);
    if (!live) return;
    const result = live.sandbox.runGuarded(hook, () => {
      const fn = live.module[hook];
      return fn?.call(live.module);
    });
    if (!result.ok) {
      // Hook failures are recorded and reported; teardown continues so
      // unload/disable never strands resources (003 section 30).
      this.options.logger?.warn(`plugin ${hook} hook failed during teardown`, {
        pluginId,
        error: String(result.error),
      });
    }
  }

  private teardown(pluginId: string): void {
    const live = this.live.get(pluginId);
    if (live) {
      this.snapshotMetrics(pluginId);
      live.sandbox.dispose();
      this.live.delete(pluginId);
      if (live.registeredApp) {
        this.options.host.unregisterPluginApp(pluginId, live.registeredApp.entry);
      }
    }
  }

  private fail(pluginId: string, error: unknown): void {
    const record = this.options.registry.get(pluginId);
    if (!record) return;
    this.teardown(pluginId);
    if (record.state !== 'failed' && record.state !== 'unloaded') {
      const failed = this.options.registry.setState(pluginId, 'failed');
      this.persist(failed);
    }
    this.options.host.publish('PLUGIN_FAILED', {
      pluginId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  private persist(record: InstalledPlugin): void {
    this.options.store.saveRecord({
      manifest: record.manifest,
      enabled: record.enabled,
      state: record.state,
      installedAt: record.installedAt,
      updatedAt: record.updatedAt,
    });
  }

  private childLogger(pluginId: string): PluginLogger {
    const parent = this.options.logger;
    return {
      info: (message, meta) => parent?.info(message, { pluginId, ...meta }),
      warn: (message, meta) => parent?.warn(message, { pluginId, ...meta }),
      error: (message, meta) => parent?.error(message, { pluginId, ...meta }),
    };
  }
}

/** Build the RegisteredApp the app host receives (003 section 10). */
function buildRegisteredApp(
  manifest: PluginManifest,
  module: PluginEntryModule,
): RegisteredApp | null {
  const hasComponent = module.component !== undefined && module.component !== null;
  if (!module.app && !hasComponent) return null;
  return {
    id: manifest.id,
    name: module.app?.name ?? manifest.name,
    version: manifest.version,
    icon: module.app?.icon ?? manifest.icon,
    category: manifest.category,
    entry: `plugin://${manifest.id}`,
    permissions: manifest.permissions,
    description: module.app?.description ?? manifest.description,
    openable: module.app?.openable ?? hasComponent,
  };
}

/** Accept default-export or namespace module objects (entry contract). */
function normalizeEntryModule(entry: unknown): PluginEntryModule | null {
  const candidate =
    entry && typeof entry === 'object' && 'default' in entry
      ? (entry as { default: unknown }).default
      : entry;
  if (!candidate || typeof candidate !== 'object') return null;
  const module = candidate as Record<string, unknown>;
  for (const hook of ['onLoad', 'onActivate', 'onDeactivate', 'onUnload']) {
    const value = module[hook];
    if (value !== undefined && typeof value !== 'function') return null;
  }
  if (module.app !== undefined && (typeof module.app !== 'object' || module.app === null)) {
    return null;
  }
  return candidate as PluginEntryModule;
}
