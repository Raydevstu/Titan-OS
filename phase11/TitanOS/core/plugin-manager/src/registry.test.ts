import { describe, expect, it } from 'vitest';
import type { InstalledPlugin } from '@titan/types';
import { DuplicatePluginError, IllegalPluginTransitionError, UnknownPluginError } from './errors';
import { canTransitionPlugin, isRuntimeState, nextPluginStates, PLUGIN_LIFECYCLE_TRANSITIONS } from './lifecycle';
import { PluginRegistry } from './registry';

function record(id: string, state: InstalledPlugin['state']): InstalledPlugin {
  return {
    id,
    manifest: {
      id,
      name: `Plugin ${id}`,
      version: '1.0.0',
      author: 'Titan Team',
      description: 'test plugin',
      category: 'application',
      entry: 'src/main.tsx',
      icon: 'puzzle',
      permissions: [],
      dependencies: [],
      minTitanVersion: '0.2.0',
    },
    state,
    enabled: true,
    installedAt: 1,
    updatedAt: 1,
  };
}

describe('lifecycle transitions (003 section 9)', () => {
  it('follows installed -> loaded -> active -> disabled -> unloaded', () => {
    expect(canTransitionPlugin('installed', 'loaded')).toBe(true);
    expect(canTransitionPlugin('loaded', 'active')).toBe(true);
    expect(canTransitionPlugin('active', 'disabled')).toBe(true);
    expect(canTransitionPlugin('disabled', 'loaded')).toBe(true);
    expect(canTransitionPlugin('loaded', 'unloaded')).toBe(true);
    expect(canTransitionPlugin('failed', 'unloaded')).toBe(true);
  });

  it('rejects illegal jumps', () => {
    expect(canTransitionPlugin('installed', 'active')).toBe(false);
    expect(canTransitionPlugin('unloaded', 'loaded')).toBe(false);
    expect(canTransitionPlugin('failed', 'active')).toBe(false);
    expect(nextPluginStates('unloaded')).toEqual([]);
    expect(isRuntimeState('active')).toBe(true);
    expect(isRuntimeState('installed')).toBe(false);
    expect(PLUGIN_LIFECYCLE_TRANSITIONS.active).toContain('failed');
  });
});

describe('PluginRegistry', () => {
  it('registers, queries and rejects duplicates', () => {
    const registry = new PluginRegistry();
    registry.register(record('titan.a', 'installed'));
    expect(registry.has('titan.a')).toBe(true);
    expect(registry.get('titan.a')?.manifest.name).toBe('Plugin titan.a');
    expect(registry.list()).toHaveLength(1);
    expect(() => registry.register(record('titan.a', 'installed'))).toThrowError(
      DuplicatePluginError,
    );
  });

  it('enforces the legal transition table', () => {
    const registry = new PluginRegistry();
    registry.register(record('titan.a', 'installed'));
    expect(() => registry.setState('titan.a', 'active')).toThrowError(
      IllegalPluginTransitionError,
    );
    const loaded = registry.setState('titan.a', 'loaded');
    expect(loaded.state).toBe('loaded');
    expect(registry.setState('titan.a', 'active').state).toBe('active');
  });

  it('notifies listeners with the previous state and survives listener errors', () => {
    const registry = new PluginRegistry();
    const seen: Array<[string, string]> = [];
    registry.onChange((updated, previous) => seen.push([updated.state, previous]));
    registry.onChange(() => {
      throw new Error('listener crash');
    });
    registry.register(record('titan.a', 'installed'));
    registry.setState('titan.a', 'loaded');
    expect(seen).toEqual([['loaded', 'installed']]);
  });

  it('require throws UnknownPluginError for unknown ids', () => {
    const registry = new PluginRegistry();
    expect(() => registry.require('titan.ghost')).toThrowError(UnknownPluginError);
    expect(() => registry.patch('titan.ghost', { enabled: false })).toThrowError(
      UnknownPluginError,
    );
    registry.register(record('titan.a', 'installed'));
    expect(registry.patch('titan.a', { enabled: false }).enabled).toBe(false);
    registry.remove('titan.a');
    expect(registry.size).toBe(0);
  });
});
