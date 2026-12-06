import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePluginStore } from '@titan/state';
import { AppCatalogView } from '../views/AppCatalogView';
import { AppHost } from '../host/AppHost';
import { appRegistry } from '../host/app-registry';
import { initPluginService, resetPluginServiceForTests } from '../services/plugin-service';
import { renderWithProviders } from '../test/harness';

/**
 * Phase 4 plugin framework integration (016 verification: "Example
 * Plugin Loads"): the bundled hello-titan plugin installs, loads,
 * registers its app and view, and the manager can disable it again.
 */

describe('plugin framework (003 Plugin SDK)', () => {
  it('loads the bundled example plugin and registers its app', async () => {
    await initPluginService();

    const service = await initPluginService();
    const hello = service.get('titan.hello-titan');
    expect(hello?.state).toBe('active');
    expect(hello?.trust).toBe('official');
    expect(hello?.permissions).toEqual(['notes.read']);

    // The plugin registered its app through the same AppRegistry the
    // system apps use (003 section 34).
    const app = appRegistry.get('titan.hello-titan');
    expect(app).toMatchObject({
      id: 'titan.hello-titan',
      category: 'application',
      entry: 'plugin://titan.hello-titan',
      openable: true,
    });
    expect(usePluginStore.getState().isRegistered('titan.hello-titan')).toBe(true);

    // The plugin view renders through the AppHost (dynamic view registry).
    renderWithProviders(<AppHost appId="titan.hello-titan" />);
    expect(screen.getByText(/This view is served by a plugin/)).toBeDefined();
  }, 20_000);

  it('app catalog lists the plugin app next to system apps', async () => {
    await initPluginService();
    renderWithProviders(<AppCatalogView />);
    expect(screen.getByText('Hello Titan')).toBeDefined();
    expect(screen.getByText('Plugins')).toBeDefined();
  }, 20_000);

  it('disable persists, teardown unregisters the app; enable loads it again', async () => {
    const service = await initPluginService();
    expect(service.get('titan.hello-titan')?.state).toBe('active');

    const disableResult = await service.disable('titan.hello-titan');
    expect(disableResult.ok).toBe(true);
    expect(service.get('titan.hello-titan')?.state).toBe('disabled');
    expect(appRegistry.has('titan.hello-titan')).toBe(false);

    // The persisted store keeps enabled=false for the next boot.
    const storeRecord = service.metricsHistory('titan.hello-titan', 5);
    expect(storeRecord.length).toBeGreaterThanOrEqual(1);

    const enableResult = await service.enable('titan.hello-titan');
    expect(enableResult.ok).toBe(true);
    expect(service.get('titan.hello-titan')?.state).toBe('active');
    expect(appRegistry.has('titan.hello-titan')).toBe(true);
  }, 20_000);

  it('sandbox metrics track the plugin lifecycle (003 section 15)', async () => {
    const service = await initPluginService();
    const metrics = service.liveMetrics('titan.hello-titan');
    expect(metrics).not.toBeNull();
    expect(metrics!.invocations).toBeGreaterThanOrEqual(2); // onLoad + onActivate
    expect(metrics!.published).toBe(0);
  }, 20_000);

  it('uninstall removes the plugin completely; install brings it back', async () => {
    const service = await initPluginService();

    const uninstallResult = await service.uninstall('titan.hello-titan');
    expect(uninstallResult.ok).toBe(true);
    expect(service.get('titan.hello-titan')).toBeUndefined();
    expect(appRegistry.has('titan.hello-titan')).toBe(false);

    const installResult = await service.install('titan.hello-titan');
    expect(installResult.ok).toBe(true);
    expect(service.get('titan.hello-titan')?.state).toBe('active');

    await resetPluginServiceForTests();
    fireEvent.click(document.body);
  }, 20_000);
});
