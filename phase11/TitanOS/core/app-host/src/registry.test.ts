import { beforeEach, describe, expect, it } from 'vitest';
import { usePluginStore } from '@titan/state';
import type { RegisteredApp } from '@titan/types';
import { AppLifecycleManager, AppRegistry } from './registry';

const app: RegisteredApp = {
  id: 'titan.welcome',
  name: 'Welcome',
  version: '0.2.0',
  icon: 'home',
  category: 'system',
  entry: 'welcome',
  permissions: [],
  description: 'Welcome view',
  openable: true,
};

describe('AppRegistry', () => {
  beforeEach(() => {
    usePluginStore.getState().unregisterApp(app.id);
  });

  it('registers, resolves and lists apps', () => {
    const registry = new AppRegistry();
    registry.register(app);
    expect(registry.has('titan.welcome')).toBe(true);
    expect(registry.get('titan.welcome')?.name).toBe('Welcome');
    expect(registry.list().some((entry) => entry.id === app.id)).toBe(true);
  });

  it('rejects invalid registrations', () => {
    const registry = new AppRegistry();
    expect(() => registry.register({ ...app, id: '' })).toThrow();
    expect(() => registry.register({ ...app, name: '' })).toThrow();
    expect(() => registry.register({ ...app, version: '' })).toThrow();
    registry.register(app);
    expect(() => registry.register(app)).toThrow(/already registered/);
  });
});

describe('AppLifecycleManager', () => {
  beforeEach(() => {
    usePluginStore.getState().unregisterApp(app.id);
  });

  it('walks the legal lifecycle and emits APP_* events', () => {
    const registry = new AppRegistry();
    registry.register(app);
    const lifecycle = new AppLifecycleManager(registry);
    const emitted: Array<{ type: string; payload: Record<string, unknown> }> = [];
    lifecycle.onTransition((type, payload) => emitted.push({ type, payload }));

    expect(lifecycle.transition(app.id, 'running').ok).toBe(false); // registered -> running illegal
    expect(lifecycle.transition(app.id, 'loaded').ok).toBe(true);
    expect(lifecycle.transition(app.id, 'running').ok).toBe(true);
    expect(lifecycle.transition(app.id, 'suspended').ok).toBe(true);
    expect(lifecycle.transition(app.id, 'running').ok).toBe(true);
    expect(lifecycle.transition(app.id, 'crashed').ok).toBe(true);

    const types = emitted.map((entry) => entry.type);
    expect(types).toEqual(['APP_RESUMED', 'APP_SUSPENDED', 'APP_RESUMED', 'APP_CRASHED']);
    expect(lifecycle.phase(app.id)).toBe('crashed');
  });

  it('rejects transitions for unknown apps', () => {
    const lifecycle = new AppLifecycleManager(new AppRegistry());
    const result = lifecycle.transition('titan.ghost', 'loaded');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Unknown app');
  });
});
