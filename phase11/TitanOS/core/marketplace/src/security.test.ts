import { describe, expect, it } from 'vitest';
import type {
  TitanConnectorAsset,
  TitanPackage,
  TitanThemeAsset,
} from '@titan/types';
import {
  canonicalJson,
  createSignedPackage,
  sha256Hex,
  signPackage,
  signedContent,
  verifyPackageSignature,
} from './signing';
import { validatePackage, type ValidationContext } from './validator';
import { scanPackage } from './security-scanner';
import { manifest, pkg } from './engine.test';

/** Validation context against the running test platform. */
const CONTEXT: ValidationContext = {
  titanVersion: '0.2.0',
  permissionCatalog: [
    'filesystem.read',
    'filesystem.write',
    'memory.read',
    'memory.write',
    'projects.read',
    'projects.write',
    'notes.read',
    'notes.write',
    'monitoring.read',
    'monitoring.write',
    'network.http',
    'network.websocket',
    'dashboard.create',
  ],
  resolvablePackageIds: ['titan.memory', 'titan.clock'],
};

describe('canonical JSON signing', () => {
  it('sorts keys at every depth with no whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: null } })).toBe('{"a":{"c":null,"d":[2,1]},"b":1}');
  });

  it('produces identical digests for identical content and different digests after tampering', async () => {
    const base = pkg();
    const signature = await signPackage(base);
    expect(signature).toMatch(/^[a-f0-9]{64}$/);
    expect(await signPackage({ ...base, manifest: { ...base.manifest } })).toBe(signature);

    const tampered: TitanPackage = { ...base, manifest: { ...base.manifest, version: '9.9.9' } };
    expect(await signPackage(tampered)).not.toBe(signature);
  });

  it('signs documentation content too (tamper detection)', async () => {
    const base = pkg();
    const tampered: TitanPackage = { ...base, documentation: base.documentation + ' tampered' };
    expect(await signPackage(tampered)).not.toBe(await signPackage(base));
  });

  it('createSignedPackage emits envelopes that verify cleanly', async () => {
    const signed = await createSignedPackage({
      manifest: manifest(),
      asset: null,
      documentation: 'docs',
    });
    expect(await verifyPackageSignature(signed)).toBe(true);
    expect(await sha256Hex(signedContent(signed))).toBe(signed.signature);
  });

  it('rejects malformed signatures', async () => {
    const base = pkg();
    expect(await verifyPackageSignature(base)).toBe(false); // 'aaaa...' over different content
    expect(
      await verifyPackageSignature({ ...base, signature: 'not-a-digest' }),
    ).toBe(false);
  });
});

describe('PackageValidator', () => {
  it('accepts a valid package and reports every check green', () => {
    const report = validatePackage(pkg(), CONTEXT);
    expect(report.ok).toBe(true);
    expect(report.manifestValid).toBe(true);
    expect(report.compatible).toBe(true);
    expect(report.permissionsKnown).toBe(true);
    expect(report.dependenciesResolvable).toBe(true);
    expect(report.issues).toHaveLength(0);
  });

  it('rejects manifests with unknown fields or invalid versions', () => {
    const broken = {
      manifest: { ...manifest(), version: 'one' },
      asset: null,
      documentation: 'docs',
      signature: 'a'.repeat(64),
    } as unknown as TitanPackage;
    const report = validatePackage(broken, CONTEXT);
    expect(report.ok).toBe(false);
    expect(report.manifestValid).toBe(false);
    expect(report.issues.join(' ')).toContain('semver');
  });

  it('rejects incompatible compatibility windows (014 section 15)', () => {
    const report = validatePackage(
      pkg({ manifest: manifest({ minTitanVersion: '0.3.0' }) }),
      CONTEXT,
    );
    expect(report.ok).toBe(false);
    expect(report.compatible).toBe(false);
    expect(report.issues[0]).toContain('window');
  });

  it('rejects unknown permissions (014 section 18)', () => {
    const report = validatePackage(
      pkg({
        manifest: manifest({
          permissions: ['network.http', 'kernel.exec' as never],
        }),
      }),
      CONTEXT,
    );
    expect(report.ok).toBe(false);
    expect(report.permissionsKnown).toBe(false);
    expect(report.issues.join(' ')).toContain('kernel.exec');
  });

  it('rejects unresolvable dependencies and self-dependencies (014 section 16)', () => {
    const report = validatePackage(
      pkg({ manifest: manifest({ dependencies: ['titan.missing'] }) }),
      CONTEXT,
    );
    expect(report.ok).toBe(false);
    expect(report.dependenciesResolvable).toBe(false);
    expect(report.issues.join(' ')).toContain('titan.missing');

    const self = validatePackage(
      pkg({ manifest: manifest({ dependencies: ['titan.clock'] }) }),
      CONTEXT,
    );
    expect(self.ok).toBe(false);
    expect(self.issues.join(' ')).toContain('itself');
  });

  it('enforces the application / data asset split', () => {
    const themeAsset: TitanThemeAsset = { tokens: { '--primary': '#0ea5e9' } };
    const dataApp = validatePackage(
      pkg({ manifest: manifest({ category: 'theme' }) as never, asset: null }),
      CONTEXT,
    );
    expect(dataApp.ok).toBe(false);
    expect(dataApp.issues.join(' ')).toContain('theme asset payload');

    const appWithAsset = validatePackage(
      pkg({ asset: themeAsset }) as never,
      CONTEXT,
    );
    expect(appWithAsset.ok).toBe(false);
    expect(appWithAsset.issues.join(' ')).toContain('inline assets');

    const appNoEntry = validatePackage(
      pkg({ manifest: manifest({ entry: '' }) }),
      CONTEXT,
    );
    expect(appNoEntry.ok).toBe(false);
    expect(appNoEntry.issues.join(' ')).toContain('entry module');
  });
});

