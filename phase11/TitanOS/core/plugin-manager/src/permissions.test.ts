import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  PermissionSystem,
} from './permissions';
import { PermissionDeniedError, UnknownPermissionError } from './errors';

describe('PermissionSystem (003 section 16)', () => {
  it('exposes the full supported catalog', () => {
    expect(ALL_PERMISSIONS).toContain('filesystem.read');
    expect(ALL_PERMISSIONS).toContain('dashboard.create');
    expect(ALL_PERMISSIONS).toHaveLength(13);
  });

  it('grants, checks and revokes per plugin', () => {
    const system = new PermissionSystem();
    system.grant('titan.a', 'notes.read');
    expect(system.has('titan.a', 'notes.read')).toBe(true);
    expect(system.has('titan.a', 'notes.write')).toBe(false);
    expect(() => system.assert('titan.a', 'notes.write')).toThrowError(PermissionDeniedError);
    expect(() => system.assert('titan.a', 'notes.read')).not.toThrow();
    system.revoke('titan.a', 'notes.read');
    expect(() => system.assert('titan.a', 'notes.read')).toThrowError(PermissionDeniedError);
  });

  it('setGrants replaces the whole set and validates identifiers', () => {
    const system = new PermissionSystem();
    system.setGrants('titan.a', ['notes.read', 'notes.write']);
    expect(system.grantsFor('titan.a')).toEqual(['notes.read', 'notes.write']);
    expect(() => system.grant('titan.a', 'kernel.root' as never)).toThrowError(
      UnknownPermissionError,
    );
    expect(() => system.setGrants('titan.a', ['not.a.permission' as never])).toThrowError(
      UnknownPermissionError,
    );
    expect(PermissionSystem.validatePermission('memory.read')).toBe('memory.read');
  });

  it('notifies change listeners and fails them open', () => {
    const system = new PermissionSystem();
    const events: Array<[string, string[]]> = [];
    system.onChange((pluginId, granted) => events.push([pluginId, [...granted]]));
    system.onChange(() => {
      throw new Error('listener crash');
    });
    system.setGrants('titan.a', ['notes.read']);
    system.clear('titan.a');
    expect(events).toEqual([
      ['titan.a', ['notes.read']],
      ['titan.a', []],
    ]);
    expect(system.grantsFor('titan.a')).toEqual([]);
  });
});
