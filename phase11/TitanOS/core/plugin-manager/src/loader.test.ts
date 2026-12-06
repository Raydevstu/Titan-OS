import { describe, expect, it } from 'vitest';
import type { PluginManifest, RegisteredApp } from '@titan/types';
import { InMemoryPluginStore } from './store';
import { PluginRegistry } from './registry';
import { PermissionSystem } from './permissions';
import { SandboxRuntime } from './sandbox';
import {
  CircularDependencyError,
  DuplicatePluginError,
  MissingDependencyError,
  PluginLoadError,
} from './errors';
import { PluginLoader, type PluginCandidate, type PluginEntryModule } from './loader';

interface Fixture {
  loader: PluginLoader;
  events: Array<{ type: string; payload: Record<string, unknown> }>;
  apps: Map<string, { app: RegisteredApp; component: unknown }>;
  unregistered: Array<{ appId: string; entry: string }>;
}

function manifestOf(id: string, overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id,
    name: `Plugin ${id}`,
    version: '1.0.0',
    author: 'Titan Team',
    description: 'loader fixture',
    category: 'application',
    entry: 'src/main.tsx',
    icon: 'puzzle',
    permissions: [],
    dependencies: [],
    minTitanVersion: '0.2.0',
    ...overrides,
  };
}

function candidate(
  manifest: PluginManifest,
  module: Partial<PluginEntryModule> | null = { component: () => null },
): PluginCandidate {
  return {
    sourceId: 'bundled',
    manifest,
    loadEntry: async () => module,
  };
}

function fixture(): Fixture {
  const events: Fixture['events'] = [];
  const apps = new Map<string, { app: RegisteredApp; component: unknown }>();
  const unregistered: Fixture['unregistered'] = [];
  const loader = new PluginLoader({
    registry: new PluginRegistry(),
    permissions: new PermissionSystem(),
    store: new InMemoryPluginStore(),
    sandboxRuntime: new SandboxRuntime({
      factories: { shell: () => ({ getVersion: () => '0.4.0' }) },
      checkPermission: () => undefined,
    }),
    titanVersion: '0.4.0',
    host: {
      registerPluginApp: (app, component) => apps.set(app.id, { app, component }),
      unregisterPluginApp: (appId, entry) => {
        apps.delete(appId);
        unregistered.push({ appId, entry });
      },
      publish: (type, payload) => events.push({ type, payload }),
    },
  });
  return { loader, events, apps, unregistered };
}

describe('PluginLoader.install (003 section 22)', () => {
  it('validates, registers, grants permissions and persists', () => {
    const { loader, events } = fixture();
    const record = loader.install(candidate(manifestOf('titan.a')));
    expect(record.state).toBe('installed');
    expect(record.enabled).toBe(true);
    expect(loader.registry.has('titan.a')).toBe(true);
    expect(loader.permissions.grantsFor('titan.a')).toEqual([]);
    expect(events.map((event) => event.type)).toEqual(['PLUGIN_INSTALLED']);
  });

  it('rejects incompatible plugins and duplicates', () => {
    const { loader } = fixture();
    expect(() =>
      loader.install(candidate(manifestOf('titan.future', { minTitanVersion: '9.0.0' }))),
    ).toThrowError(PluginLoadError);
    loader.install(candidate(manifestOf('titan.a')));
    expect(() => loader.install(candidate(manifestOf('titan.a')))).toThrowError(
      DuplicatePluginError,
    );
  });

  it('records declared permissions as grants (install-time review policy)', () => {
    const { loader } = fixture();
    loader.install(
      candidate(manifestOf('titan.notes', { permissions: ['notes.read', 'notes.write'] })),
    );
    expect(loader.permissions.grantsFor('titan.notes')).toEqual(['notes.read', 'notes.write']);
  });
});