describe('SecurityScanner', () => {
  async function signed(overrides: Partial<TitanPackage>): Promise<TitanPackage> {
    const base = pkg(overrides);
    return createSignedPackage({
      manifest: base.manifest,
      asset: base.asset,
      documentation: base.documentation,
    });
  }

  it('passes a clean signed package', async () => {
    const report = await scanPackage(await signed({}));
    expect(report.passed).toBe(true);
    expect(report.findings).toHaveLength(0);
  });

  it('rejects a corrupted signature (critical)', async () => {
    const good = await signed({});
    const report = await scanPackage({ ...good, manifest: { ...good.manifest, version: '2.0.0' } });
    expect(report.passed).toBe(false);
    expect(report.findings.some((f) => f.severity === 'critical' && f.rule === 'signature/verify')).toBe(true);
  });

  it('detects restricted call patterns in payloads (critical)', async () => {
    const bad = await signed({
      manifest: manifest({ category: 'theme' }),
      asset: { tokens: { '--primary': '#22d3ee' } } as TitanThemeAsset,
      documentation: 'Call eval("code") at your own risk.',
    });
    const report = await scanPackage(bad);
    expect(report.passed).toBe(false);
    expect(
      report.findings.some((f) => f.rule === 'static/restricted-call' && f.severity === 'critical'),
    ).toBe(true);
  });

  it('rejects CSS injection in theme tokens (critical)', async () => {
    const report = await scanPackage(
      await signed({
        manifest: manifest({ category: 'theme' }),
        asset: { tokens: { '--primary': 'red; background: url(https://evil)' } } as TitanThemeAsset,
      }),
    );
    expect(report.passed).toBe(false);
    expect(report.findings.some((f) => f.rule === 'theme/injection')).toBe(true);
  });

  it('blocks connector endpoints targeting internal addresses (critical)', async () => {
    const connector: TitanConnectorAsset = {
      service: 'github',
      endpoints: ['https://api.github.com', 'http://localhost:8080'],
      documentation: 'GitHub REST endpoints.',
    };
    const report = await scanPackage(
      await signed({
        manifest: manifest({ id: 'titan.connector.github', category: 'connector', permissions: ['network.http'] }),
        asset: connector,
      }),
    );
    expect(report.passed).toBe(false);
    expect(report.findings.some((f) => f.rule === 'connector/endpoint')).toBe(true);
  });

  it('warns on broad permissions without failing the scan', async () => {
    const report = await scanPackage(
      await signed({ manifest: manifest({ permissions: ['filesystem.write'] }) }),
    );
    expect(report.passed).toBe(true);
    expect(report.findings.some((f) => f.severity === 'warning' && f.rule === 'permission/surface')).toBe(true);
  });
});
