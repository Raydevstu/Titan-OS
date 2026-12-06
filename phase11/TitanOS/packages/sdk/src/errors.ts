/**
 * SDK errors. The API gateway never silently fails: calling a module that
 * has not been registered for the current phase throws a descriptive error
 * instead of returning fake data (017: no mock implementations allowed).
 */

export class TitanModuleUnavailableError extends Error {
  readonly moduleName: string;
  readonly scheduledPhase: number | null;

  constructor(moduleName: string, scheduledPhase: number | null) {
    super(
      scheduledPhase === null
        ? `TitanAPI module "${moduleName}" is not available in this runtime`
        : `TitanAPI module "${moduleName}" is not implemented yet - scheduled for Phase ${scheduledPhase} of the MVP roadmap`,
    );
    this.name = 'TitanModuleUnavailableError';
    this.moduleName = moduleName;
    this.scheduledPhase = scheduledPhase;
  }
}

export class TitanModuleConflictError extends Error {
  constructor(moduleName: string) {
    super(`TitanAPI module "${moduleName}" is already registered`);
    this.name = 'TitanModuleConflictError';
  }
}
