import { TitanAPI } from './titan-api';

/**
 * Expose TitanAPI as window.TitanAPI (002-Core-Shell-Spec section 18).
 * Applications and plugins must access shell capabilities exclusively
 * through this gateway.
 */
export function installTitanAPIGlobal(
  target: typeof globalThis & Record<string, unknown> = globalThis,
): typeof TitanAPI {
  target.TitanAPI = TitanAPI;
  return TitanAPI;
}

/** Read the gateway back from a global scope (defensive, for tests). */
export function readTitanAPIGlobal(
  target: typeof globalThis & Record<string, unknown> = globalThis,
): unknown {
  return target.TitanAPI;
}
