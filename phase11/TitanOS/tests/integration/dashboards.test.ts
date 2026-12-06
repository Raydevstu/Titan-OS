import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DashboardRepository,
  DatabaseClient,
  MIGRATIONS,
  SqliteDashboardStore,
  StaticKeyProvider,
} from '@titan/infrastructure-database';
import { NodeSqliteDriver } from '@titan/infrastructure-database/node';
import {
  DashboardManager,
  WidgetRegistry,
} from '@titan/core-dashboard-engine';

/**
 * Phase 6 integration acceptance (016-MVP-Implementation-Roadmap):
 * the DashboardManager persists through the SqliteDashboardStore swap
 * point into the dashboards / dashboard_widgets tables (migration
 * 0005), and the layout survives a restart - the "Layout Saved"
 * acceptance on a real database file.
 */

const TEST_KEY = new Uint8Array(32).fill(53);
let workDir: string;

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titanos-phase6-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

async function openClient(tag: string): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: join(workDir, `titanos-${tag}.db`) }),
    migrations: MIGRATIONS,
    databaseName: `titanos-${tag}`,
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
}

function createRegistry(): WidgetRegistry {
  const registry = new WidgetRegistry();
  registry.register({
    type: 'metrics.cpu',
    title: 'CPU Usage',
    description: 'Live CPU utilization',
    category: 'metrics',
    icon: 'cpu',
    dataSources: ['monitoring'],
    defaultSize: { w: 6, h: 2 },
    defaultRefresh: 'realtime',
  });
  registry.register({
    type: 'metrics.ram',
    title: 'RAM Usage',
    description: 'Live memory utilization',
    category: 'metrics',
    icon: 'memory-stick',
    dataSources: ['monitoring'],
    defaultSize: { w: 6, h: 2 },
    defaultRefresh: 'realtime',
  });
  registry.register({
    type: 'metrics.disk',
    title: 'Disk Usage',
    description: 'Volume utilization',
    category: 'metrics',
    icon: 'hard-drive',
    dataSources: ['monitoring'],
    defaultSize: { w: 12, h: 2 },
    defaultRefresh: 'realtime',
  });
  return registry;
}

function createManager(client: DatabaseClient): DashboardManager {
  const repository = new DashboardRepository(client, { record: () => undefined });
  const store = new SqliteDashboardStore(repository);
  return new DashboardManager({
    store,
    registry: createRegistry(),
    idFactory: (prefix) => `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e9).toString(36)}`,
  });
}

describe('Phase 6 dashboard persistence integration', () => {
  it('applies the template into dashboards + dashboard_widgets and round-trips the layout', async () => {
    const client = await openClient('template');
    const manager = createManager(client);

    const dashboard = await manager.applyTemplate('system-operations');
    expect(dashboard.widgetCount).toBe(3);

    const repository = new DashboardRepository(client, { record: () => undefined });
    const widgets = await repository.listWidgets(dashboard.id);
    expect(widgets.map((widget) => widget.widgetType)).toEqual([
      'metrics.cpu',
      'metrics.ram',
      'metrics.disk',
    ]);

    // Layout document persisted with the 12-column grid arrangement.
    const layout = await manager.getLayout(dashboard.id);
    expect(layout.version).toBe(1);
    expect(layout.columns).toBe(12);
    expect(layout.widgets[2]?.size).toEqual({ w: 12, h: 2 });
    expect(layout.widgets.map((widget) => widget.refreshPolicy)).toEqual([
      'realtime',
      'realtime',
      'realtime',
    ]);
    await client.close();
  }, 10_000);

  it('keeps dashboards and widget layout across a restart (016: Layout Saved)', async () => {
    const first = await openClient('restart');
    const manager = createManager(first);
    const dashboard = await manager.ensureDefault();

    // The user narrows the disk widget and switches CPU to manual.
    const layout = await manager.getLayout(dashboard.id);
    const disk = layout.widgets.find((widget) => widget.widgetType === 'metrics.disk')!;
    const cpu = layout.widgets.find((widget) => widget.widgetType === 'metrics.cpu')!;
    await manager.updateWidget(dashboard.id, disk.id, { size: { w: 6, h: 2 } });
    await manager.updateWidget(dashboard.id, cpu.id, { refreshPolicy: 'manual' });
    await first.close();

    // Restart: fresh client on the same file.
    const second = await openClient('restart');
    expect(second.migrationsAppliedAtOpen).toHaveLength(0);
    const restored = createManager(second);
    const dashboards = await restored.list();
    expect(dashboards).toHaveLength(1);
    expect(dashboards[0]?.name).toBe('System Operations');
    expect(dashboards[0]?.widgetCount).toBe(3);

    const restoredLayout = await restored.getLayout(dashboards[0]!.id);
    expect(restoredLayout.widgets.find((widget) => widget.id === disk.id)?.size).toEqual({
      w: 6,
      h: 2,
    });
    expect(restoredLayout.widgets.find((widget) => widget.id === cpu.id)?.refreshPolicy).toBe(
      'manual',
    );
    await second.close();
  }, 10_000);

  it('ensureDefault does not duplicate the dashboard across restarts', async () => {
    const first = await openClient('idempotent');
    await (await createManager(first)).ensureDefault();
    await first.close();

    const second = await openClient('idempotent');
    const manager = createManager(second);
    await manager.ensureDefault();
    await manager.ensureDefault();
    expect((await manager.list()).filter((entry) => entry.name === 'System Operations')).toHaveLength(1);
    await second.close();
  }, 10_000);

  it('exports the persisted dashboard as a JSON document', async () => {
    const client = await openClient('export');
    const manager = createManager(client);
    const dashboard = await manager.ensureDefault();

    const exported = await manager.exportDashboard(dashboard.id);
    expect(exported).not.toBeNull();
    const parsed = JSON.parse(exported!) as {
      dashboard: { id: string; name: string };
      widgets: Array<{ widgetType: string; refreshPolicy: string }>;
    };
    expect(parsed.dashboard.id).toBe(dashboard.id);
    expect(parsed.widgets).toHaveLength(3);
    expect(parsed.widgets.every((widget) => widget.refreshPolicy === 'realtime')).toBe(true);
    await client.close();
  }, 10_000);

  it('deleting a dashboard cascades its widget rows (migration 0005 FK)', async () => {
    const client = await openClient('delete');
    const manager = createManager(client);
    const dashboard = await manager.ensureDefault();
    const repository = new DashboardRepository(client, { record: () => undefined });
    expect((await repository.listWidgets(dashboard.id)).length).toBe(3);

    expect(await manager.deleteDashboard(dashboard.id)).toBe(true);
    expect((await repository.listWidgets(dashboard.id)).length).toBe(0);
    expect(await manager.list()).toHaveLength(0);
    await client.close();
  }, 10_000);
});
