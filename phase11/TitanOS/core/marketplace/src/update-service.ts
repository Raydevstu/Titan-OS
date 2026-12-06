import type {
  MarketplaceInstall,
  MarketplaceListing,
  MarketplaceUpdateCheck,
  MarketplaceVersion,
} from '@titan/types';
import { compareSemver } from './validator';

/**
 * UpdateService - version management, update checks and rollback
 * (014 sections 13-14, 37: manual updates, semver, downgrade /
 * restore previous version).
 *
 * An update is available when the registry's latest version sorts
 * above the installed one. Rollback restores the retained previous
 * version (the install record keeps the version that was running
 * before the last update).
 */
export class UpdateService {
  /**
   * Compare an installed record against its registry listing.
   * Returns null when the package is unknown to the registry.
   */
  check(installed: MarketplaceInstall, listing: MarketplaceListing | null): MarketplaceUpdateCheck | null {
    if (!listing || listing.versions.length === 0) return null;
    const latest = listing.versions[listing.versions.length - 1]!;
    return {
      packageId: installed.packageId,
      currentVersion: installed.version,
      latestVersion: latest.version,
      updateAvailable: compareSemver(latest.version, installed.version) > 0,
      changelog: latest.changelog,
    };
  }

  /** Check every installed package against the registry (Installed tab). */
  checkAll(
    installed: readonly MarketplaceInstall[],
    listingOf: (packageId: string) => MarketplaceListing | null,
  ): readonly MarketplaceUpdateCheck[] {
    return installed
      .map((record) => this.check(record, listingOf(record.packageId)))
      .filter((entry): entry is MarketplaceUpdateCheck => entry !== null);
  }

  /** True when `candidate` is newer than `installed` (safe update target). */
  isNewer(installedVersion: string, candidateVersion: string): boolean {
    return compareSemver(candidateVersion, installedVersion) > 0;
  }

  /** One version record from a listing, or null. */
  versionOf(listing: MarketplaceListing, version: string): MarketplaceVersion | null {
    return listing.versions.find((entry) => entry.version === version) ?? null;
  }
}
