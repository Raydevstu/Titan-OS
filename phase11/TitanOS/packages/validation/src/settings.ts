import { z } from 'zod';
import { DEFAULT_SHELL_SETTINGS } from '@titan/types';

/**
 * Persisted shell settings validation (002 section 21). Partial data
 * (older persisted shapes) merges with the documented defaults.
 */
export const shellSettingsSchema = z
  .object({
    themeMode: z.enum(['dark', 'light', 'system']).default(DEFAULT_SHELL_SETTINGS.themeMode),
    sidebarDefaultCollapsed: z
      .boolean()
      .default(DEFAULT_SHELL_SETTINGS.sidebarDefaultCollapsed),
    dockVisible: z.boolean().default(DEFAULT_SHELL_SETTINGS.dockVisible),
    autosaveIntervalMs: z
      .number()
      .int()
      .min(100)
      .max(60_000)
      .default(DEFAULT_SHELL_SETTINGS.autosaveIntervalMs),
    maxNotifications: z
      .number()
      .int()
      .min(5)
      .max(500)
      .default(DEFAULT_SHELL_SETTINGS.maxNotifications),
  })
  .strict();
