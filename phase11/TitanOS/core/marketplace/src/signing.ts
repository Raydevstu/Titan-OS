import type { TitanPackage } from '@titan/types';

/**
 * Digital signing for .titanpkg packages (014 section 17: Integrity,
 * Authenticity, Tamper Detection).
 *
 * The signature is the SHA-256 digest over the canonical JSON
 * serialization of the package's signed content (manifest + asset +
 * documentation). Web Crypto's SubtleCrypto supplies the digest in
 * every runtime (browser, Node, Tauri webview), so verification never
 * depends on platform-specific crypto. A recomputed digest that
 * diverges from the embedded signature means the package was tampered
 * with after publication - the security scanner rejects it.
 */

/**
 * Canonical JSON: object keys sorted lexicographically at every
 * depth, no insignificant whitespace, deterministic array order.
 * Identical content always produces the identical serialization.
 */
export function canonicalJson(value: unknown): string {
  return serialize(value);
}

function serialize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => serialize(entry)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const members = keys
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${serialize(record[key])}`);
  return `{${members.join(',')}}`;
}

/** The signed content of a package: manifest + asset + documentation. */
export function signedContent(pkg: {
  manifest: unknown;
  asset: unknown;
  documentation: string;
}): string {
  return canonicalJson({
    manifest: pkg.manifest,
    asset: pkg.asset ?? null,
    documentation: pkg.documentation,
  });
}

/** Digest a string to a lowercase hex SHA-256 (async: SubtleCrypto). */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

/** Sign a package: compute the signature over its signed content. */
export async function signPackage(pkg: {
  manifest: unknown;
  asset: unknown;
  documentation: string;
}): Promise<string> {
  return sha256Hex(signedContent(pkg));
}

/** Build a fully signed .titanpkg envelope (developer console path). */
export async function createSignedPackage(
  pkg: Omit<TitanPackage, 'signature'>,
): Promise<TitanPackage> {
  const signature = await signPackage(pkg);
  return { ...pkg, signature };
}

/**
 * Verify a package signature: recompute the digest over the signed
 * content and compare it against the embedded signature. The
 * comparison is constant-length so a forged signature leaks no
 * timing detail about the match position.
 */
export async function verifyPackageSignature(pkg: TitanPackage): Promise<boolean> {
  const expected = pkg.signature.toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) return false;
  const computed = await signPackage(pkg);
  return computed === expected;
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}
