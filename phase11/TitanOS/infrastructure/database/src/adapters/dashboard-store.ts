/**
 * SqliteDashboardStore - the Phase 6 swap point for the core
 * dashboard-engine's DashboardStore contract (011 sections 4, 22):
 * dashboards persist with their JSON layout documents and one row per
 * placed widget to the dashboards / dashboard_widgets tables
 * (migration 0005).
 *
 * TypeScript structural typing keeps the layering clean: this adapter
 * satisfies core's DashboardStore interface without infrastructure
 * importing core (007 section 2: infrastructure sits below core) -
 * the same pattern as SqliteSessionStorage (P3), SqlitePluginStore
 * (P4) and SqliteMetricStore (P5).
 */
import type { CreateDashboardInput, CreateWidgetInput, Dashboard, DashboardWidget, UpdateDashboardInput, UpdateWidgetInput } from '@titan/types';
import type { DashboardRepository } from '../repositories/dashboard_repository';

export class SqliteDashboardStore {
  constructor(private readonly repository: DashboardRepository) {}

  /** Every dashboard, newest first (011 section 6). */
  async listDashboards(): Promise<readonly Dashboard[]> {
    const page = await this.repository.listDashboards({ page: 1, pageSize: 200 });
    return page.items;
  }

  /** One dashboard by id, or null. */
  async findDashboard(id: string): Promise<Dashboard | null> {
    return this.repository.findById(id);
  }

  /** Create a dashboard row (007 section 26). */
  async createDashboard(input: CreateDashboardInput): Promise<Dashboard> {
    return this.repository.createDashboard(input);
  }

  /** Rename / re-describe a dashboard. */
  async updateDashboard(id: string, patch: UpdateDashboardInput): Promise<Dashboard | null> {
    return this.repository.updateDashboard(id, patch);
  }

  /** Delete a dashboard; widget rows cascade with it (migration 0005 FK). */
  async deleteDashboard(id: string): Promise<void> {
    await this.repository.delete(id);
  }

  /** Persist the layout document (JSON column, 007 section 26). */
  async saveLayout(id: string, layout: unknown): Promise<void> {
    await this.repository.saveLayout(id, layout);
  }

  /** Load the persisted layout document (unvalidated until parsed). */
  async loadLayout(id: string): Promise<unknown> {
    return this.repository.loadLayout(id);
  }

  /** Insert a widget row (007 section 26). */
  async createWidget(input: CreateWidgetInput): Promise<DashboardWidget> {
    return this.repository.createWidget(input);
  }

  /** Update a widget's placement or config. */
  async updateWidget(id: string, patch: UpdateWidgetInput): Promise<DashboardWidget | null> {
    return this.repository.updateWidget(id, patch);
  }

  /** Remove a widget row. */
  async removeWidget(id: string): Promise<void> {
    await this.repository.removeWidget(id);
  }

  /** Widgets of a dashboard in placement order. */
  async listWidgets(dashboardId: string): Promise<readonly DashboardWidget[]> {
    return this.repository.listWidgets(dashboardId);
  }
}
