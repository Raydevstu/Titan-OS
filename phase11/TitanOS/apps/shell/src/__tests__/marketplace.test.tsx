import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getEventBus } from '@titan/core-event-bus';
import { TitanAPI } from '@titan/sdk';
import type { TitanEvent, TitanPackage } from '@titan/types';
import { MarketplaceView } from '../views/MarketplaceView';
import { registerSdkModules } from '../services/sdk-modules';
import { initPluginService, getPluginService } from '../services/plugin-service';
import { initMonitoringService } from '../services/monitoring-service';
import { initDashboardService, getDashboardService } from '../services/dashboard-service';
import { initAgentService, getAgentService } from '../services/agent-service';
import {
  initMarketplaceService,
  getMarketplaceService,
} from '../services/marketplace-service';
import { renderWithProviders, resetShellState } from '../test/harness';

/**
 * Phase 11 marketplace acceptance (016-MVP-Implementation-Roadmap:
 * Marketplace UI, Package Registry, Install Workflow, Updates, Ratings;
 * gate: Install External Extension). The jsdom runtime is Node-backed,
 * so the SQLite WASM engine opens and these tests run against the real
 * database, the real plugin loader, the real dashboard platform and
 * the real agent registry - installed packages perform real platform
 * work, never simulated output.
 */

async function startPlatform(): Promise<void> {
  await initPluginService();
  await initMonitoringService();
  await initDashboardService();
  await initAgentService();
  await initMarketplaceService();
}

/** A signed external .titanpkg envelope (theme package). */
async function externalThemePackage(): Promise<TitanPackage> {
  const { createSignedPackage } = await import('@titan/core-marketplace');
  return createSignedPackage({
    manifest: {
      id: 'titan.theme.midnight-amber',
      name: 'Midnight Amber',
      version: '1.0.0',
      author: 'External Publisher',
      description: 'Warm amber highlights on deep midnight surfaces.',
      category: 'theme',
      entry: '',
      icon: 'palette',
      permissions: [],
      dependencies: [],
      minTitanVersion: '0.2.0',
      maxTitanVersion: '2.0.0',
      tags: ['theme', 'amber'],
      publisher: 'External Publisher',
    },
    asset: { tokens: { '--primary': '38 92% 50%', '--ring': '38 92% 50%' } },
    documentation: 'An externally distributed theme package.',
  });
}

/** Capture bus events of one type for assertions. */
function captureEvents(...types: string[]): { events: TitanEvent[]; stop: () => void } {
  const events: TitanEvent[] = [];
  const handler = (event: TitanEvent): void => {
    if (types.includes(event.type)) events.push(event);
  };
  const bus = getEventBus();
  for (const type of types) bus.subscribe(type, handler);
  return {
    events,
    stop: () => {
      for (const type of types) bus.unsubscribe(type, handler);
    },
  };
}

beforeEach(async () => {
  await resetShellState();
  registerSdkModules(getEventBus());
});

describe('Phase 11 marketplace boot', () => {
  it('seeds the bundled registry catalog with all six categories', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    expect(service.persisted).toBe(true);

    const listings = service.popular();
    expect(listings.map((listing) => listing.packageId).sort()).toEqual([
      'titan.agent.research-pro',
      'titan.clock',
      'titan.connector.github',
      'titan.template.executive',
      'titan.theme.cyberpunk',
      'titan.theme.ocean-blue',
      'titan.units',
      'titan.widget.ram-gauge',
    ]);
    for (const category of ['application', 'widget', 'agent', 'theme', 'connector', 'template']) {
      expect(listings.some((listing) => listing.manifest.category === category)).toBe(true);
    }

    // The clock package carries its version history (014 section 21).
    const clock = service.listing('titan.clock')!;
    expect(clock.versions.map((version) => version.version)).toEqual(['1.0.0', '1.1.0']);
    expect(clock.trust).toBe('official');
  });

  it('searches and filters the registry (014 sections 10-11)', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;

    const ocean = await service.search({ text: 'ocean', categories: [], trusts: [] });
    expect(ocean.map((listing) => listing.packageId)).toEqual(['titan.theme.ocean-blue']);

    const themes = await service.search({
      text: '',
      categories: ['theme'],
      trusts: [],
    });
    expect(themes).toHaveLength(2);

    const officialThemes = await service.search({
      text: '',
      categories: ['theme'],
      trusts: ['official'],
    });
    expect(officialThemes).toHaveLength(2);

    const none = await service.search({ text: '', categories: [], trusts: ['community'] });
    expect(none).toHaveLength(0);
  });
});

