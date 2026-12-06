import type {
  MarketplacePermission,
  MarketplaceValidationReport,
  TitanPackage,
} from '@titan/types';
import { titanPackageManifestSchema } from '@titan/validation';

/**
 * PackageValidator - the format, compatibility and permission gate
 * every .titanpkg passes before installation (014 sections 8, 14-16,
 * 19; 016 Phase 11).
 *
 * Validation is a pure function over the package envelope plus the
 * running context (TitanOS version, permission catalog, resolvable
 * dependency ids). The security scan (014 section 18) runs after this
 * gate; the workflow refuses to install anything that fails either.
 */

/** Validation context: the runtime facts the checks resolve against. */
export interface ValidationContext {
  /** Running TitanOS version (e.g. '0.11.0'). */
  readonly titanVersion: string;
  /** The supported permission catalog (003 section 16). */
  readonly permissionCatalog: readonly MarketplacePermission[];
  /** Package ids resolvable in this environment (registry + installed). */
  readonly resolvablePackageIds: readonly string[];
}

/** Parse "MAJOR.MINOR.PATCH" into components (null when malformed). */
export function parseSemver(version: string): [number, number, number, string | null] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] ?? null];
}

/** Component-wise semver comparison (-1 / 0 / +1). */
export function compareSemver(a: string, b: string): number {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) return 0;
  for (let index = 0; index < 3; index += 1) {
    if (left[index]! < right[index]!) return -1;
    if (left[index]! > right[index]!) return 1;
  }
  const [,, , tagA] = left;
  const [,, , tagB] = right;
  if (tagA === tagB) return 0;
  if (tagA === null) return 1;
  if (tagB === null) return -1;
  return tagA < tagB ? -1 : 1;
}

/**
 * Compatibility window (014 section 15): the running version must be
 * component-wise >= minTitanVersion and <= maxTitanVersion.
 */
export function isCompatible(
  minTitanVersion: string,
  maxTitanVersion: string,
  titanVersion: string,
): boolean {
  const required = parseSemver(minTitanVersion);
  const ceiling = parseSemver(maxTitanVersion);
  const running = parseSemver(titanVersion);
  if (!required || !ceiling || !running) return false;
  if (compareSemver(titanVersion, minTitanVersion) < 0) return false;
  if (compareSemver(titanVersion, maxTitanVersion) > 0) return false;
  return true;
}

/** Category asset requirement (data categories ship an asset payload). */
const DATA_CATEGORIES = new Set(['widget', 'agent', 'theme', 'connector', 'template']);

/**
 * Validate one package envelope. Never throws: the report lists every
 * issue found, so the UI can show the full rejection context.
 */
export function validatePackage(pkg: TitanPackage, context: ValidationContext): MarketplaceValidationReport {
  const issues: string[] = [];

  // Manifest format (014 section 8): strict zod parse of untrusted JSON.
  const parsed = titanPackageManifestSchema.safeParse(pkg.manifest);
  let manifestValid = parsed.success;
  if (!parsed.success) {
    manifestValid = false;
    issues.push(
      ...parsed.error.issues.map((issue) => {
        const path = issue.path.join('.');
        return `manifest.${path.length > 0 ? path : '(root)'}: ${issue.message}`;
      }),
    );
    return {
      ok: false,
      manifestValid,
      compatible: false,
      permissionsKnown: false,
      dependenciesResolvable: false,
      issues,
    };
  }
  const manifest = parsed.data;

  // Application packages need an entry; data packages must not fake one.
  if (manifest.category === 'application' && manifest.entry.length === 0) {
    manifestValid = false;
    issues.push('manifest.entry: application packages must declare an entry module');
  }
  if (manifest.category !== 'application' && manifest.entry.length > 0) {
    manifestValid = false;
    issues.push('manifest.entry: only application packages declare an entry module');
  }

  // Data categories must carry the category asset payload.
  if (DATA_CATEGORIES.has(manifest.category) && pkg.asset === null) {
    manifestValid = false;
    issues.push(`asset: ${manifest.category} packages must include a ${manifest.category} asset payload`);
  }
  if (manifest.category === 'application' && pkg.asset !== null) {
    manifestValid = false;
    issues.push('asset: application packages install through the plugin loader; inline assets are not accepted');
  }

  // Compatibility window (014 section 15).
  const compatible = isCompatible(manifest.minTitanVersion, manifest.maxTitanVersion, context.titanVersion);
  if (!compatible) {
    issues.push(
      `compatibility: TitanOS ${context.titanVersion} is outside the supported window ` +
        `${manifest.minTitanVersion} - ${manifest.maxTitanVersion}`,
    );
  }

  // Permission catalog (014 section 19; 003 section 16).
  const catalog = new Set(context.permissionCatalog);
  const unknown = manifest.permissions.filter((permission) => !catalog.has(permission));
  const permissionsKnown = unknown.length === 0;
  for (const permission of unknown) {
    issues.push(`permission: "${permission}" is not in the supported catalog`);
  }

  // Dependency resolution (014 section 16).
  const resolvable = new Set(context.resolvablePackageIds);
  const missing = manifest.dependencies.filter((dependency) => !resolvable.has(dependency));
  const dependenciesResolvable = missing.length === 0;
  for (const dependency of missing) {
    issues.push(`dependency: "${dependency}" is not installed or published`);
  }

  // Self-dependency is a cycle by definition.
  if (manifest.dependencies.includes(manifest.id)) {
    issues.push(`dependency: package "${manifest.id}" must not depend on itself`);
  }

  return {
    ok: issues.length === 0 && manifestValid,
    manifestValid,
    compatible,
    permissionsKnown,
    dependenciesResolvable,
    issues,
  };
}
