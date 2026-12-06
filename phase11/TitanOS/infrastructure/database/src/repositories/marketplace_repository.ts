/**
 * MarketplaceRepository - the Marketplace persistence (016-MVP-
 * Implementation-Roadmap Phase 11; migration 0011_marketplace):
 * the install ledger (version pins + retained previous versions for
 * rollback), user ratings and reviews, the analytics trail and the
 * developer console publications.
 *
 * Follows the Phase 10 pattern: explicit columns, no SELECT *, Zod
 * validation at every boundary and audit records on mutations.
 */
import type {
  CreateMarketplaceInstallInput,
  MarketplaceEventRecord,
  MarketplaceEventType,
  MarketplaceInstall,
  MarketplaceRating,
  PublishedMarketplacePackage,
  RecordMarketplaceEventInput,
  SaveMarketplaceRatingInput,
  UpdateMarketplaceInstallInput,
} from '@titan/types';
import {
  createMarketplaceInstallInputSchema,
  marketplaceEventRowSchema,
  marketplaceInstallRowSchema,
  marketplaceRatingInputSchema,
  marketplaceRatingRowSchema,
  publishedMarketplaceRowSchema,
  updateMarketplaceInstallInputSchema,
} from '@titan/validation';
import type { ZodType } from 'zod';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import type { SqlRow } from '../provider/driver';
import { integer, text, textOrNull } from './rows';

/** Parse helper that throws a descriptive error on invalid input. */
function parseOr<T>(schema: ZodType<T>, data: unknown, label: string): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`${label} validation failed - ${issues}`);
  }
  return result.data;
}

const INSTALL_COLUMNS =
  'id, package_id, version, previous_version, source, category, manifest_json, ' +
  'assets_json, permissions_json, installed_at, updated_at';

const RATING_COLUMNS = 'id, package_id, author, stars, comment, created_at, updated_at';

const EVENT_COLUMNS = 'id, package_id, event, version, detail_json, created_at';

const PUBLISHED_COLUMNS = 'id, package_id, manifest_json, assets_json, signature, created_at';

function mapInstallRow(row: SqlRow): MarketplaceInstall {
  return parseOr(
    marketplaceInstallRowSchema,
    {
      id: text(row, 'id'),
      packageId: text(row, 'package_id'),
      version: text(row, 'version'),
      previousVersion: textOrNull(row, 'previous_version'),
      source: text(row, 'source', 'registry'),
      category: text(row, 'category'),
      manifest: JSON.parse(text(row, 'manifest_json', '{}')) as unknown,
      asset: JSON.parse(text(row, 'assets_json', 'null')) as unknown,
      permissions: JSON.parse(text(row, 'permissions_json', '[]')) as unknown,
      installedAt: integer(row, 'installed_at'),
      updatedAt: integer(row, 'updated_at'),
    },
    'marketplace_installs row',
  );
}

function mapRatingRow(row: SqlRow): MarketplaceRating {
  return parseOr(
    marketplaceRatingRowSchema,
    {
      id: text(row, 'id'),
      packageId: text(row, 'package_id'),
      author: text(row, 'author'),
      stars: integer(row, 'stars'),
      comment: text(row, 'comment'),
      createdAt: integer(row, 'created_at'),
      updatedAt: integer(row, 'updated_at'),
    },
    'marketplace_ratings row',
  );
}

function mapEventRow(row: SqlRow): MarketplaceEventRecord {
  return parseOr(
    marketplaceEventRowSchema,
    {
      id: text(row, 'id'),
      packageId: text(row, 'package_id'),
      event: text(row, 'event'),
      version: textOrNull(row, 'version'),
      detail: JSON.parse(text(row, 'detail_json', '{}')) as unknown,
      createdAt: integer(row, 'created_at'),
    },
    'marketplace_events row',
  );
}