describe('Phase 11 gate — Install External Extension', () => {
  it('imports, validates, installs and activates an external theme package', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    const pkg = await externalThemePackage();
    const captured = captureEvents('THEME_INSTALLED', 'PLUGIN_INSTALLED');

    const outcome = await service.importPackage(pkg);
    expect(outcome.ok).toBe(true);

    // The install record persisted with the external source.
    const install = await service.getInstalled('titan.theme.midnight-amber');
    expect(install).toMatchObject({
      packageId: 'titan.theme.midnight-amber',
      version: '1.0.0',
      source: 'external',
      category: 'theme',
    });

    // The theme tokens are applied live to the document root.
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('38 92% 50%');
    expect(document.documentElement.style.getPropertyValue('--ring')).toBe('38 92% 50%');

    // The Phase 11 event catalog fired (014 section 35).
    expect(captured.events.map((event) => event.type)).toContain('THEME_INSTALLED');
    captured.stop();

    // Removing the package deactivates the tokens and the record.
    const removed = await service.remove('titan.theme.midnight-amber');
    expect(removed.ok).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('');
    expect(await service.getInstalled('titan.theme.midnight-amber')).toBeNull();
  });

  it('rejects tampered external packages (signature verification)', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    const pkg = await externalThemePackage();
    const tampered = { ...pkg, manifest: { ...pkg.manifest, version: '9.9.9' } };

    const outcome = await service.importPackage(tampered);
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toContain('Security scanner rejected');
    expect(await service.getInstalled('titan.theme.midnight-amber')).toBeNull();
  });

  it('rejects unknown external permissions and incompatible windows', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    const pkg = await externalThemePackage();

    const unknownPermission = await service.importPackage({
      ...pkg,
      manifest: { ...pkg.manifest, permissions: ['kernel.exec' as never] },
    });
    expect(unknownPermission.ok).toBe(false);
    expect(unknownPermission.reason).toContain('validation');

    const incompatible = await service.importPackage({
      ...pkg,
      manifest: { ...pkg.manifest, minTitanVersion: '9.0.0' },
    });
    expect(incompatible.ok).toBe(false);
    expect(incompatible.reason).toContain('validation');
  });

  it('installs an application package through the real plugin loader', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    const pluginService = getPluginService()!;
    const captured = captureEvents('PLUGIN_INSTALLED');

    const outcome = await service.install('titan.clock', { version: '1.0.0' });
    expect(outcome.ok).toBe(true);

    // The app registered through the same registry every system app uses.
    const installed = pluginService.get('titan.clock');
    expect(installed?.state).toBe('active');
    expect(installed?.version).toBe('1.0.0');
    expect(captured.events).toHaveLength(1);
    captured.stop();

    // The install record pins the requested version.
    const record = await service.getInstalled('titan.clock');
    expect(record).toMatchObject({ packageId: 'titan.clock', version: '1.0.0' });

    // Removing uninstalls through the plugin loader.
    const removed = await service.remove('titan.clock');
    expect(removed.ok).toBe(true);
    expect(pluginService.get('titan.clock')).toBeUndefined();
  });

  it('activates agent, widget, template and connector packages through the platform', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    const agentService = getAgentService()!;
    const dashboardService = getDashboardService()!;

    // Agent package: registers into the Agent Registry (014 section 28).
    const agentInstall = await service.install('titan.agent.research-pro');
    expect(agentInstall.ok).toBe(true);
    expect(agentService.registry.has('titan.agent.research-pro')).toBe(true);

    // Widget package: registers + places on the active dashboard
    // (014 section 29).
    const widgetInstall = await service.install('titan.widget.ram-gauge');
    expect(widgetInstall.ok).toBe(true);
    expect(dashboardService.registry.get('marketplace.ram-gauge')).not.toBeNull();
    const active = await dashboardService.manager.active();
    const layout = await dashboardService.manager.getLayout(active!.id);
    expect(layout.widgets.some((widget) => widget.widgetType === 'marketplace.ram-gauge')).toBe(
      true,
    );

    // Template package: creates the Executive Overview dashboard
    // (014 section 32).
    const templateInstall = await service.install('titan.template.executive');
    expect(templateInstall.ok).toBe(true);
    const created = (await dashboardService.manager.list()).find(
      (dashboard) => dashboard.name === 'Executive Overview',
    );
    expect(created).toBeDefined();
    const createdLayout = await dashboardService.manager.getLayout(created!.id);
    expect(createdLayout.widgets).toHaveLength(3);

    // Connector package: registers its endpoint descriptor (validated
    // data; the scan rejected internal endpoints at install time).
    const connectorInstall = await service.install('titan.connector.github');
    expect(connectorInstall.ok).toBe(true);
  });

  it('updates and rolls back a package with the retained previous version', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    const captured = captureEvents('PLUGIN_UPDATED');

    // Install the older release, then update to the latest.
    await service.install('titan.clock', { version: '1.0.0' });
    let record = await service.getInstalled('titan.clock');
    expect(record?.version).toBe('1.0.0');

    const updates = await service.checkUpdates();
    const clockUpdate = updates.find((update) => update.packageId === 'titan.clock');
    expect(clockUpdate?.updateAvailable).toBe(true);
    expect(clockUpdate?.latestVersion).toBe('1.1.0');

    const updated = await service.update('titan.clock');
    expect(updated.ok).toBe(true);
    record = await service.getInstalled('titan.clock');
    expect(record).toMatchObject({ version: '1.1.0', previousVersion: '1.0.0' });
    expect(getPluginService()!.get('titan.clock')?.version).toBe('1.1.0');
    expect(captured.events).toHaveLength(1);
    captured.stop();

    // Rollback restores the retained previous version (014 section 37).
    const rolledBack = await service.rollback('titan.clock');
    expect(rolledBack.ok).toBe(true);
    record = await service.getInstalled('titan.clock');
    expect(record?.version).toBe('1.0.0');
    expect(getPluginService()!.get('titan.clock')?.version).toBe('1.0.0');
  });

  it('rates packages with stars and reviews, re-rating in place', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;

    expect((await service.rate('titan.clock', 5, 'Indispensable.')).ok).toBe(true);
    // Re-rating replaces the local-user rating in place (014 section 24).
    expect((await service.rate('titan.clock', 3, 'Fine after all.')).ok).toBe(true);
    const { ratings, summary } = await service.ratingsFor('titan.clock');
    expect(summary.count).toBe(1);
    expect(summary.average).toBe(3);
    expect(ratings[0]?.stars).toBe(3);

    expect((await service.rate('titan.units', 4, 'Solid converter.')).ok).toBe(true);
    const units = await service.ratingsFor('titan.units');
    expect(units.summary.average).toBe(4);

    await expect(service.rate('titan.clock', 6, 'too many')).resolves.toMatchObject({
      ok: false,
    });
  });

  it('publishes a package through the developer console and installs it', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    const captured = captureEvents('MARKETPLACE_PACKAGE_PUBLISHED');

    const published = await service.publish({
      manifest: {
        id: 'titan.theme.forest-green',
        name: 'Forest Green',
        version: '1.0.0',
        author: 'Local Developer',
        description: 'Calm forest greens for the shell.',
        category: 'theme',
        entry: '',
        icon: 'palette',
        permissions: [],
        dependencies: [],
        minTitanVersion: '0.2.0',
        maxTitanVersion: '2.0.0',
        tags: ['theme', 'green'],
        publisher: 'Local Developer',
      },
      asset: { tokens: { '--primary': '142 71% 45%' } },
      documentation: 'Locally published theme.',
    });
    expect(published.ok).toBe(true);
    expect(captured.events).toHaveLength(1);
    captured.stop();

    // The published package is installable from the registry.
    expect(service.listing('titan.theme.forest-green')?.trust).toBe('community');
    const installed = await service.install('titan.theme.forest-green');
    expect(installed.ok).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('142 71% 45%');

    // Publication blocks unsafe packages (014 section 23).
    const blocked = await service.publish({
      manifest: {
        id: 'titan.theme.bad-payload',
        name: 'Bad Payload',
        version: '1.0.0',
        author: 'Local Developer',
        description: 'Should never publish.',
        category: 'theme',
        entry: '',
        icon: 'palette',
        permissions: [],
        dependencies: [],
        minTitanVersion: '0.2.0',
        maxTitanVersion: '2.0.0',
        tags: [],
        publisher: 'Local Developer',
      },
      asset: { tokens: { '--primary': 'red; background: url(https://evil.example)' } },
      documentation: 'Evil docs calling eval("code").',
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toContain('Publication blocked');
  });
});

