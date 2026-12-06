/**
 * plugin-service - the shell's plugin manager bootstrap (Phase 4,
 * 003-Plugin-SDK-Spec).
 *
 * App -> Service -> core/plugin-manager -> repositories (006 layering):
 * this service is the only shell module that touches the core plugin
 * framework directly. It wires the PluginRegistry, PermissionSystem,
 * SandboxRuntime and PluginLoader, discovers bundled plugins (the
 * plugins/ directory ships with the app), reconciles boot state with
 * the persisted plugin store (SQLite when the database is available,
 * in-memory otherwise) and registers plugin applications into the same
 * AppRegistry the system apps use - no privileged access (003 section
 * 34).
 */
import type { ComponentType } from 'react';
import type {
  InstalledPlugin,
  RegisteredApp,
  TitanPermission,
} from '@titan/types';
import {
  InMemoryPluginStore,
  PermissionSystem,
  PluginLoader,
  PluginRegistry,
  SandboxRuntime,
  pluginTrustLevel,
  type PluginCandidate,
  type PluginStore,
  type PluginSource,
  type SandboxMeter,
  tryParsePluginManifest,
} from '@titan/core-plugin-manager';
import type {
  InstalledPluginSummary,
  PluginOperationResult,
  PluginSourceSummary,
} from '@titan/sdk';
import { getEventBus } from '@titan/core-event-bus';
import type { EventBus } from '@titan/events';
import { getLogger } from '@titan/logging';
import { findTabHost, listTabs, useShellStore, useWindowStore } from '@titan/state';
import type { EventHandler } from '@titan/types';
import { appRegistry } from '../host/app-registry';
import { registerViewComponent, unregisterViewComponent } from '../host/view-registry';
import { notificationService } from './notification-service';
import { getShellDatabase } from './database-service';
import {
  createAgentsModule,
  createAppsModule,
  createDashboardModule,
  createMemoryModule,
  createMonitoringModule,
  createNotesModule,
  createNotificationsModule,
  createProjectsModule,
  createShellModule,
  createTasksModule,
  createWorkspacesModule,
} from './sdk-modules';

const log = getLogger('plugin-service');

/**
 * Bundled plugin discovery (003 section 5): every directory under
 * plugins/ ships a manifest.json plus a src entry module; Vite bundles
 * both so the same discovery runs in dev, production and tests.
 */
