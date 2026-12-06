import type { CreateDashboardInput, CreateWidgetInput, Dashboard, DashboardWidget, UpdateDashboardInput, UpdateWidgetInput } from '@titan/types';

/**
 * DashboardStore - the persistence swap point of the Dashboard Engine
 * (011 section 22; 007 section 26): dashboards with their JSON layout
 * documents plus one row per placed widget. Infrastructure implements
 * this port over migration 0005 (`dashboards` + `dashboard_widgets`)
 * with SQLite; the in-memory implementation backs the no-database
 * runtime and the engine's unit tests. Structural typing keeps the
 * layering clean - infrastructure never imports core (007 section 2).
 */
export interface DashboardStore {
  listDashboards(): Promise<readonly Dashboard[]>;
  findDashboard(id: string): Promise<Dashboard | null>;
  createDashboard(input: CreateDashboardInput): Promise<Dashboard>;
  updateDashboard(id: string, patch: UpdateDashboardInput): Promise<Dashboard | null>;
  deleteDashboard(id: string): Promise<void>;
  saveLayout(id: string, layout: unknown): Promise<void>;
  loadLayout(id: string): Promise<unknown>;
  createWidget(input: CreateWidgetInput): Promise<DashboardWidget>;
  updateWidget(id: string, patch: UpdateWidgetInput): Promise<DashboardWidget | null>;
  removeWidget(id: string): Promise<void>;
  listWidgets(dashboardId: string): Promise<readonly DashboardWidget[]>;
}

/** In-memory DashboardStore: no-database runtime + engine unit tests. */
export class InMemoryDashboardStore implements DashboardStore {
  private readonly dashboards = new Map<string, Dashboard>();
  private readonly widgets = new Map<string, DashboardWidget>();
  /** Insertion sequence: deterministic newest-first order for same-ms creates. */
  private readonly insertion = new Map<string, number>();
  private sequence = 0;

  listDashboards(): Promise<readonly Dashboard[]> {
    return Promise.resolve(
      [...this.dashboards.values()].sort(
        (a, b) =>
          b.createdAt - a.createdAt ||
          (this.insertion.get(b.id) ?? 0) - (this.insertion.get(a.id) ?? 0),
      ),
    );
  }

  findDashboard(id: string): Promise<Dashboard | null> {
    return Promise.resolve(this.dashboards.get(id) ?? null);
  }

  createDashboard(input: CreateDashboardInput): Promise<Dashboard> {
    const now = Date.now();
    const dashboard: Dashboard = {
      id: input.id,
      name: input.name,
      description: input.description ?? '',
      ...(input.layout !== undefined ? { layout: input.layout } : {}),
      createdAt: now,
      updatedAt: now,
    };
    this.sequence += 1;
    this.insertion.set(dashboard.id, this.sequence);
    this.dashboards.set(dashboard.id, dashboard);
    return Promise.resolve(dashboard);
  }

  updateDashboard(id: string, patch: UpdateDashboardInput): Promise<Dashboard | null> {
    const current = this.dashboards.get(id);
    if (!current) return Promise.resolve(null);
    const next: Dashboard = {
      ...current,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.layout !== undefined ? { layout: patch.layout } : {}),
      updatedAt: Date.now(),
    };
    this.dashboards.set(id, next);
    return Promise.resolve(next);
  }

  deleteDashboard(id: string): Promise<void> {
    this.dashboards.delete(id);
    for (const [widgetId, widget] of this.widgets) {
      if (widget.dashboardId === id) this.widgets.delete(widgetId);
    }
    return Promise.resolve();
  }

  saveLayout(id: string, layout: unknown): Promise<void> {
    const current = this.dashboards.get(id);
    if (!current) return Promise.resolve();
    this.dashboards.set(id, { ...current, layout, updatedAt: Date.now() });
    return Promise.resolve();
  }

  loadLayout(id: string): Promise<unknown> {
    return Promise.resolve(this.dashboards.get(id)?.layout ?? null);
  }

  createWidget(input: CreateWidgetInput): Promise<DashboardWidget> {
    const widget: DashboardWidget = {
      id: input.id,
      dashboardId: input.dashboardId,
      widgetType: input.widgetType,
      ...(input.widgetConfig !== undefined ? { widgetConfig: input.widgetConfig } : {}),
      position: input.position ?? { x: 0, y: 0 },
      size: input.size ?? { w: 1, h: 1 },
      createdAt: Date.now(),
    };
    this.widgets.set(widget.id, widget);
    return Promise.resolve(widget);
  }

  updateWidget(id: string, patch: UpdateWidgetInput): Promise<DashboardWidget | null> {
    const current = this.widgets.get(id);
    if (!current) return Promise.resolve(null);
    const next: DashboardWidget = {
      ...current,
      ...(patch.dashboardId !== undefined ? { dashboardId: patch.dashboardId } : {}),
      ...(patch.widgetType !== undefined ? { widgetType: patch.widgetType } : {}),
      ...(patch.widgetConfig !== undefined ? { widgetConfig: patch.widgetConfig } : {}),
      ...(patch.position !== undefined ? { position: patch.position } : {}),
      ...(patch.size !== undefined ? { size: patch.size } : {}),
    };
    this.widgets.set(id, next);
    return Promise.resolve(next);
  }

  removeWidget(id: string): Promise<void> {
    this.widgets.delete(id);
    return Promise.resolve();
  }

  listWidgets(dashboardId: string): Promise<readonly DashboardWidget[]> {
    return Promise.resolve(
      [...this.widgets.values()]
        .filter((widget) => widget.dashboardId === dashboardId)
        .sort((a, b) => a.createdAt - b.createdAt),
    );
  }
}
