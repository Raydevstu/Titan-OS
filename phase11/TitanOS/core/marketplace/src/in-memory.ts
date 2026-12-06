import type {
  MarketplaceEventRecord,
  MarketplaceInstall,
  MarketplaceRating,
  MarketplaceDataPort,
  PublishedMarketplacePackage,
  CreateMarketplaceInstallInput,
  RecordMarketplaceEventInput,
  SaveMarketplaceRatingInput,
  UpdateMarketplaceInstallInput,
} from '@titan/types';

/**
 * InMemoryMarketplaceDataPort - the no-database fallback of the
 * Marketplace storage boundary (mirrors InMemoryAgentDataPort). The
 * shell resolves it when SQLite is unavailable so the marketplace
 * keeps working in-session.
 */
export class InMemoryMarketplaceDataPort implements MarketplaceDataPort {
  private readonly installs = new Map<string, MarketplaceInstall>();
  private readonly ratings = new Map<string, MarketplaceRating>();
  private readonly events: MarketplaceEventRecord[] = [];
  private readonly published = new Map<string, PublishedMarketplacePackage>();

  listInstalls(): Promise<readonly MarketplaceInstall[]> {
    return Promise.resolve([...this.installs.values()].map((record) => ({ ...record })));
  }

  getInstall(packageId: string): Promise<MarketplaceInstall | null> {
    const record = this.installs.get(packageId);
    return Promise.resolve(record ? { ...record } : null);
  }

  createInstall(input: CreateMarketplaceInstallInput): Promise<MarketplaceInstall> {
    if (this.installs.has(input.packageId)) {
      return Promise.reject(new Error(`package "${input.packageId}" is already installed`));
    }
    const now = Date.now();
    const record: MarketplaceInstall = {
      id: input.id,
      packageId: input.packageId,
      version: input.version,
      previousVersion: input.previousVersion,
      source: input.source,
      category: input.category,
      manifest: input.manifest,
      asset: input.asset,
      permissions: [...input.permissions],
      installedAt: now,
      updatedAt: now,
    };
    this.installs.set(record.packageId, record);
    return Promise.resolve({ ...record });
  }

  updateInstall(
    packageId: string,
    patch: UpdateMarketplaceInstallInput,
  ): Promise<MarketplaceInstall | null> {
    const current = this.installs.get(packageId);
    if (!current) return Promise.resolve(null);
    const next: MarketplaceInstall = {
      ...current,
      version: patch.version,
      previousVersion: patch.previousVersion,
      ...(patch.manifest !== undefined ? { manifest: patch.manifest } : {}),
      ...(patch.asset !== undefined ? { asset: patch.asset } : {}),
      ...(patch.permissions !== undefined ? { permissions: [...patch.permissions] } : {}),
      updatedAt: Date.now(),
    };
    this.installs.set(packageId, next);
    return Promise.resolve({ ...next });
  }

  removeInstall(packageId: string): Promise<void> {
    this.installs.delete(packageId);
    return Promise.resolve();
  }

  listRatings(packageId?: string): Promise<readonly MarketplaceRating[]> {
    const ratings = [...this.ratings.values()]
      .filter((rating) => packageId === undefined || rating.packageId === packageId)
      .map((rating) => ({ ...rating }));
    return Promise.resolve(ratings);
  }

  saveRating(input: SaveMarketplaceRatingInput): Promise<MarketplaceRating> {
    const existing = [...this.ratings.values()].find(
      (rating) => rating.packageId === input.packageId && rating.author === input.author,
    );
    const now = Date.now();
    const rating: MarketplaceRating = {
      id: existing?.id ?? input.id,
      packageId: input.packageId,
      author: input.author,
      stars: input.stars,
      comment: input.comment,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (existing) this.ratings.delete(existing.id);
    this.ratings.set(rating.id, rating);
    return Promise.resolve({ ...rating });
  }

  recordEvent(input: RecordMarketplaceEventInput): Promise<void> {
    this.events.push({
      id: input.id,
      packageId: input.packageId,
      event: input.event,
      version: input.version,
      detail: { ...input.detail },
      createdAt: Date.now(),
    });
    return Promise.resolve();
  }

  listEvents(limit = 50): Promise<readonly MarketplaceEventRecord[]> {
    return Promise.resolve([...this.events].slice(-limit).map((event) => ({ ...event })));
  }

  listPublished(): Promise<readonly PublishedMarketplacePackage[]> {
    return Promise.resolve([...this.published.values()].map((entry) => ({ ...entry })));
  }

  savePublished(input: PublishedMarketplacePackage): Promise<PublishedMarketplacePackage> {
    this.published.set(input.packageId, { ...input });
    return Promise.resolve({ ...input });
  }
}
