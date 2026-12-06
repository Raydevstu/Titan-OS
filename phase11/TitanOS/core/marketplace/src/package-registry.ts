import type {
  MarketplaceCategory,
  MarketplaceListing,
  MarketplaceQuery,
  MarketplaceTrustLevel,
  TitanPackage,
} from '@titan/types';

/**
 * PackageRegistry - the registry service over the package catalog
 * (014 sections 4-6, 10-11, 21: Registry Service, search engine,
 * search filters, version history).
 *
 * The registry is the in-memory authority the marketplace UI and the
 * TitanAPI.marketplace.search() surface query: listings join the
 * seed catalog with packages published through the developer console.
 * Search scores name, id, tags, author and capabilities; filters
 * cover category and trust level.
 */

/** Listener notified whenever listings change (publish / unpublish). */
export type RegistryListener = () => void;

/** Score a listing against the free-text query (014 section 10). */
export function scoreListing(listing: MarketplaceListing, text: string): number {
  if (text.length === 0) return 1;
  const needle = text.toLowerCase();
  const manifest = listing.manifest;
  let score = 0;
  if (manifest.name.toLowerCase().includes(needle)) score += 8;
  if (manifest.id.toLowerCase().includes(needle)) score += 6;
  if (manifest.author.toLowerCase().includes(needle)) score += 3;
  if (manifest.publisher.toLowerCase().includes(needle)) score += 3;
  if (manifest.description.toLowerCase().includes(needle)) score += 2;
  for (const tag of manifest.tags) {
    if (tag.toLowerCase().includes(needle)) score += 4;
  }
  return score;
}

/** Newest-version-first comparison using the semver order. */
function latestVersionFirst(a: MarketplaceListing, b: MarketplaceListing): number {
  return b.updatedAt - a.updatedAt;
}

/** Popularity: installs, then rating (014 section 10). */
function popularityFirst(a: MarketplaceListing, b: MarketplaceListing): number {
  if (b.stats.installs !== a.stats.installs) return b.stats.installs - a.stats.installs;
  return b.stats.averageRating - a.stats.averageRating;
}

export class PackageRegistry {
  private readonly listings = new Map<string, MarketplaceListing>();
  private readonly packages = new Map<string, TitanPackage>();
  private readonly listeners = new Set<RegistryListener>();

  /** Register (or refresh) a listing plus its package envelope. */
  register(listing: MarketplaceListing, pkg: TitanPackage): void {
    this.listings.set(listing.packageId, { ...listing });
    this.packages.set(listing.packageId, { ...pkg });
    this.notify();
  }

  /** Drop a listing (unpublish). No-op when unknown. */
  unregister(packageId: string): void {
    this.listings.delete(packageId);
    this.packages.delete(packageId);
    this.notify();
  }

  /** True when the id is listed. */
  has(packageId: string): boolean {
    return this.listings.has(packageId);
  }

  /** One listing, or null when unknown. */
  get(packageId: string): MarketplaceListing | null {
    const listing = this.listings.get(packageId);
    return listing ? { ...listing } : null;
  }

  /** The package envelope behind a listing, or null. */
  packageOf(packageId: string): TitanPackage | null {
    const pkg = this.packages.get(packageId);
    return pkg ? { ...pkg } : null;
  }

  /** Every listing (stable insertion order). */
  list(): readonly MarketplaceListing[] {
    return [...this.listings.values()].map((listing) => ({ ...listing }));
  }

  /** Search + filter (014 sections 10-11), ranked by relevance. */
  search(query: MarketplaceQuery): readonly MarketplaceListing[] {
    const matches = this.list()
      .filter((listing) => this.passesFilters(listing, query))
      .map((listing) => ({ listing, score: scoreListing(listing, query.text) }))
      .filter((entry) => entry.score > 0);
    return matches
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return latestVersionFirst(a.listing, b.listing);
      })
      .map((entry) => entry.listing);
  }

  /** Most popular listings (the browse default ordering). */
  popular(): readonly MarketplaceListing[] {
    return [...this.list()].sort(popularityFirst);
  }

  /** The latest released version of a package, or null. */
  latestVersion(packageId: string): string | null {
    const listing = this.listings.get(packageId);
    if (!listing || listing.versions.length === 0) return null;
    return listing.versions[listing.versions.length - 1]!.version;
  }

  /** Trust classification (014 section 20). */
  static trustLevelOf(trust: MarketplaceTrustLevel): MarketplaceTrustLevel {
    return trust;
  }

  /** Distinct categories present in the catalog (filter chips). */
  categories(): readonly MarketplaceCategory[] {
    const present = new Set<MarketplaceCategory>();
    for (const listing of this.listings.values()) {
      present.add(listing.manifest.category);
    }
    return [...present].sort();
  }

  /** Subscribe to listing changes. */
  subscribe(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Test seam: drop every listing. */
  clear(): void {
    this.listings.clear();
    this.packages.clear();
    this.notify();
  }

  private passesFilters(listing: MarketplaceListing, query: MarketplaceQuery): boolean {
    if (query.categories.length > 0 && !query.categories.includes(listing.manifest.category)) {
      return false;
    }
    if (query.trusts.length > 0 && !query.trusts.includes(listing.trust)) {
      return false;
    }
    return true;
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
