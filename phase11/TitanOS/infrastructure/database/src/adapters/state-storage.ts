/**
 * SqliteStateStorage - zustand persist storage backed by the settings
 * repository (encrypted at rest, 004 section 12). Used by the shell to
 * swap the settingsStore's localStorage persistence for SQLite:
 *
 *   useSettingsStore.persist.setOptions({
 *     storage: createJSONStorage(() => adapter),
 *   });
 *
 * Structural typing again: no zustand dependency here; the object
 * satisfies zustand's StateStorage shape (getItem/setItem/removeItem).
 */
import type { UserRepository } from '../repositories/user_repository';

export class SqliteStateStorage {
  constructor(private readonly settings: UserRepository) {}

  async getItem(name: string): Promise<string | null> {
    return this.settings.getSetting(name);
  }

  async setItem(name: string, value: string): Promise<void> {
    await this.settings.setSetting(name, value, 'zustand-persist');
  }

  async removeItem(name: string): Promise<void> {
    await this.settings.deleteSetting(name);
  }
}
