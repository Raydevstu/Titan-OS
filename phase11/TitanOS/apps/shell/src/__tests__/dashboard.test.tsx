import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getEventBus } from '@titan/core-event-bus';
import { registerSdkModules } from '../services/sdk-modules';
import { TitanAPI } from '@titan/sdk';
import {
  getDashboardService,
  initDashboardService,
  resetDashboardServiceForTests,
} from '../services/dashboard-service';
import { useDashboardStore } from '../stores/dashboard-store';
import { useMonitoringStore } from '../stores/monitoring-store';
import { DashboardView } from '../views/DashboardView';
import { renderWithProviders } from '../test/harness';

/**
 * Phase 6 dashboard platform acceptance (016 Phase 6): Widgets Render,
 * Widgets Refresh, Layout Saved - proven against the real widget
 * runtime, manager (in-memory store fallback, no database in jsdom),
 * monitoring stream and the rendered Dashboard app.
 */

async function startPlatform(): Promise<void> {
  await initDashboardService();
  // Sync the store the way the boot sequence does.
  const service = getDashboardService()!;
  await useDashboardStore.getState().refreshFromManager(service.manager, null);
}

describe('dashboard platform (011 spec)', () => {
  it('boots the System Operations dashboard with the CPU/RAM/Disk widgets', async () => {
    await startPlatform();
    const service = getDashboardService()!;

    // The SQLite WASM engine opens in the Node-backed jsdom runtime, so
    // dashboards persist to the real database here too.
    expect(service.persisted).toBe(true);
    expect(service.registry.list().map((descriptor) => descriptor.type)).toEqual([
      'metrics.cpu',
      'metrics.ram',
      'metrics.disk',
    ]);

    const store = useDashboardStore.getState();
    expect(store.dashboards).toHaveLength(1);
    expect(store.dashboards[0]?.name).toBe('System Operations');
    expect(store.dashboards[0]?.widgetCount).toBe(3);
    expect(store.widgets.map((widget) => widget.widgetType)).toEqual([
      'metrics.cpu',
      'metrics.ram',
      'metrics.disk',
    ]);
    expect(store.widgets.every((widget) => widget.state === 'active')).toBe(true);
  });

  it('renders the widgets (016 acceptance: Widgets Render)', async () => {
    await startPlatform();
    renderWithProviders(<DashboardView />);

    expect(screen.getByTestId('dashboard-view')).toBeDefined();
    expect(screen.getByTestId('dashboard-name').textContent).toContain('System Operations');
    expect(screen.getByTestId('dashboard-widget-metrics.cpu')).toBeDefined();
    expect(screen.getByTestId('dashboard-widget-metrics.ram')).toBeDefined();
    expect(screen.getByTestId('dashboard-widget-metrics.disk')).toBeDefined();
    // The widget bodies pull live values from the monitoring store.
    expect(screen.getByTestId('widget-value-metrics.cpu')).toBeDefined();
  });

  it('refreshes realtime widgets from the monitoring stream (016 acceptance: Widgets Refresh)', async () => {
    await startPlatform();
    renderWithProviders(<DashboardView />);

    const cpuId = useDashboardStore.getState().widgets.find(
      (widget) => widget.widgetType === 'metrics.cpu',
    )!.id;
    const before = useDashboardStore.getState().widgets.find(
      (widget) => widget.id === cpuId,
    )!.refreshCount;

    // A monitoring data event ticks every realtime widget (011 section 26).
    getEventBus().publish('CPU_UPDATED', { cpuUsage: 12 }, { source: 'test' });

    await waitFor(() => {
      const after = useDashboardStore.getState().widgets.find(
        (widget) => widget.id === cpuId,
      )!.refreshCount;
      expect(after).toBeGreaterThan(before);
    });

    // The manual refresh button force-ticks a widget (011 section 27).
    const manual = useDashboardStore.getState().widgets.find(
      (widget) => widget.widgetType === 'metrics.disk',
    )!;
    const manualBefore = manual.refreshCount;
    fireEvent.click(screen.getByTestId(`widget-refresh-${manual.id}`));
    expect(
      useDashboardStore.getState().widgets.find((widget) => widget.id === manual.id)!
        .refreshCount,
    ).toBeGreaterThan(manualBefore);
  });

  it('respects the manual refresh policy: no ticks from the stream', async () => {
    await startPlatform();
    const service = getDashboardService()!;
    const store = useDashboardStore.getState();
    const disk = store.widgets.find((widget) => widget.widgetType === 'metrics.disk')!;

    await store.updateWidget(service.manager, service.runtime, disk.id, {
      refreshPolicy: 'manual',
    });
    const manualWidget = useDashboardStore.getState().widgets.find(
      (widget) => widget.widgetType === 'metrics.disk',
    )!;
    expect(manualWidget.refreshPolicy).toBe('manual');

    getEventBus().publish('CPU_UPDATED', { cpuUsage: 50 }, { source: 'test' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    // The realtime widgets ticked; the manual one did not.
    const cpu = useDashboardStore.getState().widgets.find(
      (widget) => widget.widgetType === 'metrics.cpu',
    )!;
    expect(cpu.refreshPolicy).toBe('realtime');
    expect(cpu.refreshCount).toBeGreaterThan(0);
    expect(
      useDashboardStore.getState().widgets.find((widget) => widget.id === manualWidget.id)!
        .refreshCount,
    ).toBe(manualWidget.refreshCount);
  });

  it('adds, resizes and removes widgets and persists the layout (016 acceptance: Layout Saved)', async () => {
    await startPlatform();
    const service = getDashboardService()!;
    const store = useDashboardStore.getState();
    const dashboardId = store.dashboards[0]!.id;

    // Add a second CPU widget: it places at the next free slot.
    await store.addWidget(service.manager, service.runtime, 'metrics.cpu');
    expect(useDashboardStore.getState().widgets).toHaveLength(4);
    const added = useDashboardStore
      .getState()
      .widgets.filter((widget) => widget.widgetType === 'metrics.cpu')[1]!;
    expect(added.position.x + added.size.w).toBeLessThanOrEqual(12);

    // Narrow the disk widget.
    const disk = useDashboardStore.getState().widgets.find(
      (widget) => widget.widgetType === 'metrics.disk',
    )!;
    await store.updateWidget(service.manager, service.runtime, disk.id, {
      size: { w: 6, h: 2 },
    });
    const resized = useDashboardStore.getState().widgets.find(
      (widget) => widget.id === disk.id,
    )!;
    expect(resized.size).toEqual({ w: 6, h: 2 });

    // The persisted layout document carries the change (in-memory store).
    const layout = await service.manager.getLayout(dashboardId);
    expect(layout.widgets.find((widget) => widget.id === disk.id)?.size).toEqual({ w: 6, h: 2 });

    // Remove the added widget again.
    await store.removeWidget(service.manager, service.runtime, added.id);
    expect(useDashboardStore.getState().widgets).toHaveLength(3);

    // Unregistered types fail closed with a visible error.
    await store.addWidget(service.manager, service.runtime, 'metrics.gpu');
    expect(useDashboardStore.getState().error).toContain('not registered');
  });

  it('exports the dashboard as a JSON document (011 section 32)', async () => {
    await startPlatform();
    const service = getDashboardService()!;
    const dashboardId = useDashboardStore.getState().dashboards[0]!.id;

    const exported = await service.manager.exportDashboard(dashboardId);
    expect(exported).not.toBeNull();
    const parsed = JSON.parse(exported!) as { dashboard: { name: string }; widgets: unknown[] };
    expect(parsed.dashboard.name).toBe('System Operations');
    expect(parsed.widgets).toHaveLength(3);
  });

  it('exposes the TitanAPI.dashboards module (015 section 16)', async () => {
    await startPlatform();
    registerSdkModules(getEventBus());
    const dashboards = TitanAPI.dashboards;

    expect(dashboards.list()).toHaveLength(1);
    expect(dashboards.active()?.name).toBe('System Operations');
    expect(dashboards.listWidgetTypes().map((entry) => entry.type)).toContain('metrics.disk');
    expect(dashboards.listTemplates().map((entry) => entry.id)).toEqual(['system-operations']);
    expect(dashboards.widgetSnapshots()).toHaveLength(3);
    expect(dashboards.refreshStats()?.activeWidgets).toBe(3);

    const created = await dashboards.createDashboard('SDK board');
    expect(created?.name).toBe('SDK board');
    expect(dashboards.list()).toHaveLength(2);
    expect(await dashboards.exportDashboard(created!.id)).toContain('SDK board');

    const added = await dashboards.addWidget(created!.id, 'metrics.cpu');
    expect(added.ok).toBe(true);
    const failed = await dashboards.addWidget(created!.id, 'metrics.ghost');
    expect(failed.ok).toBe(false);
    expect(failed.error).toContain('not registered');
  });

  it('tears down cleanly (service reset)', async () => {
    await startPlatform();
    const service = getDashboardService();
    expect(service).not.toBeNull();
    resetDashboardServiceForTests();
    expect(getDashboardService()).toBeNull();
    expect(useDashboardStore.getState().widgets).toEqual([]);
    expect(useMonitoringStore.getState().latest).toBeNull();
  });
});
