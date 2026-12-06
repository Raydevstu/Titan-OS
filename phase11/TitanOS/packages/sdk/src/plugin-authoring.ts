/**
 * Plugin authoring SDK (003-Plugin-SDK-Spec sections 10-14).
 *
 * A plugin entry module describes its app metadata, view component and
 * lifecycle hooks through `definePlugin`; the Phase 4 plugin loader
 * validates the shape structurally, so this module only carries types
 * plus a zero-cost identity helper. It must stay free of runtime
 * imports so plugin bundles only pay for their own code.
 */
import type { TitanAPI } from './titan-api';

/** Logger surface handed to plugin lifecycle hooks. */
export interface PluginLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/** Context passed to onLoad / onActivate hooks. */
export interface PluginContext {
  readonly pluginId: string;
  /** The sandboxed TitanAPI facade (permission-gated, 003 section 17). */
  readonly api: TitanAPI;
  readonly logger: PluginLogger;
}

/** App descriptor a plugin may override on top of its manifest. */
export interface PluginAppDescriptor {
  readonly name?: string;
  readonly description?: string;
  readonly icon?: string;
  readonly openable?: boolean;
}

/**
 * The plugin entry contract. `component` is generic so the shell can
 * require a React component while the SDK stays React-free.
 */
export interface TitanPluginModule<TView = unknown> {
  readonly app?: PluginAppDescriptor;
  readonly component?: TView;
  onLoad?(context: PluginContext): void | Promise<void>;
  onActivate?(context: PluginContext): void | Promise<void>;
  onDeactivate?(): void | Promise<void>;
  onUnload?(): void | Promise<void>;
}

/**
 * Author-facing identity helper: validates nothing at runtime (the
 * loader owns validation, 003 section 22) but gives every plugin a
 * single import point and a typed authoring surface.
 */
export function definePlugin<TView = unknown>(module: TitanPluginModule<TView>): TitanPluginModule<TView> {
  return module;
}
