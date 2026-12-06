import type { MarketplaceListing, MarketplaceTrustLevel } from '@titan/types';

/**
 * The seed catalog of the bundled package registry (014 sections 5-6,
 * 10-11: Registry Service, extension categories, search filters).
 *
 * The entries carry the registry-side metadata: trust classification,
 * version history and community statistics. The package envelopes
 * (manifest + asset + documentation + signature) live beside this
 * module in the shipped package set; the shell service joins the two
 * at boot and publishes the joined listings through the PackageRegistry.
 */
export interface CatalogEntry {
  readonly packageId: string;
  readonly trust: MarketplaceTrustLevel;
  readonly verified: boolean;
  readonly versions: readonly {
    readonly version: string;
    readonly releasedAt: number;
    readonly changelog: string;
  }[];
  readonly stats: {
    readonly installs: number;
    readonly activeInstalls: number;
    readonly averageRating: number;
    readonly ratingCount: number;
  };
  readonly updatedAt: number;
}

/** Registry release dates (epoch ms). */
const T0 = 1_763_000_000_000;
const T1 = 1_766_000_000_000;

/**
 * The bundled registry catalog: two application packages, two themes,
 * one agent, one widget, one dashboard template and one connector -
 * one entry per 014 section 6 category (plus the second application
 * theme demonstrating the update + rollback version history).
 */
export const MARKETPLACE_CATALOG: readonly CatalogEntry[] = [
  {
    packageId: 'titan.clock',
    trust: 'official',
    verified: true,
    versions: [
      {
        version: '1.0.0',
        releasedAt: T0,
        changelog: 'First release: live clock with analog dial, digital readout and UTC offset.',
      },
      {
        version: '1.1.0',
        releasedAt: T1,
        changelog: 'Adds a pause control and the session-elapsed counter to the digital readout.',
      },
    ],
    stats: { installs: 1284, activeInstalls: 1120, averageRating: 4.7, ratingCount: 86 },
    updatedAt: T1,
  },
  {
    packageId: 'titan.units',
    trust: 'official',
    verified: true,
    versions: [
      {
        version: '1.0.0',
        releasedAt: T0,
        changelog: 'First release: length, mass and temperature conversion with live swap.',
      },
    ],
    stats: { installs: 942, activeInstalls: 811, averageRating: 4.5, ratingCount: 61 },
    updatedAt: T0,
  },
  {
    packageId: 'titan.theme.ocean-blue',
    trust: 'official',
    verified: true,
    versions: [
      {
        version: '1.0.0',
        releasedAt: T0,
        changelog: 'First release: deep ocean palette with cyan accents over the shell tokens.',
      },
    ],
    stats: { installs: 2103, activeInstalls: 1890, averageRating: 4.8, ratingCount: 140 },
    updatedAt: T0,
  },
  {
    packageId: 'titan.theme.cyberpunk',
    trust: 'official',
    verified: true,
    versions: [
      {
        version: '1.0.0',
        releasedAt: T1,
        changelog: 'First release: neon magenta on charcoal, terminal-grade contrast.',
      },
    ],
    stats: { installs: 778, activeInstalls: 700, averageRating: 4.2, ratingCount: 44 },
    updatedAt: T1,
  },
  {
    packageId: 'titan.agent.research-pro',
    trust: 'verified',
    verified: true,
    versions: [
      {
        version: '1.0.0',
        releasedAt: T1,
        changelog: 'First release: research delegation with memory-grounded context capture.',
      },
    ],
    stats: { installs: 511, activeInstalls: 468, averageRating: 4.6, ratingCount: 39 },
    updatedAt: T1,
  },
  {
    packageId: 'titan.widget.ram-gauge',
    trust: 'official',
    verified: true,
    versions: [
      {
        version: '1.0.0',
        releasedAt: T1,
        changelog: 'First release: RAM usage gauge fed by the monitoring pipeline.',
      },
    ],
    stats: { installs: 389, activeInstalls: 355, averageRating: 4.1, ratingCount: 27 },
    updatedAt: T1,
  },
  {
    packageId: 'titan.template.executive',
    trust: 'official',
    verified: true,
    versions: [
      {
        version: '1.0.0',
        releasedAt: T1,
        changelog: 'First release: a three-widget executive overview dashboard template.',
      },
    ],
    stats: { installs: 262, activeInstalls: 240, averageRating: 4.4, ratingCount: 19 },
    updatedAt: T1,
  },
  {
    packageId: 'titan.connector.github',
    trust: 'verified',
    verified: true,
    versions: [
      {
        version: '1.0.0',
        releasedAt: T1,
        changelog: 'First release: REST endpoint descriptor for GitHub integration.',
      },
    ],
    stats: { installs: 655, activeInstalls: 610, averageRating: 4.3, ratingCount: 48 },
    updatedAt: T1,
  },
];

/** Build a MarketplaceListing from a catalog entry given its manifest. */
export function listingFromCatalog(
  entry: CatalogEntry,
  manifest: MarketplaceListing['manifest'],
): MarketplaceListing {
  return {
    packageId: entry.packageId,
    manifest,
    trust: entry.trust,
    verified: entry.verified,
    versions: entry.versions.map((version) => ({ ...version })),
    stats: { ...entry.stats },
    updatedAt: entry.updatedAt,
  };
}

/** Catalog lookup by package id. */
export function catalogEntry(packageId: string): CatalogEntry | null {
  return MARKETPLACE_CATALOG.find((entry) => entry.packageId === packageId) ?? null;
}
