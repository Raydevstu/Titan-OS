import { create } from 'zustand';
import type {
  DashboardSummary,
  WidgetDescriptor,
  WidgetInstanceInfo,
} from '@titan/types';
import type {
  AddWidgetOptions,
  DashboardManager,
  UpdateWidgetPatch,
  WidgetRuntime,
} from '@titan/core-dashboard-engine';

/**
 * dashboardStore - the reactive surface for the Dashboard app (011
 * section 4): the dashboard list, the active dashboard, the runtime's
 * widget snapshots and the registered widget catalog. Mutations go
 * through the manager (persistence) and re-apply the persisted layout
 * to the runtime - the store never edits state it cannot persist
 * (011 section 22: layouts, widget state, refresh configurations).
 */
export interface DashboardState {
  readonly dashboards: readonly DashboardSummary[];
  readonly activeDashboardId: string | null;
  readonly widgets: readonly WidgetInstanceInfo[];
  /** Registered widget types for the add-widget picker (011 section 8). */
  readonly widgetTypes: readonly WidgetDescriptor[];
  /** Bumped on every persisted layout change (011 section 22). */
  readonly layoutVersion: number;
  readonly loaded: boolean;
  readonly error: string | null;
  /** Load everything the manager knows (boot + after each operation). */
  refreshFromManager(manager: DashboardManager, activeId: string | null): Promise<void>;
  /** Runtime snapshots stream in live (lifecycle, refresh counters). */
  applyRuntimeSnapshot(widgets: readonly WidgetInstanceInfo[]): void;
  /** Register the widget catalog shown in the add-widget picker. */
  registerWidgets(widgets: readonly WidgetDescriptor[]): void;
  selectDashboard(manager: DashboardManager, runtime: WidgetRuntime, dashboardId: string): Promise<void>;
  createDashboard(manager: DashboardManager, runtime: WidgetRuntime, name: string): Promise<void>;
  addWidget(
    manager: DashboardManager,
    runtime: WidgetRuntime,
    widgetType: string,
    options?: AddWidgetOptions,
  ): Promise<void>;
  updateWidget(
    manager: DashboardManager,
    runtime: WidgetRuntime,
    widgetId: string,
    patch: UpdateWidgetPatch,
  ): Promise<void>;
  removeWidget(manager: DashboardManager, runtime: WidgetRuntime, widgetId: string): Promise<void>;
  setError(error: string | null): void;
  reset(): void;
}

export const useDashboardStore = create<DashboardState>()((set, get) => ({
  dashboards: [],
  activeDashboardId: null,
  widgets: [],
  widgetTypes: [],
  layoutVersion: 0,
  loaded: false,
  error: null,

  refreshFromManager: async (manager, activeId) => {
    const dashboards = await manager.list();
    const target =
      (activeId !== null ? dashboards.find((entry) => entry.id === activeId)?.id : undefined) ??
      (await manager.active())?.id ??
      null;
    set({ dashboards, activeDashboardId: target, loaded: true, error: null });
  },

  applyRuntimeSnapshot: (widgets) => set({ widgets }),

  registerWidgets: (widgetTypes) => set({ widgetTypes }),

  selectDashboard: async (manager, runtime, dashboardId) => {
    try {
      const summary = await manager.setActive(dashboardId);
      if (!summary) return;
      runtime.applyLayout(await manager.getLayout(dashboardId));
      set({
        dashboards: await manager.list(),
        activeDashboardId: dashboardId,
        layoutVersion: get().layoutVersion + 1,
        error: null,
      });
    } catch (error) {
      get().setError(error instanceof Error ? error.message : String(error));
    }
  },

  createDashboard: async (manager, runtime, name) => {
    try {
      const created = await manager.createDashboard(name);
      runtime.applyLayout(await manager.getLayout(created.id));
      set({
        dashboards: await manager.list(),
        activeDashboardId: created.id,
        layoutVersion: get().layoutVersion + 1,
        error: null,
      });
    } catch (error) {
      get().setError(error instanceof Error ? error.message : String(error));
    }
  },

  addWidget: async (manager, runtime, widgetType, options) => {
    const dashboardId = get().activeDashboardId;
    if (!dashboardId) return;
    try {
      await manager.addWidget(dashboardId, widgetType, options);
      runtime.applyLayout(await manager.getLayout(dashboardId));
      set({
        dashboards: await manager.list(),
        layoutVersion: get().layoutVersion + 1,
        error: null,
      });
    } catch (error) {
      get().setError(error instanceof Error ? error.message : String(error));
    }
  },

  updateWidget: async (manager, runtime, widgetId, patch) => {
    const dashboardId = get().activeDashboardId;
    if (!dashboardId) return;
    try {
      await manager.updateWidget(dashboardId, widgetId, patch);
      runtime.applyLayout(await manager.getLayout(dashboardId));
      set({
        dashboards: await manager.list(),
        layoutVersion: get().layoutVersion + 1,
        error: null,
      });
    } catch (error) {
      get().setError(error instanceof Error ? error.message : String(error));
    }
  },

  removeWidget: async (manager, runtime, widgetId) => {
    const dashboardId = get().activeDashboardId;
    if (!dashboardId) return;
    try {
      await manager.removeWidget(dashboardId, widgetId);
      runtime.applyLayout(await manager.getLayout(dashboardId));
      set({
        dashboards: await manager.list(),
        layoutVersion: get().layoutVersion + 1,
        error: null,
      });
    } catch (error) {
      get().setError(error instanceof Error ? error.message : String(error));
    }
  },

  setError: (error) => set({ error }),

  reset: () =>
    set({
      dashboards: [],
      activeDashboardId: null,
      widgets: [],
      widgetTypes: [],
      layoutVersion: 0,
      loaded: false,
      error: null,
    }),
}));
