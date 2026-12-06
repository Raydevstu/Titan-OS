/**
 * Plugin framework error taxonomy (003-Plugin-SDK-Spec).
 * Every error carries the plugin id so failures surface with full
 * context on notifications, PLUGIN_FAILED events and the plugin manager.
 */

/** Base class for every plugin framework failure. */
export class PluginError extends Error {
  readonly pluginId: string | null;

  constructor(message: string, pluginId: string | null = null, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PluginError';
    this.pluginId = pluginId;
  }
}

/** The manifest failed schema validation (003 section 7 + section 22). */
export class ManifestValidationError extends PluginError {
  readonly issues: readonly string[];

  constructor(pluginId: string | null, issues: readonly string[]) {
    super(
      `Manifest validation failed${pluginId ? ` for "${pluginId}"` : ''}: ${issues.join('; ')}`,
      pluginId,
    );
    this.name = 'ManifestValidationError';
    this.issues = issues;
  }
}

/** The plugin requires a newer TitanOS than the running one (003 section 23). */
export class IncompatiblePluginError extends PluginError {
  constructor(pluginId: string, requiredVersion: string, runningVersion: string) {
    super(
      `Plugin "${pluginId}" requires TitanOS ${requiredVersion}, but this shell runs ${runningVersion}`,
      pluginId,
    );
    this.name = 'IncompatiblePluginError';
  }
}

/** A plugin with the same id is already registered. */
export class DuplicatePluginError extends PluginError {
  constructor(pluginId: string) {
    super(`Plugin "${pluginId}" is already installed`, pluginId);
    this.name = 'DuplicatePluginError';
  }
}

/** No plugin with the given id is installed. */
export class UnknownPluginError extends PluginError {
  constructor(pluginId: string) {
    super(`Unknown plugin: ${pluginId}`, pluginId);
    this.name = 'UnknownPluginError';
  }
}

/** The requested state change is not a legal lifecycle transition (003 section 9). */
export class IllegalPluginTransitionError extends PluginError {
  readonly from: string;
  readonly to: string;

  constructor(pluginId: string, from: string, to: string) {
    super(`Illegal plugin transition ${from} -> ${to} for "${pluginId}"`, pluginId);
    this.name = 'IllegalPluginTransitionError';
    this.from = from;
    this.to = to;
  }
}

/** The plugin attempted to use a permission it never declared or was not granted (003 section 16). */
export class PermissionDeniedError extends PluginError {
  readonly permission: string;

  constructor(pluginId: string, permission: string) {
    super(
      `Permission denied: plugin "${pluginId}" has not been granted "${permission}"`,
      pluginId,
    );
    this.name = 'PermissionDeniedError';
    this.permission = permission;
  }
}

/** A permission identifier outside the supported catalog (003 section 16). */
export class UnknownPermissionError extends PluginError {
  constructor(permission: string) {
    super(`Unknown permission: ${permission}`, null);
    this.name = 'UnknownPermissionError';
  }
}

/** The dependency graph contains a cycle (003 section 24). */
export class CircularDependencyError extends PluginError {
  constructor(cycle: readonly string[]) {
    super(`Circular plugin dependency: ${cycle.join(' -> ')}`, null);
    this.name = 'CircularDependencyError';
  }
}

/** A declared dependency is not installed (003 section 24). */
export class MissingDependencyError extends PluginError {
  constructor(pluginId: string, dependencyId: string) {
    super(
      `Plugin "${pluginId}" depends on "${dependencyId}", which is not installed`,
      pluginId,
    );
    this.name = 'MissingDependencyError';
  }
}

/** The entry module could not be loaded or does not satisfy the module contract. */
export class PluginLoadError extends PluginError {
  constructor(pluginId: string, reason: string, options?: { cause?: unknown }) {
    super(`Plugin "${pluginId}" failed to load: ${reason}`, pluginId, options);
    this.name = 'PluginLoadError';
  }
}

/** A plugin hook threw; the sandbox isolated the failure (003 section 30). */
export class PluginRuntimeError extends PluginError {
  constructor(pluginId: string, hook: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Plugin "${pluginId}" hook "${hook}" failed: ${reason}`, pluginId, { cause });
    this.name = 'PluginRuntimeError';
  }
}

/** The plugin exceeded a sandbox resource limit (003 section 25). */
export class ResourceLimitError extends PluginError {
  readonly limit: string;
  readonly actual: number;
  readonly maximum: number;

  constructor(pluginId: string, limit: string, actual: number, maximum: number) {
    super(
      `Plugin "${pluginId}" exceeded ${limit}: ${actual} > ${maximum}`,
      pluginId,
    );
    this.name = 'ResourceLimitError';
    this.limit = limit;
    this.actual = actual;
    this.maximum = maximum;
  }
}
