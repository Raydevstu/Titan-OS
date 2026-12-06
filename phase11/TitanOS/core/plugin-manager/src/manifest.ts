import type { PluginManifest, PluginTrustLevel } from '@titan/types';
import { pluginManifestSchema } from '@titan/validation';
import { IncompatiblePluginError, ManifestValidationError } from './errors';

/**
 * Manifest validation + compatibility gate (003 sections 7, 22-23).
 * Raw manifest JSON is untrusted input: it goes through the strict
 * zod schema (packages/validation) before anything touches the loader.
 */

/** Parse and validate raw manifest JSON (throwing variant). */
export function parsePluginManifest(raw: unknown): PluginManifest {
  const result = pluginManifestSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const path = issue.path.join('.');
      return path.length > 0 ? `${path}: ${issue.message}` : issue.message;
    });
    const id =
      typeof raw === 'object' && raw !== null && typeof (raw as { id?: unknown }).id === 'string'
        ? (raw as { id: string }).id
        : null;
    throw new ManifestValidationError(id, issues);
  }
  return result.data;
}

/** Parse and validate raw manifest JSON (result variant). */
export function tryParsePluginManifest(
  raw: unknown,
): { ok: true; manifest: PluginManifest } | { ok: false; error: ManifestValidationError } {
  try {
    return { ok: true, manifest: parsePluginManifest(raw) };
  } catch (error) {
    if (error instanceof ManifestValidationError) return { ok: false, error };
    throw error;
  }
}

/** Parse "MAJOR.MINOR.PATCH" (with optional pre-release tag) into components. */
export function parseSemver(version: string): [number, number, number, string | null] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] ?? null];
}

/**
 * Semver compatibility gate (003 section 23): the running version must
 * be component-wise >= minTitanVersion. Pre-release tags only loosen
 * the plugin's own version, never the requirement.
 */
export function isPluginCompatible(manifest: PluginManifest, titanVersion: string): boolean {
  const required = parseSemver(manifest.minTitanVersion);
  const running = parseSemver(titanVersion);
  if (!required || !running) return false;
  for (let index = 0; index < 3; index += 1) {
    if (running[index]! < required[index]!) return false;
    if (running[index]! > required[index]!) return true;
  }
  return true;
}

/** Assert compatibility, throwing with the full context (003 section 23). */
export function assertPluginCompatible(manifest: PluginManifest, titanVersion: string): void {
  if (!isPluginCompatible(manifest, titanVersion)) {
    throw new IncompatiblePluginError(manifest.id, manifest.minTitanVersion, titanVersion);
  }
}

/**
 * Trust classification (015 section 20). Signature verification arrives
 * with the Phase 11 marketplace; first-party ids are official today.
 */
export function pluginTrustLevel(manifest: PluginManifest): PluginTrustLevel {
  if (manifest.id.startsWith('titan.')) return 'official';
  return 'unverified';
}
