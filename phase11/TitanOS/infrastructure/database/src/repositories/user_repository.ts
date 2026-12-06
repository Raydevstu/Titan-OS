/**
 * UserRepository - account ownership and encrypted settings access
 * (007 section 20: getUser, updateUser, getSettings, updateSettings).
 *
 * Settings values are encrypted at rest with AES-256-GCM whenever the
 * database was opened with a key provider (004 sections 12, 007
 * section 39); encrypted rows carry the `enc:v1:` envelope prefix.
 * Settings are cached in memory between writes (007 section 37).
 */
import type { SettingRecord, UserRecord } from '@titan/types';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { DecryptionError } from '../errors';
import { MemoryCache } from '../cache/memory-cache';
import { text, textOrNull, integer } from './rows';
import type { SqlRow } from '../provider/driver';

const ENCRYPTION_PREFIX = 'enc:v1:';

export interface UserPatch {
  readonly username?: string;
  readonly email?: string;
  readonly displayName?: string;
  readonly avatar?: string | null;
}

export class UserRepository {
  private readonly settingsCache = new MemoryCache<string>({ maxEntries: 256, ttlMs: 120_000 });

  constructor(
    private readonly client: DatabaseClient,
    private readonly audit: AuditSink,
  ) {}

  /** The local account (single-user desktop, 004 section 6). */
  async getUser(): Promise<UserRecord | null> {
    const row = this.client.get(
      `SELECT id, username, email, display_name, avatar, created_at, updated_at
       FROM users ORDER BY created_at ASC LIMIT 1`,
    );
    return row ? mapUserRow(row) : null;
  }

  /** Create the local account when missing (first-run seeding). */
  async ensureUser(record: UserRecord): Promise<UserRecord> {
    const existing = await this.getUser();
    if (existing) return existing;
    this.client.withTransaction(['users'], () => {
      this.client.run(
        `INSERT INTO users (id, username, email, display_name, avatar, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.username,
          record.email,
          record.displayName,
          record.avatar,
          record.createdAt,
          record.updatedAt,
        ],
      );
    });
    this.audit.record({
      entity: 'user',
      entityId: record.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return record;
  }

  /** Update the local account's profile fields. */
  async updateUser(patch: UserPatch): Promise<UserRecord | null> {
    const current = await this.getUser();
    if (!current) return null;
    const next: UserRecord = {
      ...current,
      ...(patch.username !== undefined ? { username: patch.username } : {}),
      ...(patch.email !== undefined ? { email: patch.email } : {}),
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(patch.avatar !== undefined ? { avatar: patch.avatar } : {}),
      updatedAt: Date.now(),
    };
    this.client.withTransaction(['users'], () => {
      this.client.run(
        `UPDATE users SET username = ?, email = ?, display_name = ?, avatar = ?, updated_at = ?
         WHERE id = ?`,
        [next.username, next.email, next.displayName, next.avatar, next.updatedAt, next.id],
      );
    });
    this.audit.record({
      entity: 'user',
      entityId: next.id,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
    return next;
  }

  /** Read a settings value, decrypting encrypted rows. */
  async getSetting(key: string): Promise<string | null> {
    const cached = this.settingsCache.get(key);
    if (cached !== null) return cached;
    const row = this.client.get('SELECT value FROM settings WHERE key = ?', [key]);
    if (!row || row.value === null) return null;
    const stored = String(row.value);
    if (!stored.startsWith(ENCRYPTION_PREFIX)) return stored;
    const cipher = this.client.getCipher();
    if (!cipher) {
      throw new DecryptionError(
        `setting '${key}' is encrypted but the database has no key provider configured`,
      );
    }
    const plaintext = await cipher.decryptText(stored.slice(ENCRYPTION_PREFIX.length));
    this.settingsCache.set(key, plaintext);
    return plaintext;
  }

  /** Upsert a settings value (encrypted when a cipher is configured). */
  async setSetting(key: string, value: string, category = 'general'): Promise<void> {
    const cipher = this.client.getCipher();
    const stored = cipher ? `${ENCRYPTION_PREFIX}${await cipher.encryptText(value)}` : value;
    this.client.withTransaction(['settings'], () => {
      this.client.run(
        `INSERT INTO settings (id, key, value, category, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET
           value = excluded.value, category = excluded.category, updated_at = excluded.updated_at`,
        [`setting:${key}`, key, stored, category, Date.now(), Date.now()],
      );
    });
    this.settingsCache.set(key, value);
    this.audit.record({
      entity: 'setting',
      entityId: key,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
  }

  /** List settings rows (values stay in stored form). */
  async listSettings(category?: string): Promise<SettingRecord[]> {
    const rows = category
      ? this.client.all(
          'SELECT key, value, category, updated_at FROM settings WHERE category = ? ORDER BY key',
          [category],
        )
      : this.client.all('SELECT key, value, category, updated_at FROM settings ORDER BY key');
    return rows.map((row) => ({
      key: String(row.key),
      value: row.value === null ? null : String(row.value),
      category: String(row.category),
      updatedAt: Number(row.updated_at),
    }));
  }

  /** Remove a settings row. */
  async deleteSetting(key: string): Promise<void> {
    this.client.withTransaction(['settings'], () => {
      this.client.run('DELETE FROM settings WHERE key = ?', [key]);
    });
    this.settingsCache.delete(key);
    this.audit.record({
      entity: 'setting',
      entityId: key,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  /** Invalidate cached settings (after imports / key rotation). */
  clearCache(): void {
    this.settingsCache.clear();
  }
}

function mapUserRow(row: SqlRow): UserRecord {
  return {
    id: text(row, 'id'),
    username: text(row, 'username'),
    email: text(row, 'email'),
    displayName: text(row, 'display_name'),
    avatar: textOrNull(row, 'avatar'),
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
  };
}