const manifestFiles = import.meta.glob('../../../../plugins/*/manifest.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const entryFiles = import.meta.glob('../../../../plugins/*/src/main.tsx') as Record<
  string,
  () => Promise<unknown>
>;

/** TitanAPI modules and the permission they are gated on (003 sections 16-18 / 012 section 38 / 016 Phase 10). */
const MODULE_PERMISSIONS: Readonly<Record<string, TitanPermission>> = {
  notes: 'notes.read',
  memory: 'memory.read',
  monitoring: 'monitoring.read',
  projects: 'projects.read',
  tasks: 'tasks.read',
  agents: 'agents.read',
  dashboards: 'dashboard.create',
  filesystem: 'filesystem.read',
  network: 'network.http',
};

/** Events facade metered per plugin: capped subscriptions, counted publishes (003 section 25). */
function createMeteredEvents(bus: EventBus, meter: SandboxMeter, pluginId: string) {
  return {
    publish: (type: string, payload: unknown, options?: { source?: string }) => {
      meter.recordPublish();
      return bus.publish(type, payload, {
        source: options?.source ?? `plugin:${pluginId}`,
      });
    },
    subscribe: (type: string, handler: EventHandler) => {
      meter.trackSubscription();
      try {
        const unsubscribe = bus.subscribe(type, handler);
        meter.holdSubscription(unsubscribe);
        return unsubscribe;
      } catch (error) {
        meter.releaseSubscription();
        throw error;
      }
    },
    unsubscribe: (type: string, handler: EventHandler) =>
      bus.unsubscribe(type, handler),
    replay: (count: number) => bus.replay(count),
    subscribeAll: (handler: EventHandler) => {
      meter.trackSubscription();
      try {
        const unsubscribe = bus.subscribe('*', handler);
        meter.holdSubscription(unsubscribe);
        return unsubscribe;
      } catch (error) {
        meter.releaseSubscription();
        throw error;
      }
    },
  };
}

/** The bundled plugin source: manifests parsed as untrusted raw JSON (003 section 22). */
function createBundledSource(): PluginSource {
  return {
    id: 'bundled',
    label: 'Bundled with TitanOS',
    discover(): readonly PluginCandidate[] {
      const candidates: PluginCandidate[] = [];
      for (const [manifestPath, raw] of Object.entries(manifestFiles)) {
        const dir = manifestPath.slice(0, manifestPath.lastIndexOf('/'));
        const entryLoader = entryFiles[`${dir}/src/main.tsx`];
        if (!entryLoader) continue;
        const parsed = tryParsePluginManifest(JSON.parse(raw));
        if (!parsed.ok) {
          log.warn('skipping bundled plugin with invalid manifest', {
            path: manifestPath,
            issues: parsed.error.issues.join('; '),
          });
          continue;
        }
        candidates.push({
          sourceId: 'bundled',
          manifest: JSON.parse(raw) as unknown,
          loadEntry: () => entryLoader(),
        });
      }
      return candidates;
    },
  };
}

export class PluginService {
  readonly registry = new PluginRegistry();
  readonly permissions = new PermissionSystem();
  private readonly source: PluginSource;
  private readonly loader: PluginLoader;
  private readonly store: PluginStore;
  private readonly sandboxRuntime: SandboxRuntime;

  constructor(options: { store: PluginStore; titanVersion: string }) {
    this.source = createBundledSource();
    this.store = options.store;
    this.sandboxRuntime = new SandboxRuntime({
      factories: {
        // Metered events: capped subscriptions, counted publishes (003 section 25).
        events: (meter, pluginId) => createMeteredEvents(getEventBus(), meter, pluginId),
        // The same module objects TitanAPI exposes (003 section 17);
        // monitoring is permission-gated for plugins (009 section 38),
        // dashboards are gated on dashboard.create (011 section 31),
        // notes are gated on notes.read, memory on memory.read, and
        // projects / tasks on projects.read / tasks.read,
        // agents on agents.read (003 sections 16-18, 012 section 38,
        // 016 Phase 10).
        notifications: () => createNotificationsModule(),
        workspaces: () => createWorkspacesModule(),
        monitoring: () => createMonitoringModule(),
        dashboards: () => createDashboardModule(),
        notes: () => createNotesModule(),
        memory: () => createMemoryModule(),
        projects: () => createProjectsModule(),
        tasks: () => createTasksModule(),
        agents: () => createAgentsModule(),
        shell: () => createShellModule(),
        plugins: () => createAppsModule(),
      },
      modulePermissions: MODULE_PERMISSIONS,
      checkPermission: (pluginId, permission) => this.permissions.assert(pluginId, permission),
      onPermissionDenied: (pluginId, permission, module) => {
        log.warn('permission denied', { pluginId, permission, module });
        getEventBus().publish(
          'PLUGIN_PERMISSION_DENIED',
          { pluginId, permission, module },
          { source: 'plugin-manager' },
        );
      },
    });
    this.loader = new PluginLoader({
      registry: this.registry,
      permissions: this.permissions,
      store: this.store,
      sandboxRuntime: this.sandboxRuntime,
      titanVersion: options.titanVersion,
      logger: {
        info: (message, meta) => log.info(message, meta),
        warn: (message, meta) => log.warn(message, meta),
        error: (message, meta) => log.error(message, meta),
      },
      host: {
        registerPluginApp: (app, component) => this.registerApp(app, component),
        unregisterPluginApp: (appId, entry) => this.unregisterApp(appId, entry),
        publish: (type, payload) => {
          getEventBus().publish(type, payload, { source: 'plugin-manager' });
        },
      },
    });
  }

  /** Discover + reconcile with persisted state + load enabled plugins (boot stage). */
  async bootstrap(): Promise<void> {
    const candidates = this.source.discover();
    const persisted = this.store.listRecords();

    for (const candidate of candidates) {
      const parsed = tryParsePluginManifest(candidate.manifest);
      if (!parsed.ok) continue;
      const pluginId = parsed.manifest.id;
      const record = persisted.find((entry) => entry.manifest.id === pluginId);
      this.loader.bindCandidate(candidate);
      if (record && !record.enabled) {
        // Persisted decision: stay disabled across restarts (003 section 9).
        this.registry.register({
          id: pluginId,
          manifest: record.manifest,
          state: 'disabled',
          enabled: false,
          installedAt: record.installedAt,
          updatedAt: record.updatedAt,
        });
        this.permissions.setGrants(pluginId, record.manifest.permissions);
        continue;
      }
      if (record) {
        // Previously enabled: adopt the persisted record, then load it
        // again (installed -> loaded -> active).
        this.registry.register({
          id: pluginId,
          manifest: record.manifest,
          state: 'installed',
          enabled: true,
          installedAt: record.installedAt,
          updatedAt: record.updatedAt,
        });
        this.permissions.setGrants(pluginId, record.manifest.permissions);
        try {
          await this.loader.load(pluginId);
        } catch (error) {
          this.reportPluginFailure(pluginId, error);
        }
        continue;
      }
      // First boot for this plugin: install + load + persist.
      try {
        const installed = this.loader.install(candidate);
        await this.loader.load(installed.id);
      } catch (error) {
        this.reportPluginFailure(pluginId, error);
      }
    }
    log.info('plugin framework bootstrapped', {
      installed: this.registry.list().length,
      active: this.registry.listByState('active').length,
    });
  }

  /** Install a not-yet-installed bundled plugin (plugin manager UI). */
  async install(pluginId: string): Promise<PluginOperationResult> {
    return this.operate('install', pluginId, async () => {
      const candidate = this.requireCandidate(pluginId);
      if (this.registry.has(pluginId)) {
        // Re-install of an unloaded/failed record; teardown first.
        await this.loader.uninstall(pluginId).catch(() => undefined);
      }
      await this.loader.install(candidate);
      await this.loader.load(pluginId);
    });
  }

  /**
   * Install a plugin from ANY source - the marketplace entry point
   * (016 Phase 11 / 014 section 12): the marketplace service builds a
   * validated, security-scanned, permission-approved candidate and the
   * same install/load pipeline runs: registry record, permission
   * grants, sandbox, app registration and persistence. Boot re-adopt
   * calls pass through here as well (idempotent per boot).
   */
  async installCandidate(candidate: PluginCandidate): Promise<PluginOperationResult> {
    return this.operate('install', candidate.sourceId ?? 'marketplace', async () => {
      const parsed = tryParsePluginManifest(candidate.manifest);
      if (!parsed.ok) {
        throw new Error(`marketplace candidate manifest is invalid: ${parsed.error.issues.join('; ')}`);
      }
      if (this.registry.has(parsed.manifest.id)) {
        await this.loader.uninstall(parsed.manifest.id).catch(() => undefined);
      }
      this.loader.bindCandidate(candidate);
      await this.loader.install(candidate);
      await this.loader.load(parsed.manifest.id);
    });
  }

  async load(pluginId: string): Promise<PluginOperationResult> {
    return this.operate('load', pluginId, () => this.loader.load(pluginId));
  }

  async unload(pluginId: string): Promise<PluginOperationResult> {
    return this.operate('unload', pluginId, () => this.loader.unload(pluginId));
  }

  async enable(pluginId: string): Promise<PluginOperationResult> {
    return this.operate('enable', pluginId, () => this.loader.enable(pluginId));
  }

  async disable(pluginId: string): Promise<PluginOperationResult> {
    return this.operate('disable', pluginId, () => this.loader.disable(pluginId));
  }

  async uninstall(pluginId: string): Promise<PluginOperationResult> {
    return this.operate('uninstall', pluginId, () => this.loader.uninstall(pluginId));
  }

  /** Summaries for the plugin manager UI / TitanAPI.plugins. */
  list(): readonly InstalledPluginSummary[] {
    return this.registry.list().map((record) => this.summarize(record));
  }

  get(pluginId: string): InstalledPluginSummary | undefined {
    const record = this.registry.get(pluginId);
    return record ? this.summarize(record) : undefined;
  }

  /** Discovered sources and the plugin ids they offer (install surface). */
  sources(): readonly PluginSourceSummary[] {
    const pluginIds: string[] = [];
    for (const candidate of this.source.discover()) {
      const parsed = tryParsePluginManifest(candidate.manifest);
      if (parsed.ok) pluginIds.push(parsed.manifest.id);
    }
    return [{ id: this.source.id, label: this.source.label, pluginIds }];
  }

  /** Latest persisted metrics samples (plugin manager diagnostics). */
  metricsHistory(pluginId: string, limit = 10) {
    return this.store.listMetrics(pluginId, limit);
  }

  /** Live sandbox metrics for a loaded plugin. */
  liveMetrics(pluginId: string) {
    return this.loader.metrics(pluginId);
  }

  private summarize(record: InstalledPlugin): InstalledPluginSummary {
    return {
      id: record.id,
      name: record.manifest.name,
      version: record.manifest.version,
      category: record.manifest.category,
      state: record.state,
      enabled: record.enabled,
      trust: pluginTrustLevel(record.manifest),
      permissions: record.manifest.permissions,
      description: record.manifest.description,
      metrics: this.loader.metrics(record.id),
    };
  }

  private requireCandidate(pluginId: string): PluginCandidate {
    for (const candidate of this.source.discover()) {
      const parsed = tryParsePluginManifest(candidate.manifest);
      if (parsed.ok && parsed.manifest.id === pluginId) return candidate;
    }
    throw new Error(`No plugin "${pluginId}" is available from the bundled source`);
  }

  private async operate(
    operation: string,
    pluginId: string,
    action: () => Promise<unknown>,
  ): Promise<PluginOperationResult> {
    try {
      await action();
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn('plugin operation failed', { operation, pluginId, error: message });
      notificationService.create({
        title: `Plugin ${operation} failed`,
        description: message,
        type: 'warning',
        source: 'plugin-manager',
      });
      return { ok: false, error: message };
    }
  }

  private reportPluginFailure(pluginId: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    log.error('plugin failed during boot', { pluginId, error: message });
    notificationService.create({
      title: `Plugin "${pluginId}" failed to load`,
      description: message,
      type: 'warning',
      source: 'plugin-manager',
    });
  }

  private registerApp(app: RegisteredApp, component: unknown): void {
    appRegistry.register(app);
    if (typeof component === 'function') {
      registerViewComponent(app.entry, component as ComponentType);
    }
  }

  private unregisterApp(appId: string, entry: string): void {
    unregisterViewComponent(entry);
    closeAppWindows(appId);
    appRegistry.unregister(appId);
  }
}

/** Close every open window/tab hosting a plugin app (unregister cleanup). */
function closeAppWindows(appId: string): void {
  const windowStore = useWindowStore.getState();
  for (const floating of windowStore.floatingWindows.filter((window) => window.appId === appId)) {
    windowStore.closeWindow(floating.id);
  }
  const root = useWindowStore.getState().root;
  for (const tab of listTabs(root).filter((tab) => tab.appId === appId)) {
    const host = findTabHost(root, tab.id);
    if (host) {
      useWindowStore.getState().closeTab(host.pane.id, tab.id);
    }
  }
}

let pluginService: PluginService | null = null;
let pluginServicePromise: Promise<PluginService> | null = null;

/**
 * Initialize the plugin framework (008 section 3: Initialize Plugin
 * Registry). Idempotent; uses the SQLite plugin store when the
 * database is available and falls back to memory otherwise.
 */
export async function initPluginService(): Promise<PluginService> {
  if (pluginService) return pluginService;
  if (pluginServicePromise) return pluginServicePromise;
  pluginServicePromise = (async () => {
    const database = await getShellDatabase();
    const store: PluginStore = database ? database.pluginStore : new InMemoryPluginStore();
    if (!database) {
      log.warn('plugin state will not persist (no database)');
    }
    const service = new PluginService({
      store,
      titanVersion: useShellStore.getState().version,
    });
    await service.bootstrap();
    pluginService = service;
    return service;
  })();
  return pluginServicePromise;
}

/** The running plugin service (null before initPluginService resolves). */
export function getPluginService(): PluginService | null {
  return pluginService;
}

/** Test seam: full teardown so the next boot starts from scratch. */
export async function resetPluginServiceForTests(): Promise<void> {
  const service = pluginService;
  pluginService = null;
  pluginServicePromise = null;
  if (!service) return;
  for (const record of service.registry.list()) {
    await service.uninstall(record.id).catch(() => undefined);
  }
}
