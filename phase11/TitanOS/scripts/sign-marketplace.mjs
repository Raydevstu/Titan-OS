#!/usr/bin/env node
/**
 * scripts/sign-marketplace.mjs - recompute + verify the SHA-256
 * signatures of every bundled marketplace package (014 sections 7-8,
 * 17: every package is signed; tampered packages are rejected).
 *
 * Canonical JSON: object keys sorted lexicographically at every depth,
 * no insignificant whitespace (mirrors core/marketplace/src/signing.ts).
 * The signature covers { manifest, asset, documentation } and is stored
 * in signature.json beside the manifest.
 *
 * Usage:
 *   node scripts/sign-marketplace.mjs          # verify all signatures
 *   node scripts/sign-marketplace.mjs --write  # recompute + rewrite
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const packagesDir = join(root, 'plugins', 'marketplace');
const write = process.argv.includes('--write');

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const members = keys
    .filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
  return `{${members.join(',')}}`;
}

function sha256Hex(input) {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

function signDirectory(dir, write, documentationPath) {
  const manifestPath = join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const assetsPath = join(dir, 'assets.json');
  const asset = existsSync(assetsPath)
    ? JSON.parse(readFileSync(assetsPath, 'utf8'))
    : null;
  const documentation = readFileSync(documentationPath ?? join(dir, 'README.md'), 'utf8');
  const signature = sha256Hex(
    canonicalJson({ manifest, asset: asset ?? null, documentation }),
  );
  const signaturePath = join(dir, 'signature.json');
  if (write) {
    writeFileSync(signaturePath, `${JSON.stringify({ signature }, null, 2)}\n`);
    console.log(`signed   ${manifest.id}@${manifest.version} -> ${signature.slice(0, 16)}…`);
    return true;
  }
  if (!existsSync(signaturePath)) {
    console.error(`MISSING  ${manifest.id}: signature.json not found (run with --write)`);
    return false;
  }
  const stored = JSON.parse(readFileSync(signaturePath, 'utf8')).signature;
  if (stored !== signature) {
    console.error(`INVALID  ${manifest.id}@${manifest.version}: stored ${stored} != computed ${signature}`);
    return false;
  }
  console.log(`ok       ${manifest.id}@${manifest.version} (${signature.slice(0, 16)}…)`);
  return true;
}

let ok = true;
for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === 'README.md') continue;
  const dir = join(packagesDir, entry.name);
  if (!existsSync(join(dir, 'manifest.json'))) continue;
  ok = signDirectory(dir, write) && ok;

  // Historical release manifests (version history, 014 section 21):
  // the package README is the shared documentation.
  const versionsDir = join(dir, 'versions');
  if (existsSync(versionsDir)) {
    for (const version of readdirSync(versionsDir, { withFileTypes: true })) {
      if (!version.isDirectory()) continue;
      ok = signDirectory(join(versionsDir, version.name), write, join(dir, 'README.md')) && ok;
    }
  }
}

if (!ok) {
  console.error('\nmarketplace signing: FAILED (recompute with --write or fix the drift)');
  process.exit(1);
}
console.log(`\nmarketplace signing: ${write ? 'REWRITTEN' : 'ALL SIGNATURES VALID'}`);
