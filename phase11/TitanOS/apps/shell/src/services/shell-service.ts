import type { RuntimeMode } from '@titan/types';
import { useShellStore } from '@titan/state';

/**
 * shell-service - shell runtime introspection (008 section 24).
 * Backs the status bar, welcome view and TitanAPI.shell module.
 */
export const shellService = {
  getVersion(): string {
    return useShellStore.getState().version;
  },

  getMode(): RuntimeMode {
    return useShellStore.getState().mode;
  },

  getStatus(): string {
    return useShellStore.getState().status;
  },

  getStartupTime(): number {
    return useShellStore.getState().startupTime;
  },

  /** Uptime in milliseconds since the shell reached ready. */
  uptimeMs(): number {
    const startupTime = useShellStore.getState().startupTime;
    return startupTime === 0 ? 0 : Date.now() - startupTime;
  },

  /** Detect the Tauri desktop host (window.__TAURI_INTERNALS__). */
  detectMode(): RuntimeMode {
    const scope = globalThis as typeof globalThis & { __TAURI_INTERNALS__?: unknown };
    return scope.__TAURI_INTERNALS__ ? 'desktop' : 'web';
  },
};
