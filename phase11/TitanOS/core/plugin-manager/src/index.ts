/**
 * @titan/core-plugin-manager - the Phase 4 plugin framework
 * (003-Plugin-SDK-Spec): plugin loader, registry, manifest validation,
 * permission system and sandbox runtime. Every app, widget, agent and
 * dashboard extension is a plugin (003 section 1).
 */
export {
  PluginError,
  ManifestValidationError,
  IncompatiblePluginError,
  DuplicatePluginError,
  UnknownPluginError,
  IllegalPluginTransitionError,
  PermissionDeniedError,
  UnknownPermissionError,
  CircularDependencyError,
  MissingDependencyError,
  PluginLoadError,
  PluginRuntimeError,
  ResourceLimitError,
} from './errors';
export {
  PLUGIN_LIFECYCLE_TRANSITIONS,
  canTransitionPlugin,
  nextPluginStates,
  isRuntimeState,
} from './lifecycle';
export {
  parsePluginManifest,
  tryParsePluginManifest,
  parseSemver,
  isPluginCompatible,
  assertPluginCompatible,
  pluginTrustLevel,
} from './manifest';
export { ALL_PERMISSIONS, PermissionSystem } from './permissions';
export type { PermissionChangeListener } from './permissions';
export { PluginRegistry } from './registry';
export type { PluginRecordListener } from './registry';
export type {
  StoredPluginRecord,
  StoredPluginMetric,
  PluginStore,
} from './store';
export { InMemoryPluginStore } from './store';
export { SandboxRuntime } from './sandbox';
export type {
  SandboxMeter,
  SandboxModuleFactory,
  SandboxRuntimeOptions,
  PluginSandbox,
  GuardedResult,
} from './sandbox';
export { PluginLoader } from './loader';
export type {
  PluginLogger,
  PluginLifecycleContext,
  PluginAppDescriptor,
  PluginEntryModule,
  PluginCandidate,
  PluginSource,
  PluginLoaderHost,
  PluginLoaderOptions,
} from './loader';
