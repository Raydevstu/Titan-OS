import { TitanModuleConflictError, TitanModuleUnavailableError } from './errors';
import { FUTURE_MODULES } from './future-modules';

/**
 * TitanAPI module registry (003-Plugin-SDK-Spec section 17: plugins never
 * access services directly - all access passes through TitanAPI).
 */
export class ModuleRegistry {
  private readonly modules = new Map<string, unknown>();

  register<T>(name: string, module: T): void {
    if (this.modules.has(name)) {
      throw new TitanModuleConflictError(name);
    }
    this.modules.set(name, module);
  }

  /** Resolve a module or throw a descriptive unavailable error. */
  require<T>(name: string): T {
    const module = this.modules.get(name);
    if (module === undefined) {
      const phase = FUTURE_MODULES[name] ?? null;
      throw new TitanModuleUnavailableError(name, phase);
    }
    return module as T;
  }

  has(name: string): boolean {
    return this.modules.has(name);
  }

  names(): readonly string[] {
    return [...this.modules.keys()];
  }

  clear(): void {
    this.modules.clear();
  }
}
