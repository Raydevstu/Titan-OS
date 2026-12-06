import type { ThemeMode } from './theme';

/** Shell-level persisted settings (002 section 21). */
export interface ShellSettings {
  readonly themeMode: ThemeMode;
  readonly sidebarDefaultCollapsed: boolean;
  readonly dockVisible: boolean;
  readonly autosaveIntervalMs: number;
  readonly maxNotifications: number;
}

export const DEFAULT_SHELL_SETTINGS: ShellSettings = {
  themeMode: 'system',
  sidebarDefaultCollapsed: false,
  dockVisible: true,
  autosaveIntervalMs: 500,
  maxNotifications: 50,
};
