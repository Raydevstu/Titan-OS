import { describe, expect, it } from 'vitest';
import type { WidgetDescriptor } from '@titan/types';
import { DashboardManager } from './manager';
import { WidgetRegistry } from './registry';
import { InMemoryDashboardStore } from './store';
import {
  DashboardNotFoundError,
  TemplateNotFoundError,
  WidgetTypeNotRegisteredError,
} from './errors';

/** Deterministic id factory (the shell injects UUID v7 in production). */
let idCounter = 0;
function createTestId(prefix: 'dashboard' | 'widget'): string {
  idCounter += 1;
  return `${prefix}-test-${idCounter}`;
}

function cpuDescriptor(): WidgetDescriptor {
  return {
    type: 'metrics.cpu',
    title: 'CPU Usage',
    description: 'Live CPU utilization',
    category: 'metrics',
    icon: 'cpu',
    dataSources: ['monitoring'],
    defaultSize: { w: 6, h: 2 },
    defaultRefresh: 'realtime',
  };
}

function ramDescriptor(): WidgetDescriptor {
  return {
    type: 'metrics.ram',
    title: 'RAM Usage',
    description: 'Live memory utilization',
    category: 'metrics',
    icon: 'memory',
    dataSources: ['monitoring'],
    defaultSize: { w: 6, h: 2 },
    defaultRefresh: 'realtime',
  };
}

function diskDescriptor(): WidgetDescriptor {
  return {
    type: 'metrics.disk',
    title: 'Disk Usage',
    description: 'Volume utilization',
    category: 'metrics',
    icon: 'hard-drive',
    dataSources: ['monitoring'],
    defaultSize: { w: 12, h: 2 },
    defaultRefresh: 'realtime',
  };
}

function createManager() {
  const registry = new WidgetRegistry();
  registry.register(cpuDescriptor());
  registry.register(ramDescriptor());
  registry.register(diskDescriptor());
  const events: Array<{ type: string; payload: unknown }> = [];
  const manager = new DashboardManager({
    store: new InMemoryDashboardStore(),
    registry,
    idFactory: (prefix) => createTestId(prefix),
    onEvent: (type, payload) => events.push({ type, payload }),
  });
  return { manager, registry, events };
}

