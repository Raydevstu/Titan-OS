import type {
  TitanAgentsModule,
  TitanDashboardModule,
  TitanMarketplaceModule,
  TitanEventsModule,
  TitanLoggingModule,
  TitanMemoryModule,
  TitanMonitoringModule,
  TitanNotesModule,
  TitanNotificationsModule,
  TitanPluginsModule,
  TitanProjectsModule,
  TitanShellModule,
  TitanTasksModule,
  TitanWorkspacesModule,
} from './modules';
import { ModuleRegistry } from './module-registry';

/** The complete TitanAPI surface available to plugins and apps. */
export interface TitanAPI {
  readonly events: TitanEventsModule;
  readonly notifications: TitanNotificationsModule;
  readonly workspaces: TitanWorkspacesModule;
  readonly plugins: TitanPluginsModule;
  readonly monitoring: TitanMonitoringModule;
  readonly dashboards: TitanDashboardModule;
  readonly notes: TitanNotesModule;
  readonly memory: TitanMemoryModule;
  readonly projects: TitanProjectsModule;
  readonly tasks: TitanTasksModule;
  readonly agents: TitanAgentsModule;
  readonly marketplace: TitanMarketplaceModule;
  readonly shell: TitanShellModule;
  readonly logging: TitanLoggingModule;
}

/** Process-wide module registry backing the default TitanAPI instance. */
export const titanModuleRegistry = new ModuleRegistry();

/**
 * Build a TitanAPI facade over a registry. Modules resolve lazily on each
 * access so registration order at boot never matters.
 */
export function createTitanAPI(registry: ModuleRegistry = titanModuleRegistry): TitanAPI {
  return {
    get events() {
      return registry.require<TitanEventsModule>('events');
    },
    get notifications() {
      return registry.require<TitanNotificationsModule>('notifications');
    },
    get workspaces() {
      return registry.require<TitanWorkspacesModule>('workspaces');
    },
    get plugins() {
      return registry.require<TitanPluginsModule>('plugins');
    },
    get monitoring() {
      return registry.require<TitanMonitoringModule>('monitoring');
    },
    get dashboards() {
      return registry.require<TitanDashboardModule>('dashboards');
    },
    get notes() {
      return registry.require<TitanNotesModule>('notes');
    },
    get memory() {
      return registry.require<TitanMemoryModule>('memory');
    },
    get projects() {
      return registry.require<TitanProjectsModule>('projects');
    },
    get tasks() {
      return registry.require<TitanTasksModule>('tasks');
    },
    get agents() {
      return registry.require<TitanAgentsModule>('agents');
    },
    get marketplace() {
      return registry.require<TitanMarketplaceModule>('marketplace');
    },
    get shell() {
      return registry.require<TitanShellModule>('shell');
    },
    get logging() {
      return registry.require<TitanLoggingModule>('logging');
    },
  };
}

/** Default TitanAPI instance used by apps and exposed on window.TitanAPI. */
export const TitanAPI: TitanAPI = createTitanAPI();

/** Register a module on the default registry (used by the shell boot). */
export function registerTitanModule<T>(name: string, module: T): void {
  titanModuleRegistry.register(name, module);
}
