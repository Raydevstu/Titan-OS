import type {
  Dashboard,
  DashboardLayoutDocument,
  DashboardLayoutWidget,
  DashboardSummary,
  RefreshPolicy,
  WidgetSize,
} from '@titan/types';
import type { CreateDashboardInput, CreateWidgetInput, DashboardWidget, UpdateWidgetInput } from '@titan/types';
import { getLogger } from '@titan/logging';
import type { DashboardStore } from './store';
import type { WidgetRegistry } from './registry';
import {
  buildLayout,
  moveWidget,
  parseLayoutDocument,
  placeWidget,
  resizeWidget,
  sortWidgets,
  swapWidgets,
  updateWidgetFields,
} from './layout';
import { findDashboardTemplate } from './templates';
import {
  DashboardNotFoundError,
  TemplateNotFoundError,
  WidgetNotFoundError,
  WidgetTypeNotRegisteredError,
} from './errors';

export interface DashboardManagerOptions {
  readonly store: DashboardStore;
  readonly registry: WidgetRegistry;
  /** Generates ids for created dashboards and widgets (UUID v7 in the shell). */
  readonly idFactory: (prefix: 'dashboard' | 'widget') => string;
  /** Event sink (the shared bus in the shell; 011 section 30). */
  readonly onEvent?: (type: string, payload: unknown) => void;
}

/** Add / update widget options shared by addWidget and applyTemplate. */
export interface AddWidgetOptions {
  readonly size?: WidgetSize;
  readonly refreshPolicy?: RefreshPolicy;
  readonly config?: unknown;
}

/** What updateWidget accepts (geometry, policy, config; 011 sections 21, 27). */
export interface UpdateWidgetPatch {
  readonly position?: { readonly x: number; readonly y: number };
  readonly targetId?: string;
  readonly size?: WidgetSize;
  readonly refreshPolicy?: RefreshPolicy;
  readonly config?: unknown;
}

/**
 * DashboardManager - the Dashboard Engine's orchestrator over the
 * DashboardStore port (011 sections 4, 6, 22): dashboard CRUD, widget
 * placement through the LayoutEngine, template instantiation and the
 * dashboard event stream (011 section 30). Only the manager writes; the
 * shell reads its summaries and layout documents.
 */
export class DashboardManager {
  private readonly store: DashboardStore;
  private readonly registry: WidgetRegistry;
  private readonly idFactory: (prefix: 'dashboard' | 'widget') => string;
  private readonly onEvent: (type: string, payload: unknown) => void;
  private activeDashboardId: string | null = null;
  private readonly log = getLogger('dashboard-manager');

  constructor(options: DashboardManagerOptions) {
    this.store = options.store;
    this.registry = options.registry;
    this.idFactory = options.idFactory;
    this.onEvent =
      options.onEvent ??
      ((type, payload) => {
        this.log.debug('dashboard event', { type, payload: String(payload) });
      });
  }

  /** Every dashboard with its widget count, newest first (011 section 6). */
  async list(): Promise<readonly DashboardSummary[]> {
    const dashboards = await this.store.listDashboards();
    const summaries: DashboardSummary[] = [];
    for (const dashboard of dashboards) {
      summaries.push(await this.summarize(dashboard));
    }
    return summaries;
  }

  /** One dashboard's summary, or null. */
  async get(dashboardId: string): Promise<DashboardSummary | null> {
    const dashboard = await this.store.findDashboard(dashboardId);
    return dashboard ? this.summarize(dashboard) : null;
  }

  /** The session's active dashboard (falls back to the newest). */
  async active(): Promise<DashboardSummary | null> {
    if (this.activeDashboardId) {
      const selected = await this.get(this.activeDashboardId);
      if (selected) return selected;
    }
    const all = await this.list();
    const newest = all[0] ?? null;
    if (newest) this.activeDashboardId = newest.id;
    return newest;
  }

  /** Select the active dashboard (session-scoped, 011 section 22). */
  async setActive(dashboardId: string): Promise<DashboardSummary | null> {
    const target = await this.get(dashboardId);
    if (!target) return null;
    this.activeDashboardId = dashboardId;
    return target;
  }

