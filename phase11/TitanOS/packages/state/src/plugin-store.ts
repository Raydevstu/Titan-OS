import { create } from 'zustand';
import type { AppLifecyclePhase, RegisteredApp } from '@titan/types';
import { publishStateEvent } from './events-bridge';

export interface PluginStateStore {
  /** Registered applications surfaced to the app host, dock and catalog. */
  apps: readonly RegisteredApp[];
  /** Lifecycle phase per app id (002 section 8 app lifecycle). */
  phases: Readonly<Record<string, AppLifecyclePhase>>;
  registerApp: (app: RegisteredApp) => void;
  unregisterApp: (appId: string) => void;
  setPhase: (appId: string, phase: AppLifecyclePhase) => void;
  getApp: (appId: string) => RegisteredApp | undefined;
  isRegistered: (appId: string) => boolean;
}

/**
 * pluginStore - registry of installed apps and their lifecycle phase
 * (015 section 21 / 003: every app is a plugin). The Phase 4 plugin
 * manager extends this store with manifests, permissions and sandbox state.
 */
export const usePluginStore = create<PluginStateStore>()((set, get) => ({
  apps: [],
  phases: {},
  registerApp: (app) => {
    if (get().apps.some((entry) => entry.id === app.id)) {
      throw new Error(`App already registered: ${app.id}`);
    }
    if (app.id.length === 0 || app.name.length === 0) {
      throw new Error('RegisteredApp requires id and name');
    }
    set((state) => ({
      apps: [...state.apps, app],
      phases: { ...state.phases, [app.id]: 'registered' as AppLifecyclePhase },
    }));
    publishStateEvent('APP_INSTALLED', { appId: app.id }, { source: 'plugin-store' });
  },
  unregisterApp: (appId) => {
    set((state) => {
      if (!state.apps.some((entry) => entry.id === appId)) return state;
      const phases = { ...state.phases };
      delete phases[appId];
      return {
        apps: state.apps.filter((entry) => entry.id !== appId),
        phases,
      };
    });
  },
  setPhase: (appId, phase) => {
    set((state) =>
      state.apps.some((entry) => entry.id === appId)
        ? { phases: { ...state.phases, [appId]: phase } }
        : state,
    );
    if (phase === 'running') {
      publishStateEvent('PLUGIN_ACTIVATED', { appId }, { source: 'plugin-store' });
    }
  },
  getApp: (appId) => get().apps.find((entry) => entry.id === appId),
  isRegistered: (appId) => get().apps.some((entry) => entry.id === appId),
}));
