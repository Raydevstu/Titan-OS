import { describe, expect, it } from 'vitest';
import type { PluginManifest } from '@titan/types';
import {
  assertPluginCompatible,
  isPluginCompatible,
  parsePluginManifest,
  parseSemver,
  pluginTrustLevel,
  tryParsePluginManifest,
} from './manifest';
import { IncompatiblePluginError, ManifestValidationError } from './errors';

export const validManifest: PluginManifest = {
  id: 'titan.notepad',
  name: 'Titan Notepad',
  version: '1.0.0',
  author: 'Titan Team',
  description: 'Multi-format editor',
  category: 'application',
  entry: 'src/main.tsx',
  icon: 'pencil',
  permissions: ['notes.read', 'notes.write'],
  dependencies: [],
  minTitanVersion: '0.2.0',
};

describe('parsePluginManifest', () => {
  it('accepts a spec-conforming manifest (003 section 7)', () => {
    expect(parsePluginManifest(validManifest)).toEqual(validManifest);
  });

  it('rejects malformed ids, versions and unknown permissions', () => {
    const cases: Array<{ patch: Partial<PluginManifest>; fragment: string }> = [
      { patch: { id: 'Notepad' }, fragment: 'id' },
      { patch: { version: '1.0' }, fragment: 'version' },
      { patch: { minTitanVersion: 'v1' }, fragment: 'minTitanVersion' },
      { patch: { permissions: ['kernel.root' as never] }, fragment: 'permissions' },
      { patch: { category: 'game' as never }, fragment: 'category' },
    ];
    for (const { patch, fragment } of cases) {
      expect(() => parsePluginManifest({ ...validManifest, ...patch })).toThrowError(
        ManifestValidationError,
      );
      expect(() => parsePluginManifest({ ...validManifest, ...patch })).toThrowError(
        new RegExp(fragment, 'i'),
      );
    }
  });

  it('rejects non-object payloads and reports the failing paths', () => {
    expect(() => parsePluginManifest('not-a-manifest')).toThrowError(ManifestValidationError);
    const result = tryParsePluginManifest({ ...validManifest, name: '' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.issues.join(' ')).toContain('name');
  });
});

describe('semver compatibility (003 section 23)', () => {
  it('parses MAJOR.MINOR.PATCH with optional pre-release', () => {
    expect(parseSemver('0.2.0')).toEqual([0, 2, 0, null]);
    expect(parseSemver('1.5.2-beta.1')).toEqual([1, 5, 2, 'beta.1']);
    expect(parseSemver('1.0')).toBeNull();
    expect(parseSemver('garbage')).toBeNull();
  });

  it('accepts the running shell at or above minTitanVersion', () => {
    expect(isPluginCompatible(validManifest, '0.2.0')).toBe(true);
    expect(isPluginCompatible(validManifest, '1.5.2')).toBe(true);
    expect(isPluginCompatible(validManifest, '0.1.9')).toBe(false);
    expect(isPluginCompatible(validManifest, 'oops')).toBe(false);
  });

  it('assertPluginCompatible throws with full context', () => {
    expect(() => assertPluginCompatible(validManifest, '0.1.0')).toThrowError(
      IncompatiblePluginError,
    );
    expect(() => assertPluginCompatible(validManifest, '0.2.0')).not.toThrow();
  });
});

describe('pluginTrustLevel', () => {
  it('classifies first-party ids as official (015 section 20)', () => {
    expect(pluginTrustLevel(validManifest)).toBe('official');
    expect(pluginTrustLevel({ ...validManifest, id: 'community.widget' })).toBe('unverified');
  });
});