describe('MarketplaceView UI', () => {
  it('browses, searches, filters and opens the detail dialog', async () => {
    await startPlatform();
    renderWithProviders(<MarketplaceView />);

    const view = await screen.findByTestId('marketplace-view');
    expect(view).toBeDefined();

    // All eight catalog packages render as cards.
    await waitFor(() => {
      expect(screen.getByTestId('marketplace-results-count').textContent).toContain(
        '8 packages',
      );
    });
    expect(screen.getByTestId('marketplace-card-titan.clock')).toBeDefined();

    // Search narrows to the ocean theme (014 section 10).
    fireEvent.change(screen.getByTestId('marketplace-search'), {
      target: { value: 'ocean' },
    });
    await waitFor(() => {
      expect(screen.getByTestId('marketplace-results-count').textContent).toContain(
        '1 package',
      );
    });
    expect(screen.getByTestId('marketplace-card-titan.theme.ocean-blue')).toBeDefined();

    // The detail dialog shows versions, permissions and the rate form.
    fireEvent.click(screen.getByTestId('marketplace-open-titan.theme.ocean-blue'));
    const detail = await screen.findByTestId('marketplace-detail-titan.theme.ocean-blue');
    expect(within(detail as HTMLElement).getByText(/Permissions/)).toBeDefined();
    expect(within(detail as HTMLElement).getByText('Versions (014 section 21)')).toBeDefined();
  });

  it('installs a package through the permission review dialog', async () => {
    await startPlatform();
    renderWithProviders(<MarketplaceView />);

    // Open the connector package detail (it requests network.http).
    fireEvent.click(await screen.findByTestId('marketplace-open-titan.connector.github'));
    await screen.findByTestId('marketplace-detail-titan.connector.github');

    // The permission review dialog appears (014 section 19).
    fireEvent.click(screen.getByTestId('marketplace-detail-install'));
    const approval = await screen.findByTestId('marketplace-permission-dialog');
    expect(within(approval as HTMLElement).getByText('network.http')).toBeDefined();

    // Declining installs nothing.
    fireEvent.click(within(approval as HTMLElement).getByTestId('marketplace-approve-decline'));
    await waitFor(() => {
      expect(screen.queryByTestId('marketplace-permission-dialog')).toBeNull();
    });
    const service = getMarketplaceService()!;
    expect(await service.getInstalled('titan.connector.github')).toBeNull();

    // Approving installs and activates the package.
    fireEvent.click(screen.getByTestId('marketplace-detail-install'));
    const secondApproval = await screen.findByTestId('marketplace-permission-dialog');
    fireEvent.click(
      within(secondApproval as HTMLElement).getByTestId('marketplace-approve-accept'),
    );
    await waitFor(async () => {
      expect(await service.getInstalled('titan.connector.github')).not.toBeNull();
    });
    expect(
      (await screen.findByTestId('marketplace-notice')).textContent,
    ).toContain('installed and activated');
  });

  it('shows installed packages with updates and rollback controls', async () => {
    await startPlatform();
    const service = getMarketplaceService()!;
    await service.install('titan.clock', { version: '1.0.0' });

    renderWithProviders(<MarketplaceView />);
    fireEvent.click(await screen.findByTestId('marketplace-tab-installed'));

    const card = await screen.findByTestId('marketplace-install-titan.clock');
    expect(within(card as HTMLElement).getByText(/v1.0.0/)).toBeDefined();
    const badge = await within(card as HTMLElement).findByTestId(
      'marketplace-update-badge-titan.clock',
    );
    expect(badge.textContent).toContain('v1.1.0 available');

    fireEvent.click(
      await within(card as HTMLElement).findByTestId('marketplace-update-titan.clock'),
    );
    await waitFor(async () => {
      const record = await service.getInstalled('titan.clock');
      expect(record?.version).toBe('1.1.0');
    });

    // Rollback restores v1.0.0 (014 section 37).
    fireEvent.click(
      await within(card as HTMLElement).findByTestId('marketplace-rollback-titan.clock'),
    );
    await waitFor(async () => {
      const record = await service.getInstalled('titan.clock');
      expect(record?.version).toBe('1.0.0');
    });
  });

  it('imports an external .titanpkg file through the import control (the gate)', async () => {
    await startPlatform();
    const pkg = await externalThemePackage();
    renderWithProviders(<MarketplaceView />);

    // The hidden file input receives the .titanpkg JSON directly.
    const input = screen.getByTestId('marketplace-import-input') as HTMLInputElement;
    const file = new File([JSON.stringify(pkg)], 'midnight-amber.titanpkg', {
      type: 'application/json',
    });
    // jsdom does not implement File.text() reliably on all versions.
    Object.defineProperty(file, 'text', {
      value: () => Promise.resolve(JSON.stringify(pkg)),
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByTestId('marketplace-notice').textContent).toContain(
        'External package imported and activated',
      );
    });

    const service = getMarketplaceService()!;
    const install = await service.getInstalled('titan.theme.midnight-amber');
    expect(install?.source).toBe('external');
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('38 92% 50%');
  });

  it('publishes through the developer console form', async () => {
    await startPlatform();
    renderWithProviders(<MarketplaceView />);
    fireEvent.click(await screen.findByTestId('marketplace-tab-console'));

    const consolePanel = await screen.findByTestId('marketplace-console');
    fireEvent.change(within(consolePanel as HTMLElement).getByTestId('console-id'), {
      target: { value: 'titan.theme.test-publish' },
    });
    fireEvent.click(within(consolePanel as HTMLElement).getByTestId('console-publish'));

    await waitFor(() => {
      expect(screen.getByTestId('marketplace-notice').textContent).toContain(
        'Package published',
      );
    });
    const service = getMarketplaceService()!;
    expect(service.listing('titan.theme.test-publish')).not.toBeNull();
  });
});