describe('PluginLoader.load / unload (003 sections 8, 9)', () => {
  it('drives installed -> loaded -> active and registers the app', async () => {
    const { loader, events, apps } = fixture();
    const hooks: string[] = [];
    loader.install(
      candidate(manifestOf('titan.hello'), {
        app: { name: 'Hello', description: 'demo app' },
        component: () => null,
        onLoad: () => {
          hooks.push('onLoad');
        },
        onActivate: () => {
          hooks.push('onActivate');
        },
      }),
    );
    const record = await loader.load('titan.hello');
    expect(record.state).toBe('active');
    expect(hooks).toEqual(['onLoad', 'onActivate']);
    expect(apps.get('titan.hello')?.app).toMatchObject({
      id: 'titan.hello',
      name: 'Hello',
      entry: 'plugin://titan.hello',
      category: 'application',
      openable: true,
    });
    expect(events.map((event) => event.type)).toEqual([
      'PLUGIN_INSTALLED',
      'PLUGIN_LOADED',
      'PLUGIN_ACTIVATED',
    ]);
    expect(loader.metrics('titan.hello')?.invocations).toBeGreaterThanOrEqual(2);
    expect(loader.isLoaded('titan.hello')).toBe(true);
  });

  it('runs plugin modules without an app through the same lifecycle', async () => {
    const { loader, apps } = fixture();
    loader.install(candidate(manifestOf('titan.agent', { category: 'agent' }), {}));
    const record = await loader.load('titan.agent');
    expect(record.state).toBe('active');
    expect(apps.size).toBe(0);
  });

  it('marks a plugin failed when onLoad throws; the shell keeps going', async () => {
    const { loader, events } = fixture();
    loader.install(
      candidate(manifestOf('titan.broken'), {
        component: () => null,
        onLoad: () => {
          throw new Error('boom in onLoad');
        },
      }),
    );
    await expect(loader.load('titan.broken')).rejects.toThrowError(/boom in onLoad/);
    expect(loader.registry.get('titan.broken')?.state).toBe('failed');
    expect(events.map((event) => event.type)).toEqual([
      'PLUGIN_INSTALLED',
      'PLUGIN_LOADED',
      'PLUGIN_FAILED',
    ]);
    // Recovery: unload clears the failed state, install + load works again.
    await loader.unload('titan.broken');
    loader.install(
      candidate(manifestOf('titan.broken'), { component: () => null, onLoad: () => undefined }),
    );
    const record = await loader.load('titan.broken');
    expect(record.state).toBe('active');
  });

  it('unload deactivates, disposes and unregisters the app', async () => {
    const { loader, events, apps, unregistered } = fixture();
    const hooks: string[] = [];
    loader.install(
      candidate(manifestOf('titan.hello'), {
        component: () => null,
        onDeactivate: () => {
          hooks.push('onDeactivate');
        },
        onUnload: () => {
          hooks.push('onUnload');
        },
      }),
    );
    await loader.load('titan.hello');
    await loader.unload('titan.hello');
    expect(hooks).toEqual(['onDeactivate', 'onUnload']);
    expect(loader.registry.get('titan.hello')?.state).toBe('unloaded');
    expect(loader.isLoaded('titan.hello')).toBe(false);
    expect(apps.size).toBe(0);
    expect(unregistered).toEqual([{ appId: 'titan.hello', entry: 'plugin://titan.hello' }]);
    expect(events.map((event) => event.type)).toEqual([
      'PLUGIN_INSTALLED',
      'PLUGIN_LOADED',
      'PLUGIN_ACTIVATED',
      'PLUGIN_UNLOADED',
    ]);
  });

  it('disable persists enabled=false and enable loads the plugin again', async () => {
    const { loader } = fixture();
    loader.install(candidate(manifestOf('titan.toggle'), { component: () => null }));
    await loader.load('titan.toggle');
    const disabled = await loader.disable('titan.toggle');
    expect(disabled.state).toBe('disabled');
    expect(disabled.enabled).toBe(false);
    expect(loader.isLoaded('titan.toggle')).toBe(false);
    const enabled = await loader.enable('titan.toggle');
    expect(enabled.state).toBe('active');
    expect(enabled.enabled).toBe(true);
  });

  it('uninstall removes the record, grants and persisted state', async () => {
    const { loader } = fixture();
    loader.install(
      candidate(manifestOf('titan.gone', { permissions: ['notes.read'] }), {
        component: () => null,
      }),
    );
    await loader.load('titan.gone');
    await loader.uninstall('titan.gone');
    expect(loader.registry.has('titan.gone')).toBe(false);
    expect(loader.permissions.grantsFor('titan.gone')).toEqual([]);
    // Fresh install works right after uninstall.
    const record = await (async () => {
      loader.install(candidate(manifestOf('titan.gone'), { component: () => null }));
      return loader.load('titan.gone');
    })();
    expect(record.state).toBe('active');
  });
});

describe('PluginLoader dependencies (003 section 24)', () => {
  it('loads dependencies before dependents', async () => {
    const { loader } = fixture();
    const order: string[] = [];
    const loaded: string[] = [];
    loader.install(
      candidate(manifestOf('titan.base'), {
        component: () => null,
        onLoad: () => {
          order.push('base');
        },
      }),
    );
    loader.install(
      candidate(
        manifestOf('titan.top', { dependencies: ['titan.base'] }),
        {
          component: () => null,
          onLoad: () => {
          order.push('top');
        },
        },
      ),
    );
    loaded.push((await loader.load('titan.top')).id);
    expect(order).toEqual(['base', 'top']);
    expect(loaded).toEqual(['titan.top']);
    expect(loader.registry.get('titan.base')?.state).toBe('active');
  });

  it('rejects missing dependencies', async () => {
    const { loader } = fixture();
    loader.install(candidate(manifestOf('titan.orphan', { dependencies: ['titan.ghost'] })));
    await expect(loader.load('titan.orphan')).rejects.toThrowError(MissingDependencyError);
    expect(loader.registry.get('titan.orphan')?.state).toBe('failed');
  });

  it('rejects circular dependencies', async () => {
    const { loader } = fixture();
    loader.install(candidate(manifestOf('titan.x', { dependencies: ['titan.y'] })));
    loader.install(candidate(manifestOf('titan.y', { dependencies: ['titan.x'] })));
    await expect(loader.load('titan.x')).rejects.toThrowError(CircularDependencyError);
  });
});

describe('entry module contract', () => {
  it('accepts default exports and rejects malformed modules', async () => {
    const { loader } = fixture();
    loader.install({
      sourceId: 'bundled',
      manifest: manifestOf('titan.default-export'),
      loadEntry: async () => ({ default: { component: () => null } }),
    });
    expect((await loader.load('titan.default-export')).state).toBe('active');

    const { loader: brokenLoader } = fixture();
    brokenLoader.install({
      sourceId: 'bundled',
      manifest: manifestOf('titan.bad-hooks'),
      loadEntry: async () => ({ onLoad: 'not-a-function' }),
    });
    await expect(brokenLoader.load('titan.bad-hooks')).rejects.toThrowError(PluginLoadError);
  });
});
