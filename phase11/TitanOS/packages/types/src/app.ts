import type { PluginCategory, TitanPermission } from './plugin';

/** App categories understood by the app host and catalog views. */
export type AppCategory = PluginCategory | 'system';

/**
 * Metadata describing an application registered with the AppHost.
 * Mirrors `RegisteredApp` from 002-Core-Shell-Spec section 17.
 */
export interface RegisteredApp {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly icon: string;
  readonly category: AppCategory;
  readonly entry: string;
  readonly permissions: readonly TitanPermission[];
  readonly description: string;
  readonly openable: boolean;
}

/** Lifecycle phases managed by the AppHost (002 section 8). */
export type AppLifecyclePhase =
  | 'registered'
  | 'loaded'
  | 'running'
  | 'suspended'
  | 'unloaded'
  | 'crashed';