function mapPublishedRow(row: SqlRow): PublishedMarketplacePackage {
  return parseOr(
    publishedMarketplaceRowSchema,
    {
      id: text(row, 'id'),
      packageId: text(row, 'package_id'),
      manifest: JSON.parse(text(row, 'manifest_json', '{}')) as unknown,
      asset: JSON.parse(text(row, 'assets_json', 'null')) as unknown,
      signature: text(row, 'signature'),
      createdAt: integer(row, 'created_at'),
    },
    'marketplace_published row',
  );
}

export class MarketplaceRepository {
  constructor(
    private readonly client: DatabaseClient,
    private readonly audit: AuditSink,
  ) {}

  // ------------------------------------------------------------
  // Install ledger (014 sections 12-14, 37)
  // ------------------------------------------------------------

  async listInstalls(): Promise<readonly MarketplaceInstall[]> {
    const rows = this.client.all(
      `SELECT ${INSTALL_COLUMNS} FROM marketplace_installs ORDER BY installed_at ASC`,
    );
    return rows.map(mapInstallRow);
  }

  async getInstall(packageId: string): Promise<MarketplaceInstall | null> {
    const row = this.client.get(
      `SELECT ${INSTALL_COLUMNS} FROM marketplace_installs WHERE package_id = ?`,
      [packageId],
    );
    return row ? mapInstallRow(row) : null;
  }

