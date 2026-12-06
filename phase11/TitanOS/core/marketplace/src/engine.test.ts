import { describe, expect, it } from 'vitest';
import type {
  MarketplaceListing,
  MarketplacePermission,
  TitanPackage,
  TitanPackageManifest,
  TitanThemeAsset,
  TitanWidgetAsset,
} from '@titan/types';
import { PackageRegistry, scoreListing } from './package-registry';
import { RatingSystem } from './rating-system';
import { UpdateService } from './update-service';
import { compareSemver, isCompatible, parseSemver } from './validator';

/** Test manifest builder. */
export function manifest(overrides: Partial<TitanPackageManifest> = {}): TitanPackageManifest {
  return {
    id: 'titan.clock',
    name: 'Titan Clock',
    version: '1.1.0',
    author: 'Titan Labs',
    description: 'A live clock application.',
    category: 'application',
    entry: 'src/main.tsx',
    icon: 'clock',
    permissions: [],
    dependencies: [],
    minTitanVersion: '0.2.0',
    maxTitanVersion: '2.0.0',
    tags: ['clock', 'time'],
    publisher: 'Titan Labs',
    ...overrides,
  };
}

/** Test package builder (signature verified in security.test.ts). */
export function pkg(overrides: Partial<TitanPackage> = {}): TitanPackage {
  return {
    manifest: manifest(),
    asset: null,
    documentation: 'Documentation.',
    signature: 'a'.repeat(64),
    ...overrides,
  };
}

/** Test listing builder. */
export function listing(overrides: Partial<MarketplaceListing> = {}): MarketplaceListing {
  return {
    packageId: 'titan.clock',
    manifest: manifest(),
    trust: 'official',
    verified: true,
    versions: [{ version: '1.0.0', releasedAt: 1, changelog: 'first' }],
    stats: { installs: 10, activeInstalls: 8, averageRating: 4.5, ratingCount: 2 },
    updatedAt: 2,
    ...overrides,
  };
}

describe('PackageRegistry', () => {
  it('registers, looks up and lists packages', () => {
    const registry = new PackageRegistry();
    const clock = listing();
    registry.register(clock, pkg());
    expect(registry.has('titan.clock')).toBe(true);
    expect(registry.get('titan.clock')?.manifest.name).toBe('Titan Clock');
    expect(registry.get('titan.missing')).toBeNull();
    expect(registry.list()).toHaveLength(1);
  });

  it('searches by name, id, tag and author with relevance ranking', () => {
    const registry = new PackageRegistry();
    registry.register(
      listing({ packageId: 'titan.clock', manifest: manifest() }),
      pkg(),
    );
    registry.register(
      listing({
        packageId: 'titan.theme.ocean-blue',
        manifest: manifest({
          id: 'titan.theme.ocean-blue',
          name: 'Ocean Blue',
          description: 'A deep ocean palette for the shell.',
          category: 'theme',
          tags: ['theme', 'ocean'],
          author: 'Titan Labs',
        }),
        trust: 'verified',
      }),
      pkg(),
    );

    expect(registry.search({ text: 'clock', categories: [], trusts: [] })).toHaveLength(1);
    expect(registry.search({ text: 'ocean', categories: [], trusts: [] })[0]?.packageId).toBe(
      'titan.theme.ocean-blue',
    );
    expect(registry.search({ text: 'titan labs', categories: [], trusts: [] })).toHaveLength(2);
    expect(registry.search({ text: '', categories: [], trusts: [] })).toHaveLength(2);
    expect(registry.search({ text: 'zzz', categories: [], trusts: [] })).toHaveLength(0);
  });

  it('filters by category and trust (014 section 11)', () => {
    const registry = new PackageRegistry();
    registry.register(listing(), pkg());
    registry.register(
      listing({
        packageId: 'titan.theme.cyberpunk',
        manifest: manifest({ id: 'titan.theme.cyberpunk', category: 'theme' }),
        trust: 'community',
        verified: false,
      }),
      pkg(),
    );

    expect(
      registry.search({ text: '', categories: ['theme'], trusts: [] }),
    ).toHaveLength(1);
    expect(
      registry.search({ text: '', categories: ['theme'], trusts: ['official'] }),
    ).toHaveLength(0);
    expect(registry.search({ text: '', categories: [], trusts: ['community'] })[0]?.trust).toBe(
      'community',
    );
  });

  it('reports the latest version and distinct categories', () => {
    const registry = new PackageRegistry();
    registry.register(
      listing({
        versions: [
          { version: '1.0.0', releasedAt: 1, changelog: 'first' },
          { version: '1.1.0', releasedAt: 2, changelog: 'second' },
        ],
      }),
      pkg(),
    );
    expect(registry.latestVersion('titan.clock')).toBe('1.1.0');
    expect(registry.categories()).toEqual(['application']);
  });

  it('notifies listeners on register and unregister', () => {
    const registry = new PackageRegistry();
    let changes = 0;
    const unsubscribe = registry.subscribe(() => {
      changes += 1;
    });
    registry.register(listing(), pkg());
    registry.unregister('titan.clock');
    expect(changes).toBe(2);
    unsubscribe();
    registry.register(listing(), pkg());
    expect(changes).toBe(2);
  });

  it('scores listings: name outranks description', () => {
    const entry = listing();
    expect(scoreListing(entry, 'clock')).toBeGreaterThan(0);
    expect(scoreListing(entry, 'Titan Clock')).toBeGreaterThan(scoreListing(entry, 'application'));
    expect(scoreListing(entry, '')).toBe(1);
  });
});

