/**
 * @titan/sdk - the TitanAPI gateway and plugin/application SDK foundation.
 *
 * Phase 2 registers: events, notifications, workspaces, plugins, shell,
 * logging. Domain modules (notes, memory, monitoring, ...) arrive with
 * their phases and register through registerTitanModule().
 */
export {
  TitanModuleConflictError,
  TitanModuleUnavailableError,
} from './errors';
export { FUTURE_MODULES } from './future-modules';
export { ModuleRegistry } from './module-registry';
export {
  createEventsModule,
  createLoggingModule,
} from './modules';
export type {
  TitanAgentsModule,
  TitanEventsModule,
  TitanLoggingModule,
  TitanMarketplaceModule,
  TitanMemoryModule,
  TitanMonitoringModule,
  TitanNotesModule,
  TitanNotificationsModule,
  TitanPluginsModule,
  TitanProjectsModule,
  TitanShellModule,
  TitanTasksModule,
  TitanWorkspacesModule,
  InstalledPluginSummary,
  PluginOperationResult,
  PluginSourceSummary,
} from './modules';
export {
  createTitanAPI,
  registerTitanModule,
  TitanAPI,
  titanModuleRegistry,
} from './titan-api';
export { installTitanAPIGlobal, readTitanAPIGlobal } from './global';
export { definePlugin } from './plugin-authoring';
export type {
  PluginContext,
  PluginLogger as PluginAuthoringLogger,
  PluginAppDescriptor,
  TitanPluginModule,
} from './plugin-authoring';