describe('DashboardManager (011 sections 6, 20-23, 30-32)', () => {
  it('applies the System Operations template: dashboard + placed widgets + layout', async () => {
    const { manager, events } = createManager();
    const dashboard = await manager.applyTemplate('system-operations');

    expect(dashboard.name).toBe('System Operations');
    expect(dashboard.widgetCount).toBe(3);

    const layout = await manager.getLayout(dashboard.id);
    expect(layout.version).toBe(1);
    expect(layout.columns).toBe(12);
    const types = layout.widgets.map((widget) => widget.widgetType);
    expect(types).toEqual(['metrics.cpu', 'metrics.ram', 'metrics.disk']);
    // CPU and RAM share rows 0-1 (6+6 columns, h=2); Disk spans rows 2-3.
    expect(layout.widgets[0]?.position).toEqual({ x: 0, y: 0 });
    expect(layout.widgets[1]?.position).toEqual({ x: 6, y: 0 });
    expect(layout.widgets[2]?.position).toEqual({ x: 0, y: 2 });
    expect(layout.widgets[2]?.size).toEqual({ w: 12, h: 2 });

    const emitted = events.map((event) => event.type);
    expect(emitted).toContain('DASHBOARD_CREATED');
    expect(events.filter((event) => event.type === 'WIDGET_CREATED')).toHaveLength(3);
    expect(emitted).toContain('LAYOUT_CHANGED');
  });

  it('ensureDefault is idempotent across restarts', async () => {
    const { manager } = createManager();
    const first = await manager.ensureDefault();
    const again = await manager.ensureDefault();
    const list = await manager.list();
    expect(list).toHaveLength(1);
    expect(again.id).toBe(first.id);
  });

  it('adds, updates, resizes and removes widgets through the layout engine', async () => {
    const { manager } = createManager();
    const dashboard = await manager.createDashboard('Custom', 'my board');
    expect(dashboard.widgetCount).toBe(0);

    const cpu = await manager.addWidget(dashboard.id, 'metrics.cpu');
    expect(cpu.position).toEqual({ x: 0, y: 0 });
    const ram = await manager.addWidget(dashboard.id, 'metrics.ram', {
      size: { w: 6, h: 2 },
      refreshPolicy: '5s',
      config: { note: 'heap' },
    });
    expect(ram.position).toEqual({ x: 6, y: 0 });

    // Unregistered types fail closed.
    await expect(manager.addWidget(dashboard.id, 'metrics.gpu')).rejects.toThrow(
      WidgetTypeNotRegisteredError,
    );

    // Resize CPU to full width: it collides with RAM and re-places below.
    const resized = await manager.updateWidget(dashboard.id, cpu.id, { size: { w: 12, h: 2 } });
    expect(resized?.size).toEqual({ w: 12, h: 2 });
    const layout = await manager.getLayout(dashboard.id);
    expect(layout.widgets.find((widget) => widget.id === cpu.id)?.position).toEqual({ x: 0, y: 2 });
    expect(layout.widgets.find((widget) => widget.id === ram.id)?.position).toEqual({ x: 6, y: 0 });

    // Shrink CPU back, then swap the two same-sized widgets (drag-and-drop).
    await manager.updateWidget(dashboard.id, cpu.id, { size: { w: 6, h: 2 } });
    await manager.updateWidget(dashboard.id, cpu.id, { targetId: ram.id });
    const swapped = await manager.getLayout(dashboard.id);
    expect(swapped.widgets.find((widget) => widget.id === cpu.id)?.position).toEqual({ x: 6, y: 0 });
    expect(swapped.widgets.find((widget) => widget.id === ram.id)?.position).toEqual({ x: 0, y: 2 });

    // Change the refresh policy; it persists into the layout document.
    await manager.updateWidget(dashboard.id, ram.id, { refreshPolicy: 'manual' });
    const policies = (await manager.getLayout(dashboard.id)).widgets.map(
      (widget) => widget.refreshPolicy,
    );
    expect(policies).toContain('manual');

    // Unknown widgets fail with the typed error.
    await expect(
      manager.updateWidget(dashboard.id, 'widget_missing', { refreshPolicy: 'manual' }),
    ).rejects.toThrow();

    expect(await manager.removeWidget(dashboard.id, cpu.id)).toBe(true);
    expect(await manager.removeWidget(dashboard.id, cpu.id)).toBe(false);
    expect((await manager.get(dashboard.id))?.widgetCount).toBe(1);
  });

  it('exports a JSON document with the dashboard and its widgets', async () => {
    const { manager, events } = createManager();
    const dashboard = await manager.ensureDefault();
    const exported = await manager.exportDashboard(dashboard.id);
    expect(exported).not.toBeNull();
    const parsed = JSON.parse(exported!) as {
      dashboard: { id: string; name: string };
      widgets: unknown[];
    };
    expect(parsed.dashboard.id).toBe(dashboard.id);
    expect(parsed.widgets).toHaveLength(3);
    expect(events.at(-1)?.type).toBe('DASHBOARD_EXPORTED');

    expect(await manager.exportDashboard('dashboard_none')).toBeNull();
  });

  it('selects the active dashboard and falls back to the newest', async () => {
    const { manager } = createManager();
    const first = await manager.ensureDefault();
    const second = await manager.createDashboard('Second');
    expect((await manager.active())?.id).toBe(second.id);

    const selected = await manager.setActive(first.id);
    expect(selected?.id).toBe(first.id);
    expect((await manager.active())?.id).toBe(first.id);
    expect(await manager.setActive('dashboard_none')).toBeNull();
  });

  it('renames and deletes dashboards', async () => {
    const { manager, events } = createManager();
    const dashboard = await manager.ensureDefault();

    const renamed = await manager.renameDashboard(dashboard.id, { name: 'Ops' });
    expect(renamed?.name).toBe('Ops');

    expect(await manager.deleteDashboard(dashboard.id)).toBe(true);
    expect(await manager.deleteDashboard(dashboard.id)).toBe(false);
    expect(await manager.list()).toHaveLength(0);
    const types = events.map((event) => event.type);
    expect(types).toContain('DASHBOARD_UPDATED');
  });

  it('rejects unknown templates and missing dashboards', async () => {
    const { manager } = createManager();
    await expect(manager.applyTemplate('nope')).rejects.toThrow(TemplateNotFoundError);
    await expect(manager.addWidget('dashboard_none', 'metrics.cpu')).rejects.toThrow(
      DashboardNotFoundError,
    );
  });
});
