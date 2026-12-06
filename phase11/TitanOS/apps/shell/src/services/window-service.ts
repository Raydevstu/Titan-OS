import type { OpenAppOptions } from '@titan/state';
import { useWindowStore, usePluginStore } from '@titan/state';
import { getLogger } from '@titan/logging';
import { appLifecycle, appRegistry } from '../host/app-registry';
import { useLayoutStore } from '../stores/layout-store';

const log = getLogger('window-service');

export interface OpenAppRequest {
  appId: string;
  options?: OpenAppOptions;
}

/**
 * window-service - application facing window API (008 section 12/24).
 * Validates the app against the registry, drives its lifecycle phase and
 * delegates placement to windowStore (embedded tab or floating window).
 */
export const windowService = {
  /** Open an app by id. Returns the created window id, or null on failure. */
  openApp({ appId, options }: OpenAppRequest): string | null {
    const app = appRegistry.get(appId);
    if (!app || !app.openable) {
      log.warn('open request rejected', { appId, registered: Boolean(app) });
      return null;
    }
    if (!usePluginStore.getState().isRegistered(appId)) {
      return null;
    }

    // First open walks the lifecycle: registered -> loaded -> running.
    const phase = usePluginStore.getState().phases[appId] ?? 'registered';
    if (phase === 'registered') {
      appLifecycle.transition(appId, 'loaded');
    }
    if (['registered', 'loaded', 'suspended'].includes(phase)) {
      appLifecycle.transition(appId, 'running');
    }

    const windowId = useWindowStore.getState().openApp(app, options);
    useLayoutStore.getState().pushRecentApp(appId);
    return windowId;
  },

  closeWindow(windowId: string): void {
    useWindowStore.getState().closeWindow(windowId);
  },

  closeTab(paneId: string, tabId: string): void {
    useWindowStore.getState().closeTab(paneId, tabId);
  },

  /** Toggle: open the app, or focus it if it is already running. */
  openOrFocus(appId: string): string | null {
    if (useWindowStore.getState().isAppOpen(appId)) {
      // Focus the floating window if present, otherwise the embedded tab.
      const floating = useWindowStore
        .getState()
        .floatingWindows.find((window) => window.appId === appId);
      if (floating) {
        useWindowStore.getState().focusWindow(floating.id);
        return floating.id;
      }
      return this.openApp({ appId });
    }
    return this.openApp({ appId });
  },
};
