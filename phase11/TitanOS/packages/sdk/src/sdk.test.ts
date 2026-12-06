import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '@titan/events';
import type { RegisteredApp } from '@titan/types';
import {
  createEventsModule,
  createLoggingModule,
  createTitanAPI,
  installTitanAPIGlobal,
  ModuleRegistry,
  TitanModuleUnavailableError,
} from './index';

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

function buildRegistry() {
  const registry = new ModuleRegistry();
  const bus = new EventBus();
  registry.register(
    'events',
    createEventsModule(bus),
  );
  registry.register('plugins', {
    listApps: () => [app],
    getApp: (id: string) => (id === app.id ? app : undefined),
    isAppOpen: () => false,
  });
  return { registry, bus };
}

describe('@titan/sdk', () => {
  let registry: ModuleRegistry;
  let bus: EventBus;

  beforeEach(() => {
    ({ registry, bus } = buildRegistry());
  });

  it('resolves registered modules lazily', () => {
    const api = createTitanAPI(registry);
    expect(api.plugins.listApps()).toEqual([app]);
    expect(api.plugins.getApp('titan.welcome')).toBeDefined();
    expect(api.plugins.getApp('missing')).toBeUndefined();
  });

  it('events module proxies the bound bus', () => {
    const api = createTitanAPI(registry);
    const seen: string[] = [];
    api.events.subscribe('NOTE_CREATED', (event) => seen.push(event.type));
    api.events.publish('NOTE_CREATED', { id: 'n1' }, { source: 'test' });
    expect(seen).toEqual(['NOTE_CREATED']);
    expect(api.events.replay(1)[0]?.type).toBe('NOTE_CREATED');

    const all = vi.fn();
    const off = api.events.subscribeAll(all);
    bus.publish('TASK_CREATED', {});
    expect(all).toHaveBeenCalledTimes(1);
    off();
    bus.publish('TASK_CREATED', {});
    expect(all).toHaveBeenCalledTimes(1);
  });

  it('throws TitanModuleUnavailableError with phase info for future modules', () => {
    const api = createTitanAPI(registry);
    expect(() => api.notifications).toThrow(TitanModuleUnavailableError);
    try {
      // projects shipped in Phase 9; ai is the next scheduled module.
      registry.require('ai');
    } catch (error) {
      expect((error as TitanModuleUnavailableError).scheduledPhase).toBe(10);
      expect((error as TitanModuleUnavailableError).message).toContain('Phase 10');
    }
  });

  it('rejects duplicate module registration', () => {
    expect(() => registry.register('events', createEventsModule(new EventBus()))).toThrow(
      /already registered/,
    );
  });

  it('logging module delegates to its shim', () => {
    const shim = {
      setLevel: vi.fn(),
      getLevel: () => 'debug' as const,
      recent: () => [],
    };
    const logging = createLoggingModule(shim);
    logging.setLevel('debug');
    expect(logging.getLevel()).toBe('debug');
    expect(logging.recent(5)).toEqual([]);
  });

  it('installs TitanAPI on a global scope', () => {
    const api = installTitanAPIGlobal();
    const scope = globalThis as Record<string, unknown>;
    expect(scope.TitanAPI).toBe(api);
    expect(Object.keys(scope.TitanAPI as object)).toContain('events');
  });
});
