import {
  DEFAULT_PLUGIN_RESOURCE_LIMITS,
  EMPTY_PLUGIN_METRICS,
  type EpochMs,
  type PluginManifest,
  type PluginResourceLimits,
  type PluginRuntimeMetrics,
  type TitanPermission,
  type Unsubscribe,
} from '@titan/types';
import { PluginError, ResourceLimitError } from './errors';
import type { StoredPluginMetric } from './store';

/**
 * SandboxRuntime - the plugin sandbox (003 sections 15, 17, 21, 25).
 *
 * The runtime hands every plugin a gated API facade instead of the raw
 * platform: module access is permission-checked, lifecycle hooks run
 * through `runGuarded` so a crashing plugin never takes the shell down,
 * event-bus usage is metered (subscription cap + publish count) and a
 * metrics snapshot is always available for the plugin_metrics table.
 *
 * The web runtime enforces policy at this API boundary; the desktop
 * runtime adds process-level isolation through the Rust plugin-runtime
 * crate (src-tauri).
 */

/**
 * Metering surface handed to module factories so wrappers can meter
 * event-bus usage per plugin (subscriptions, publishes, 003 section 25).
 */
export interface SandboxMeter {
  /** Enforce the subscription cap before subscribing. */
  trackSubscription(): void;
  /** Register an owned unsubscribe for disposal; call after subscribing. */
  holdSubscription(unsubscribe: Unsubscribe): void;
  /** Decrement the subscription count when a subscribe threw. */
  releaseSubscription(): void;
  /** Count one published event. */
  recordPublish(): void;
}

/** Factory creating one TitanAPI module object (the shell binds these). */
export type SandboxModuleFactory = (meter: SandboxMeter, pluginId: string) => unknown;

export interface SandboxRuntimeOptions {
  /** Module name -> factory (e.g. events, notifications, workspaces). */
  readonly factories: Readonly<Record<string, SandboxModuleFactory>>;
  /** Module name -> required permission; absent modules are open (003 section 17-18). */
  readonly modulePermissions?: Readonly<Record<string, TitanPermission>>;
  /** Global resource limits (003 section 25), defaults from the spec. */
  readonly limits?: Partial<PluginResourceLimits>;
  /** Permission gate; throws PermissionDeniedError (usually PermissionSystem.assert). */
  readonly checkPermission: (pluginId: string, permission: TitanPermission) => void;
  /** Denial observer for the PLUGIN_PERMISSION_DENIED event. */
  readonly onPermissionDenied?: (pluginId: string, permission: TitanPermission, module: string) => void;
}

/** Result of a guarded hook execution (003 section 30 crash isolation). */
export type GuardedResult<T> = { ok: true; result: T } | { ok: false; error: unknown };

export interface PluginSandbox {
  readonly pluginId: string;
  /** Gated TitanAPI facade handed to the plugin entry module. */
  readonly api: Record<string, unknown>;
  /** Run one plugin hook with error isolation and metrics. */
  runGuarded<T>(hook: string, action: () => T): GuardedResult<T>;
  /** Live metrics snapshot. */
  metrics(): PluginRuntimeMetrics;
  /** Persistable metrics sample. */
  snapshot(capturedAt?: EpochMs): StoredPluginMetric;
  /** Release every owned subscription; the facade refuses further access. */
  dispose(): void;
  /** True after dispose. */
  readonly disposed: boolean;
}

/** Internal mutable view of the metrics counters. */
type MutableMetrics = { -readonly [K in keyof PluginRuntimeMetrics]: PluginRuntimeMetrics[K] };

export class SandboxRuntime {
  private readonly limits: PluginResourceLimits;

  constructor(private readonly options: SandboxRuntimeOptions) {
    this.limits = { ...DEFAULT_PLUGIN_RESOURCE_LIMITS, ...options.limits };
  }

  /** Resource limits in force (health / UI surfaces). */
  get resourceLimits(): PluginResourceLimits {
    return this.limits;
  }

  /** Create the per-plugin sandbox for one manifest. */
  createSandbox(manifest: PluginManifest, loadedAt: EpochMs = Date.now()): PluginSandbox {
    const pluginId = manifest.id;
    const { factories, modulePermissions = {}, checkPermission, onPermissionDenied } = this.options;
    const limits = this.limits;
    const modules = new Map<string, unknown>();
    const subscriptions: Unsubscribe[] = [];
    const state = { ...EMPTY_PLUGIN_METRICS, loadedAt } as MutableMetrics;
    let disposed = false;

    const assertLive = (): void => {
      if (disposed) {
        throw new PluginError(`Plugin "${pluginId}" sandbox is disposed; the plugin is not loaded`, pluginId);
      }
    };

    const meter: SandboxMeter = {
      trackSubscription(): void {
        assertLive();
        if (state.subscriptions + 1 > limits.maxConnections) {
          throw new ResourceLimitError(
            pluginId,
            'maxConnections',
            state.subscriptions + 1,
            limits.maxConnections,
          );
        }
        state.subscriptions += 1;
      },
      holdSubscription(unsubscribe: Unsubscribe): void {
        subscriptions.push(unsubscribe);
      },
      releaseSubscription(): void {
        state.subscriptions = Math.max(0, state.subscriptions - 1);
      },
      recordPublish(): void {
        assertLive();
        state.published += 1;
      },
    };

    const resolveModule = (name: string): unknown => {
      const factory = factories[name];
      if (!factory) {
        throw new PluginError(
          `TitanAPI.${name} is not available in this build`,
          pluginId,
        );
      }
      const required = modulePermissions[name];
      if (required) {
        try {
          checkPermission(pluginId, required);
        } catch (error) {
          onPermissionDenied?.(pluginId, required, name);
          throw error;
        }
      }
      let module = modules.get(name);
      if (!module) {
        module = factory(meter, pluginId);
        modules.set(name, module);
      }
      state.invocations += 1;
      return module;
    };

    const api: Record<string, unknown> = new Proxy(
      {},
      {
        get: (_target, name: string | symbol): unknown => {
          assertLive();
          if (typeof name !== 'string') return undefined;
          return resolveModule(name);
        },
        has: (_target, name: string | symbol): boolean =>
          typeof name === 'string' && name in factories,
        ownKeys: (): string[] => Object.keys(factories),
      },
    );

    return {
      pluginId,
      api,
      runGuarded<T>(hook: string, action: () => T): GuardedResult<T> {
        assertLive();
        const startedAt = Date.now();
        state.invocations += 1;
        try {
          const result = action();
          state.lastResponseMs = Date.now() - startedAt;
          return { ok: true, result };
        } catch (error) {
          state.errors += 1;
          state.lastError = `${hook}: ${error instanceof Error ? error.message : String(error)}`;
          state.lastErrorAt = Date.now();
          state.lastResponseMs = Date.now() - startedAt;
          return { ok: false, error };
        }
      },
      metrics(): PluginRuntimeMetrics {
        return { ...state };
      },
      snapshot(capturedAt: EpochMs = Date.now()): StoredPluginMetric {
        return {
          pluginId,
          capturedAt,
          invocations: state.invocations,
          errors: state.errors,
          subscriptions: state.subscriptions,
          published: state.published,
          lastResponseMs: state.lastResponseMs,
        };
      },
      dispose(): void {
        if (disposed) return;
        disposed = true;
        for (const unsubscribe of subscriptions.splice(0)) {
          try {
            unsubscribe();
          } catch {
            // Disposal is best effort; the plugin is going away.
          }
        }
        modules.clear();
      },
      get disposed(): boolean {
        return disposed;
      },
    };
  }
}