describe('TitanAPI.marketplace (014 section 34)', () => {
  it('exposes search / install / remove / rate / publish over the module registry', async () => {
    await startPlatform();

    const results = await TitanAPI.marketplace.search({
      text: 'clock',
      categories: [],
      trusts: [],
    });
    expect(results.map((listing) => listing.packageId)).toEqual(['titan.clock']);

    const installed = await TitanAPI.marketplace.install('titan.units');
    expect(installed.ok).toBe(true);
    expect(await TitanAPI.marketplace.getInstalled('titan.units')).not.toBeNull();

    expect((await TitanAPI.marketplace.rate('titan.units', 5, 'great')).ok).toBe(true);
    expect((await TitanAPI.marketplace.ratings('titan.units')).summary.average).toBe(5);

    const removed = await TitanAPI.marketplace.remove('titan.units');
    expect(removed.ok).toBe(true);
    expect(await TitanAPI.marketplace.getInstalled('titan.units')).toBeNull();
  });

  it('throws a descriptive error before the platform boots', async () => {
    await expect(TitanAPI.marketplace.popular()).rejects.toThrow(
      /marketplace/i,
    );
  });
});

// Silence jsdom "not implemented" noise from window.matchMedia.
vi.stubGlobal('matchMedia', {
  matches: true,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
});

// Keep act warnings from ECharts resize observers quiet in jsdom.
beforeEach(() => {
  window.ResizeObserver =
    window.ResizeObserver ||
    (class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver);
});