describe('RatingSystem', () => {
  it('rates a package 1-5 and aggregates the summary', () => {
    const ratings = new RatingSystem();
    ratings.rate('titan.clock', 'ada', 5, 'Indispensable.');
    ratings.rate('titan.clock', 'grace', 3, 'Does the job.');

    const summary = ratings.summary('titan.clock');
    expect(summary.count).toBe(2);
    expect(summary.average).toBe(4);
    expect(summary.distribution[5]).toBe(1);
    expect(summary.distribution[3]).toBe(1);
    expect(ratings.list('titan.clock')).toHaveLength(2);
    expect(ratings.list('titan.clock').map((rating) => rating.author)).toContain('grace');
  });

  it('re-rating replaces the previous score per author', () => {
    const ratings = new RatingSystem();
    ratings.rate('titan.clock', 'ada', 2, 'early');
    ratings.rate('titan.clock', 'ada', 4, 'after the update');
    expect(ratings.list('titan.clock')).toHaveLength(1);
    expect(ratings.byAuthor('titan.clock', 'ada')?.stars).toBe(4);
    expect(ratings.summary('titan.clock').count).toBe(1);
  });

  it('rejects out-of-range stars and empty authors', () => {
    const ratings = new RatingSystem();
    expect(() => ratings.rate('titan.clock', 'ada', 0, '')).toThrow(RangeError);
    expect(() => ratings.rate('titan.clock', 'ada', 6, '')).toThrow(RangeError);
    expect(() => ratings.rate('titan.clock', '  ', 3, '')).toThrow();
  });

  it('adopts persisted ratings at boot', () => {
    const ratings = new RatingSystem();
    ratings.adopt([
      {
        id: 'r1',
        packageId: 'titan.clock',
        author: 'linus',
        stars: 5,
        comment: 'ship it',
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    expect(ratings.summary('titan.clock').average).toBe(5);
  });
});

describe('UpdateService', () => {
  const installed = {
    id: 'install-1',
    packageId: 'titan.clock',
    version: '1.0.0',
    previousVersion: null,
    source: 'registry' as const,
    category: 'application' as const,
    manifest: manifest({ version: '1.0.0' }),
    asset: null,
    permissions: [] as readonly MarketplacePermission[],
    installedAt: 1,
    updatedAt: 1,
  };

  it('detects a newer registry version with its changelog', () => {
    const updates = new UpdateService();
    const check = updates.check(
      installed,
      listing({
        versions: [
          { version: '1.0.0', releasedAt: 1, changelog: 'first' },
          { version: '1.1.0', releasedAt: 2, changelog: 'adds timezone chips' },
        ],
      }),
    );
    expect(check?.updateAvailable).toBe(true);
    expect(check?.latestVersion).toBe('1.1.0');
    expect(check?.changelog).toBe('adds timezone chips');
  });

  it('reports no update when installed is current', () => {
    const updates = new UpdateService();
    const current = { ...installed, version: '1.0.0' };
    const check = updates.check(current, listing());
    expect(check?.updateAvailable).toBe(false);
    expect(check?.latestVersion).toBe('1.0.0');
  });

  it('returns null for unknown packages and checks every install', () => {
    const updates = new UpdateService();
    expect(updates.check(installed, null)).toBeNull();
    const all = updates.checkAll([installed], (packageId) =>
      packageId === 'titan.clock' ? listing() : null,
    );
    expect(all).toHaveLength(1);
    expect(updates.isNewer('1.0.0', '1.1.0')).toBe(true);
    expect(updates.isNewer('1.1.0', '1.0.0')).toBe(false);
  });
});

describe('semver utilities', () => {
  it('parses and compares semver including pre-release ordering', () => {
    expect(parseSemver('2.4.1')).toEqual([2, 4, 1, null]);
    expect(parseSemver('1.0.0-beta.1')).toEqual([1, 0, 0, 'beta.1']);
    expect(parseSemver('nope')).toBeNull();
    expect(compareSemver('1.0.0', '1.0.1')).toBeLessThan(0);
    expect(compareSemver('1.1.0', '1.0.9')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0-rc.1', '1.0.0')).toBeLessThan(0);
    expect(compareSemver('1.0.0-beta', '1.0.0-rc')).toBeLessThan(0);
  });

  it('checks the compatibility window inclusively (014 section 15)', () => {
    expect(isCompatible('0.2.0', '2.0.0', '0.2.0')).toBe(true);
    expect(isCompatible('0.2.0', '2.0.0', '2.0.0')).toBe(true);
    expect(isCompatible('0.2.0', '2.0.0', '0.1.9')).toBe(false);
    expect(isCompatible('0.2.0', '2.0.0', '2.0.1')).toBe(false);
  });
});

/** Type-only guards used by sibling test files (asset shapes). */
export type { TitanThemeAsset, TitanWidgetAsset };