  /** The validated layout document of a dashboard (empty when new). */
  async getLayout(dashboardId: string): Promise<DashboardLayoutDocument> {
    const persisted = await this.store.loadLayout(dashboardId);
    if (persisted) {
      try {
        return parseLayoutDocument(persisted);
      } catch (error) {
        // A corrupt hand-edited document must never brick the dashboard:
        // rebuild from the widget rows instead (011 section 22).
        this.log.warn('layout document invalid; rebuilding from widget rows', {
          dashboardId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const rows = await this.store.listWidgets(dashboardId);
    return buildLayout(await Promise.all(rows.map((row) => this.toLayoutWidget(row))));
  }

  /** Create an empty dashboard (011 section 6). */
  async createDashboard(name: string, description?: string): Promise<DashboardSummary> {
    const input: CreateDashboardInput = {
      id: this.idFactory('dashboard'),
      name,
      ...(description !== undefined ? { description } : {}),
    };
    const dashboard = await this.store.createDashboard(input);
    this.publish('DASHBOARD_CREATED', {
      dashboardId: dashboard.id,
      name: dashboard.name,
      widgetCount: 0,
    });
    return this.summarize(dashboard);
  }

  /** Rename (or re-describe) a dashboard. */
  async renameDashboard(
    dashboardId: string,
    patch: { name?: string; description?: string },
  ): Promise<DashboardSummary | null> {
    const updated = await this.store.updateDashboard(dashboardId, patch);
    if (!updated) return null;
    const summary = await this.summarize(updated);
    this.publish('DASHBOARD_UPDATED', {
      dashboardId: updated.id,
      name: updated.name,
      widgetCount: summary.widgetCount,
    });
    return summary;
  }

  /** Delete a dashboard; its widget rows cascade with it (migration 0005). */
  async deleteDashboard(dashboardId: string): Promise<boolean> {
    const dashboard = await this.store.findDashboard(dashboardId);
    if (!dashboard) return false;
    const summary = await this.summarize(dashboard);
    await this.store.deleteDashboard(dashboardId);
    if (this.activeDashboardId === dashboardId) this.activeDashboardId = null;
    this.publish('DASHBOARD_UPDATED', {
      dashboardId,
      name: dashboard.name,
      widgetCount: summary.widgetCount,
    });
    return true;
  }

  /** Instantiate a built-in template as a new dashboard (011 section 23). */
  async applyTemplate(templateId: string): Promise<DashboardSummary> {
    const template = findDashboardTemplate(templateId);
    if (!template) throw new TemplateNotFoundError(templateId);
    const dashboard = await this.createDashboard(template.name, template.description);
    for (const widget of template.widgets) {
      await this.addWidget(dashboard.id, widget.widgetType, {
        size: widget.size,
        refreshPolicy: widget.refreshPolicy,
      });
    }
    return (await this.get(dashboard.id))!;
  }

  /**
   * First boot: when no dashboard exists yet, the System Operations
   * template becomes the default dashboard (011 section 36 spirit).
   */
  async ensureDefault(): Promise<DashboardSummary> {
    const existing = await this.list();
    if (existing.length > 0) return existing[0]!;
    return this.applyTemplate('system-operations');
  }

  /**
   * Add a widget to a dashboard: the type must be registered, the
   * LayoutEngine places it at the next free slot and the layout
   * document is rebuilt and persisted (011 sections 20-22).
   */
  async addWidget(
    dashboardId: string,
    widgetType: string,
    options?: AddWidgetOptions,
  ): Promise<DashboardLayoutWidget> {
    const descriptor = this.registry.get(widgetType);
    if (!descriptor) throw new WidgetTypeNotRegisteredError(widgetType);
    const dashboard = await this.requireDashboard(dashboardId);
    const current = await this.getLayout(dashboardId);
    const size = options?.size ?? descriptor.defaultSize;
    const refreshPolicy = options?.refreshPolicy ?? descriptor.defaultRefresh;
    const placed = placeWidget(current.widgets, {
      id: this.idFactory('widget'),
      widgetType,
      ...(options?.config !== undefined ? { config: options.config } : {}),
      size,
      refreshPolicy,
    });
    await this.store.createWidget(this.toCreateWidgetInput(dashboard.id, placed));
    const next = buildLayout(sortWidgets([...current.widgets, placed]));
    await this.persistLayout(dashboard.id, next);
    this.publish('WIDGET_CREATED', {
      dashboardId: dashboard.id,
      widgetId: placed.id,
      widgetType,
    });
    this.publish('LAYOUT_CHANGED', { dashboardId: dashboard.id, widgetCount: next.widgets.length });
    return placed;
  }

  /** Update a widget's placement, refresh policy or config (011 sections 21, 27). */
  async updateWidget(
    dashboardId: string,
    widgetId: string,
    patch: UpdateWidgetPatch,
  ): Promise<DashboardLayoutWidget | null> {
    const dashboard = await this.requireDashboard(dashboardId);
    const current = await this.getLayout(dashboardId);
    if (!current.widgets.some((widget) => widget.id === widgetId)) {
      throw new WidgetNotFoundError(widgetId, dashboardId);
    }
    let widgets = current.widgets;
    if (patch.targetId !== undefined) {
      widgets = swapWidgets(widgets, widgetId, patch.targetId);
    } else if (patch.position !== undefined) {
      widgets = moveWidget(widgets, widgetId, patch.position);
    }
    if (patch.size !== undefined) {
      widgets = resizeWidget(widgets, widgetId, patch.size);
    }
    if (patch.refreshPolicy !== undefined || patch.config !== undefined) {
      widgets = updateWidgetFields(widgets, widgetId, {
        ...(patch.refreshPolicy !== undefined ? { refreshPolicy: patch.refreshPolicy } : {}),
        ...(patch.config !== undefined ? { config: patch.config } : {}),
      });
    }
    const next = buildLayout(widgets);
    const updated = next.widgets.find((widget) => widget.id === widgetId) ?? null;
    if (!updated) return null;
    const row = current.widgets.find((widget) => widget.id === widgetId)!;
    await this.store.updateWidget(widgetId, this.toUpdateWidgetInput(updated, row));
    await this.persistLayout(dashboard.id, next);
    this.publish('WIDGET_UPDATED', {
      dashboardId: dashboard.id,
      widgetId,
      widgetType: updated.widgetType,
    });
    this.publish('LAYOUT_CHANGED', { dashboardId: dashboard.id, widgetCount: next.widgets.length });
    return updated;
  }

  /** Remove a widget and persist the shrunken layout. */
  async removeWidget(dashboardId: string, widgetId: string): Promise<boolean> {
    const dashboard = await this.requireDashboard(dashboardId);
    const current = await this.getLayout(dashboardId);
    const widget = current.widgets.find((entry) => entry.id === widgetId);
    if (!widget) return false;
    const next = buildLayout(current.widgets.filter((entry) => entry.id !== widgetId));
    await this.store.removeWidget(widgetId);
    await this.persistLayout(dashboard.id, next);
    this.publish('WIDGET_UPDATED', {
      dashboardId: dashboard.id,
      widgetId,
      widgetType: widget.widgetType,
    });
    this.publish('LAYOUT_CHANGED', { dashboardId: dashboard.id, widgetCount: next.widgets.length });
    return true;
  }

  /**
   * Export a dashboard as a JSON document (011 section 32; JSON format -
   * PDF/PNG/CSV/HTML exports arrive with their owning phases).
   */
  async exportDashboard(dashboardId: string): Promise<string | null> {
    const dashboard = await this.store.findDashboard(dashboardId);
    if (!dashboard) return null;
    const layout = await this.getLayout(dashboardId);
    const document = {
      version: 1,
      exportedAt: new Date().toISOString(),
      dashboard: {
        id: dashboard.id,
        name: dashboard.name,
        description: dashboard.description,
        createdAt: dashboard.createdAt,
        updatedAt: dashboard.updatedAt,
      },
      widgets: layout.widgets,
    };
    const serialized = JSON.stringify(document, null, 2);
    this.publish('DASHBOARD_EXPORTED', {
      dashboardId,
      format: 'json',
      widgetCount: layout.widgets.length,
      bytes: serialized.length,
    });
    return serialized;
  }

  private async requireDashboard(dashboardId: string): Promise<Dashboard> {
    const dashboard = await this.store.findDashboard(dashboardId);
    if (!dashboard) throw new DashboardNotFoundError(dashboardId);
    return dashboard;
  }

  private async summarize(dashboard: Dashboard): Promise<DashboardSummary> {
    const widgets = await this.store.listWidgets(dashboard.id);
    return {
      id: dashboard.id,
      name: dashboard.name,
      description: dashboard.description,
      widgetCount: widgets.length,
      createdAt: dashboard.createdAt,
      updatedAt: dashboard.updatedAt,
    };
  }

  private async persistLayout(dashboardId: string, layout: DashboardLayoutDocument): Promise<void> {
    await this.store.saveLayout(dashboardId, layout);
  }

  private async toLayoutWidget(row: DashboardWidget): Promise<DashboardLayoutWidget> {
    const descriptor = this.registry.get(row.widgetType);
    const config = (row.widgetConfig ?? {}) as Record<string, unknown>;
    const policy = config['refreshPolicy'];
    const rest = stripRefreshPolicy(config);
    return {
      id: row.id,
      widgetType: row.widgetType,
      ...(Object.keys(rest).length > 0 ? { config: rest } : {}),
      position: row.position,
      size: row.size,
      refreshPolicy:
        typeof policy === 'string' && isRefreshPolicy(policy)
          ? policy
          : (descriptor?.defaultRefresh ?? 'realtime'),
    };
  }

  private toCreateWidgetInput(
    dashboardId: string,
    widget: DashboardLayoutWidget,
  ): CreateWidgetInput {
    return {
      id: widget.id,
      dashboardId,
      widgetType: widget.widgetType,
      widgetConfig: {
        ...((widget.config ?? {}) as Record<string, unknown>),
        refreshPolicy: widget.refreshPolicy,
      },
      position: widget.position,
      size: widget.size,
    };
  }

  private toUpdateWidgetInput(
    next: DashboardLayoutWidget,
    current: DashboardLayoutWidget,
  ): UpdateWidgetInput {
    return {
      position: next.position,
      size: next.size,
      widgetConfig: {
        ...((current.config ?? {}) as Record<string, unknown>),
        ...((next.config ?? {}) as Record<string, unknown>),
        refreshPolicy: next.refreshPolicy,
      },
    };
  }

  private publish(type: string, payload: unknown): void {
    this.onEvent(type, payload);
  }
}

function isRefreshPolicy(value: string): value is RefreshPolicy {
  return value === 'realtime' || value === '1s' || value === '5s' || value === '30s' || value === 'manual';
}

function stripRefreshPolicy(config: Record<string, unknown>): Record<string, unknown> {
  const clone = { ...config };
  delete clone['refreshPolicy'];
  return clone;
}
