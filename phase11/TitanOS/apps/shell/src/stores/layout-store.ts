import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface LayoutState {
  sidebarCollapsed: boolean;
  dockVisible: boolean;
  commandPaletteOpen: boolean;
  globalSearchOpen: boolean;
  notificationsOpen: boolean;
  /** App ids pinned to the dock (008 section 16). */
  dockPinnedApps: readonly string[];
  /** Most recently opened app ids, newest first (002 section 7 Recent Apps). */
  recentApps: readonly string[];

  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleDock: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setGlobalSearchOpen: (open: boolean) => void;
  setNotificationsOpen: (open: boolean) => void;
  toggleDockPin: (appId: string) => void;
  isPinned: (appId: string) => boolean;
  pushRecentApp: (appId: string) => void;
}

/**
 * layoutStore - shell chrome state: sidebar, dock, overlays, pins and
 * recents (008 section 11). Persisted so the workspace chrome survives
 * restarts (crash recovery, 008 section 26).
 */
export const useLayoutStore = create<LayoutState>()(
  persist(
    (set, get) => ({
      sidebarCollapsed: false,
      dockVisible: true,
      commandPaletteOpen: false,
      globalSearchOpen: false,
      notificationsOpen: false,
      dockPinnedApps: ['titan.welcome', 'titan.workspaces', 'titan.app-catalog', 'titan.plugins', 'titan.settings'],
      recentApps: [],

      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      toggleDock: () => set((state) => ({ dockVisible: !state.dockVisible })),
      setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
      setGlobalSearchOpen: (open) => set({ globalSearchOpen: open }),
      setNotificationsOpen: (open) => set({ notificationsOpen: open }),
      toggleDockPin: (appId) =>
        set((state) => ({
          dockPinnedApps: state.dockPinnedApps.includes(appId)
            ? state.dockPinnedApps.filter((id) => id !== appId)
            : [...state.dockPinnedApps, appId],
        })),
      isPinned: (appId) => get().dockPinnedApps.includes(appId),
      pushRecentApp: (appId) =>
        set((state) => ({
          recentApps: [appId, ...state.recentApps.filter((id) => id !== appId)].slice(0, 8),
        })),
    }),
    {
      name: 'titan.layout',
      version: 1,
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
