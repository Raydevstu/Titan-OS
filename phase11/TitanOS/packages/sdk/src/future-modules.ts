/**
 * TitanAPI modules that are NOT implemented in the current phase.
 * The map powers TitanModuleUnavailableError messages so callers always
 * learn when a module is planned (016-MVP-Implementation-Roadmap).
 */
export const FUTURE_MODULES: Readonly<Record<string, number>> = {
  ai: 10,
  search: 2,
  workspaces: 2,
  benchmarks: 12,
};
