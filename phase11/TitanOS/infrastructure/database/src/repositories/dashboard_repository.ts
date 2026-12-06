/**
 * DashboardRepository - dashboards and widget placement with JSON
 * layout storage (007 section 26: saveLayout, loadLayout,
 * createWidget; 007 section 11: JSON storage allowed).
 */
import type {
  CreateDashboardInput,
  CreateWidgetInput,
  Dashboard,
  DashboardWidget,
  UpdateDashboardInput,
  UpdateWidgetInput,
} from '@titan/types';
import {
  createDashboardInputSchema,
  createWidgetInputSchema,
  dashboardSchema,
  dashboardWidgetSchema,
  updateDashboardInputSchema,
  updateWidgetInputSchema,
} from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { BaseRepository } from './base_repository';
import type { SqlRow } from '../provider/driver';
import type { Page } from './pagination';
import { text, integer, jsonOrNull } from './rows';

const WIDGET_COLUMNS = 'id, dashboard_id, widget_type, widget_config, position, size, created_at';

export class DashboardRepository extends BaseRepository<Dashboard> {
  constructor(client: DatabaseClient, audit: AuditSink) {
    super(client, audit, {
      table: 'dashboards',
      columns: ['id', 'name', 'description', 'layout', 'created_at', 'updated_at'],
      entityName: 'dashboard',
      softDelete: false,
      schema: dashboardSchema,
      mapRow: mapDashboardRow,
      mapEntity: (dashboard) => [
        dashboard.id,
        dashboard.name,
        dashboard.description,
        JSON.stringify(dashboard.layout ?? null),
        dashboard.createdAt,
        dashboard.updatedAt,
      ],
    });
  }

  /** Create a dashboard (007 section 26). */
  async createDashboard(input: CreateDashboardInput): Promise<Dashboard> {
    const payload = createDashboardInputSchema.parse(input);
    const now = Date.now();
    return this.create({
      id: payload.id,
      name: payload.name,
      description: payload.description ?? '',
      layout: payload.layout ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Update editable dashboard fields. */
  async updateDashboard(id: string, patch: UpdateDashboardInput): Promise<Dashboard | null> {
    const payload = updateDashboardInputSchema.parse(patch);
    return this.update(id, payload);
  }

  /** Persist a dashboard layout document (007 section 26). */
  async saveLayout(id: string, layout: unknown): Promise<void> {
    const current = await this.findById(id);
    if (!current) return;
    await this.update(id, { layout });
  }

  /** Load a dashboard layout document (007 section 26). */
  async loadLayout(id: string): Promise<unknown | null> {
    const dashboard = await this.findById(id);
    return dashboard ? dashboard.layout : null;
  }

  /** List dashboards, newest first. */
  async listDashboards(pagination?: Partial<{ page: number; pageSize: number }>): Promise<Page<Dashboard>> {
    return this.findAll(pagination);
  }

  /** Place a widget on a dashboard (007 section 26). */
  async createWidget(input: CreateWidgetInput): Promise<DashboardWidget> {
    const payload = createWidgetInputSchema.parse(input);
    const now = Date.now();
    const widget: DashboardWidget = {
      id: payload.id,
      dashboardId: payload.dashboardId,
      widgetType: payload.widgetType,
      widgetConfig: payload.widgetConfig ?? null,
      position: payload.position ?? { x: 0, y: 0 },
      size: payload.size ?? { w: 1, h: 1 },
      createdAt: now,
    };
    const validated = dashboardWidgetSchema.parse(widget);
    this.client.withTransaction(['dashboard_widgets'], () => {
      this.client.run(
        `INSERT INTO dashboard_widgets (${WIDGET_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          validated.id,
          validated.dashboardId,
          validated.widgetType,
          JSON.stringify(validated.widgetConfig ?? null),
          JSON.stringify(validated.position),
          JSON.stringify(validated.size),
          validated.createdAt,
        ],
      );
    });
    this.audit.record({
      entity: 'dashboard_widget',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  /** Update a widget's type, config, position or size. */
  async updateWidget(id: string, patch: UpdateWidgetInput): Promise<DashboardWidget | null> {
    const current = await getWidget(this.client, id);
    if (!current) return null;
    const payload = updateWidgetInputSchema.parse(patch);
    const next = dashboardWidgetSchema.parse({
      ...current,
      ...(payload.dashboardId !== undefined ? { dashboardId: payload.dashboardId } : {}),
      ...(payload.widgetType !== undefined ? { widgetType: payload.widgetType } : {}),
      ...(payload.widgetConfig !== undefined ? { widgetConfig: payload.widgetConfig } : {}),
      ...(payload.position !== undefined ? { position: payload.position } : {}),
      ...(payload.size !== undefined ? { size: payload.size } : {}),
    });
    this.client.withTransaction(['dashboard_widgets'], () => {
      this.client.run(
        `UPDATE dashboard_widgets
         SET dashboard_id = ?, widget_type = ?, widget_config = ?, position = ?, size = ?
         WHERE id = ?`,
        [
          next.dashboardId,
          next.widgetType,
          JSON.stringify(next.widgetConfig ?? null),
          JSON.stringify(next.position),
          JSON.stringify(next.size),
          id,
        ],
      );
    });
    this.audit.record({
      entity: 'dashboard_widget',
      entityId: id,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
    return next;
  }

  /** Remove a widget from its dashboard. */
  async removeWidget(id: string): Promise<void> {
    this.client.withTransaction(['dashboard_widgets'], () => {
      this.client.run('DELETE FROM dashboard_widgets WHERE id = ?', [id]);
    });
    this.audit.record({
      entity: 'dashboard_widget',
      entityId: id,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  /** Widgets of a dashboard in placement order. */
  async listWidgets(dashboardId: string): Promise<DashboardWidget[]> {
    const rows = this.client.all(
      `SELECT ${WIDGET_COLUMNS} FROM dashboard_widgets
       WHERE dashboard_id = ? ORDER BY created_at ASC`,
      [dashboardId],
    );
    return rows.map((row) => mapWidgetRow(row));
  }
}

function mapDashboardRow(row: SqlRow): Dashboard {
  return {
    id: text(row, 'id'),
    name: text(row, 'name'),
    description: text(row, 'description'),
    layout: jsonOrNull(row, 'layout'),
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
  };
}
function mapWidgetRow(row: SqlRow): DashboardWidget {
  return {
    id: text(row, 'id'),
    dashboardId: text(row, 'dashboard_id'),
    widgetType: text(row, 'widget_type'),
    widgetConfig: jsonOrNull(row, 'widget_config'),
    position: (jsonOrNull(row, 'position') as { x: number; y: number }) ?? { x: 0, y: 0 },
    size: (jsonOrNull(row, 'size') as { w: number; h: number }) ?? { w: 1, h: 1 },
    createdAt: integer(row, 'created_at'),
  };
}

async function getWidget(
  client: DatabaseClient,
  id: string,
): Promise<DashboardWidget | null> {
  const row = client.get(
    `SELECT ${WIDGET_COLUMNS} FROM dashboard_widgets WHERE id = ?`,
    [id],
  );
  return row ? mapWidgetRow(row) : null;
}