  async createInstall(input: CreateMarketplaceInstallInput): Promise<MarketplaceInstall> {
    const payload = parseOr(
      createMarketplaceInstallInputSchema,
      input,
      'marketplace install input',
    );
    const now = Date.now();
    this.client.withTransaction(['marketplace_installs'], () => {
      this.client.run(
        `INSERT INTO marketplace_installs (${INSTALL_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          payload.id,
          payload.packageId,
          payload.version,
          payload.previousVersion,
          payload.source,
          payload.category,
          JSON.stringify(payload.manifest),
          JSON.stringify(payload.asset ?? null),
          JSON.stringify(payload.permissions),
          now,
          now,
        ],
      );
    });
    this.audit.record({
      entity: 'marketplace_install',
      entityId: payload.packageId,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    const created = await this.getInstall(payload.packageId);
    if (!created) throw new Error('marketplace install row vanished after insert');
    return created;
  }

  async updateInstall(
    packageId: string,
    patch: UpdateMarketplaceInstallInput,
  ): Promise<MarketplaceInstall | null> {
    const payload = parseOr(
      updateMarketplaceInstallInputSchema,
      patch,
      'marketplace install patch',
    );
    const current = await this.getInstall(packageId);
    if (!current) return null;
    const manifest = payload.manifest ?? current.manifest;
    const asset = payload.asset !== undefined ? payload.asset : current.asset;
    const permissions = payload.permissions ?? current.permissions;
    this.client.withTransaction(['marketplace_installs'], () => {
      this.client.run(
        `UPDATE marketplace_installs
         SET version = ?, previous_version = ?, manifest_json = ?, assets_json = ?,
             permissions_json = ?, updated_at = ?
         WHERE package_id = ?`,
        [
          payload.version,
          payload.previousVersion,
          JSON.stringify(manifest),
          JSON.stringify(asset ?? null),
          JSON.stringify(permissions),
          Date.now(),
          packageId,
        ],
      );
    });
    this.audit.record({
      entity: 'marketplace_install',
      entityId: packageId,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
    return this.getInstall(packageId);
  }

  async removeInstall(packageId: string): Promise<void> {
    this.client.withTransaction(['marketplace_installs'], () => {
      this.client.run(`DELETE FROM marketplace_installs WHERE package_id = ?`, [packageId]);
    });
    this.audit.record({
      entity: 'marketplace_install',
      entityId: packageId,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  // ------------------------------------------------------------
  // Ratings + reviews (014 section 24)
  // ------------------------------------------------------------

  async listRatings(packageId?: string): Promise<readonly MarketplaceRating[]> {
    const rows =
      packageId === undefined
        ? this.client.all(`SELECT ${RATING_COLUMNS} FROM marketplace_ratings ORDER BY created_at ASC`)
        : this.client.all(
            `SELECT ${RATING_COLUMNS} FROM marketplace_ratings WHERE package_id = ? ORDER BY created_at ASC`,
            [packageId],
          );
    return rows.map(mapRatingRow);
  }

  async saveRating(input: SaveMarketplaceRatingInput): Promise<MarketplaceRating> {
    const payload = parseOr(marketplaceRatingInputSchema, input, 'marketplace rating input');
    const existing = this.client.get(
      `SELECT ${RATING_COLUMNS} FROM marketplace_ratings
       WHERE package_id = ? AND author = ?`,
      [input.packageId, input.author],
    );
    const now = Date.now();
    this.client.withTransaction(['marketplace_ratings'], () => {
      if (existing) {
        this.client.run(
          `UPDATE marketplace_ratings
           SET stars = ?, comment = ?, updated_at = ?
           WHERE package_id = ? AND author = ?`,
          [
          payload.stars,
          payload.comment,
          now,
          payload.packageId,
          payload.author,
        ],
        );
      } else {
        this.client.run(
          `INSERT INTO marketplace_ratings (${RATING_COLUMNS})
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [input.id, input.packageId, input.author, payload.stars, payload.comment, now, now],
        );
      }
    });
    this.audit.record({
      entity: 'marketplace_rating',
      entityId: input.packageId,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
    const saved = this.client.get(
      `SELECT ${RATING_COLUMNS} FROM marketplace_ratings
       WHERE package_id = ? AND author = ?`,
      [input.packageId, input.author],
    );
    if (!saved) throw new Error('marketplace rating row vanished after save');
    return mapRatingRow(saved);
  }

  // ------------------------------------------------------------
  // Analytics trail (014 section 25)
  // ------------------------------------------------------------

  async recordEvent(input: RecordMarketplaceEventInput): Promise<void> {
    this.client.withTransaction(['marketplace_events'], () => {
      this.client.run(
        `INSERT INTO marketplace_events (${EVENT_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          input.id,
          input.packageId,
          input.event,
          input.version,
          JSON.stringify(input.detail),
          Date.now(),
        ],
      );
    });
  }

  async listEvents(limit = 50): Promise<readonly MarketplaceEventRecord[]> {
    const rows = this.client.all(
      `SELECT ${EVENT_COLUMNS} FROM marketplace_events
       ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      [limit],
    );
    return rows.map(mapEventRow).reverse();
  }

  // ------------------------------------------------------------
  // Developer console publications (014 sections 21-23)
  // ------------------------------------------------------------

  async listPublished(): Promise<readonly PublishedMarketplacePackage[]> {
    const rows = this.client.all(
      `SELECT ${PUBLISHED_COLUMNS} FROM marketplace_published ORDER BY created_at ASC`,
    );
    return rows.map(mapPublishedRow);
  }

  async savePublished(
    input: PublishedMarketplacePackage,
  ): Promise<PublishedMarketplacePackage> {
    const validated = parseOr(
      publishedMarketplaceRowSchema,
      input,
      'marketplace publication input',
    );
    this.client.withTransaction(['marketplace_published'], () => {
      this.client.run(
        `INSERT INTO marketplace_published (${PUBLISHED_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(package_id) DO UPDATE SET
           manifest_json = excluded.manifest_json,
           assets_json = excluded.assets_json,
           signature = excluded.signature`,
        [
          validated.id,
          validated.packageId,
          JSON.stringify(validated.manifest),
          JSON.stringify(validated.asset ?? null),
          validated.signature,
          validated.createdAt,
        ],
      );
    });
    this.audit.record({
      entity: 'marketplace_published',
      entityId: validated.packageId,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  /** Analytics event kinds written by this repository's callers. */
  static readonly EVENT_KINDS: readonly MarketplaceEventType[] = [
    'searched',
    'installed',
    'updated',
    'removed',
    'rolled-back',
    'rated',
    'published',
  ];
}
