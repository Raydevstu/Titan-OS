import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { ShellSettings } from '@titan/types';
import { DEFAULT_SHELL_SETTINGS } from '@titan/types';

export interface SettingsState {
  settings: ShellSettings;
  updateSettings: (patch: Partial<ShellSettings>) => void;
  resetSettings: () => void;
}

/**
 * settingsStore - persisted shell settings (002 section 21).
 * Storage backend swaps to the SQLite settings repository when the
 * persistence layer lands in Phase 3.
 */
export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      settings: DEFAULT_SHELL_SETTINGS,
      updateSettings: (patch) =>
        set((state) => ({ settings: { ...state.settings, ...patch } })),
      resetSettings: () => set({ settings: DEFAULT_SHELL_SETTINGS }),
    }),
    {
      name: 'titan.settings',
      version: 1,
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
