import type { EpochMs } from './common';

/** Plugin categories (003-Plugin-SDK-Spec section 3). */
export type PluginCategory =
  | 'application'
  | 'widget'
  | 'ai'
  | 'theme'
  | 'connector'
  | 'agent';

/** Lifecycle state of a plugin / registered app (003 section 9). */
export type PluginState =
  | 'installed'
  | 'loaded'
  | 'active'
  | 'disabled'
  | 'failed'
  | 'unloaded';

/** Permission identifiers enforced by the permission system (003 section 16 / 012 section 38). */
export type TitanPermission =
  | 'filesystem.read'
  | 'filesystem.write'
  | 'memory.read'
  | 'memory.write'
  | 'projects.read'
  | 'projects.write'
  | 'notes.read'
  | 'notes.write'
  | 'tasks.read'
  | 'tasks.write'
  | 'sprints.manage'
  | 'roadmaps.manage'
  | 'monitoring.read'
  | 'monitoring.write'
  | 'agents.read'
  | 'agents.delegate'
  | 'network.http'
  | 'network.websocket'
  | 'dashboard.create';

/** Manifest contract every plugin must satisfy (003 section 7). */
export interface PluginManifest {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly author: string;
  readonly description: string;
  readonly category: PluginCategory;
  readonly entry: string;
  readonly icon: string;
  readonly permissions: readonly TitanPermission[];
  readonly dependencies: readonly string[];
  readonly minTitanVersion: string;
}

/** Installed plugin record as tracked by the plugin registry. */
export interface InstalledPlugin {
  readonly id: string;
  readonly manifest: PluginManifest;
  readonly state: PluginState;
  readonly enabled: boolean;
  readonly installedAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** Resource limits per plugin (003 section 25). */
export interface PluginResourceLimits {
  readonly maxMemoryMb: number;
  readonly maxCpuPercent: number;
  readonly maxStorageMb: number;
  readonly maxConnections: number;
}

export const DEFAULT_PLUGIN_RESOURCE_LIMITS: PluginResourceLimits = {
  maxMemoryMb: 256,
  maxCpuPercent: 25,
  maxStorageMb: 500,
  maxConnections: 8,
};

/** Runtime metrics the sandbox collects per loaded plugin (003 section 15). */
export interface PluginRuntimeMetrics {
  /** Guarded lifecycle hook + module resolution calls through the sandbox. */
  readonly invocations: number;
  readonly errors: number;
  readonly lastError: string | null;
  readonly lastErrorAt: EpochMs | null;
  /** Live event-bus subscriptions owned by the plugin. */
  readonly subscriptions: number;
  readonly published: number;
  readonly lastResponseMs: number | null;
  readonly loadedAt: EpochMs;
}

/** Neutral metrics snapshot before a plugin ever loads. */
export const EMPTY_PLUGIN_METRICS: PluginRuntimeMetrics = {
  invocations: 0,
  errors: 0,
  lastError: null,
  lastErrorAt: null,
  subscriptions: 0,
  published: 0,
  lastResponseMs: null,
  loadedAt: 0,
};

/** Trust classification of a plugin (015 section 20; verification with Phase 11 marketplace). */
export type PluginTrustLevel = 'official' | 'verified' | 'community' | 'unverified';
