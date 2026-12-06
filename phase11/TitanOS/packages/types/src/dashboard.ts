import type { EpochMs, TitanId } from './common';

/**
 * Dashboard & Widget Engine contracts (011-Dashboard-and-Widget-Engine-Spec).
 * Phase 6 scope (016-MVP-Implementation-Roadmap): widget runtime, widget
 * registry, layout engine, charts and the CPU/RAM/Disk monitoring widgets
 * fed by the Phase 5 monitoring pipeline.
 */

/** Widget categories the platform understands (011 section 9). */
export type WidgetCategory =
  | 'metrics'
  | 'charts'
  | 'tables'
  | 'logs'
  | 'alerts'
  | 'memory'
  | 'projects'
  | 'tasks'
  | 'agents'
  | 'benchmarks'
  | 'ai'
  | 'custom';

/** Every widget category (011 section 9), in registry order. */
export const WIDGET_CATEGORIES: readonly WidgetCategory[] = [
  'metrics',
  'charts',
  'tables',
  'logs',
  'alerts',
  'memory',
  'projects',
  'tasks',
  'agents',
  'benchmarks',
  'ai',
  'custom',
];

/** Per-widget refresh policies (011 section 27). */
export type RefreshPolicy = 'realtime' | '1s' | '5s' | '30s' | 'manual';

/** Every refresh policy (011 section 27). */
export const REFRESH_POLICIES: readonly RefreshPolicy[] = [
  'realtime',
  '1s',
  '5s',
  '30s',
  'manual',
];

/** Interval-backed refresh policies in milliseconds. */
export const REFRESH_INTERVAL_MS: Readonly<Record<'1s' | '5s' | '30s', number>> = {
  '1s': 1_000,
  '5s': 5_000,
  '30s': 30_000,
};

/** Grid position of a widget (column/row in the 12-column grid, 011 section 20). */
export interface WidgetPosition {
  readonly x: number;
  readonly y: number;
}

/** Grid span of a widget (columns x rows, 011 section 20). */
export interface WidgetSize {
  readonly w: number;
  readonly h: number;
}

/** The 12-column grid every dashboard layout uses (011 section 20). */
export const LAYOUT_COLUMNS = 12;

/** Registry entry describing one installable widget type (011 section 8). */
export interface WidgetDescriptor {
  /** Dotted type id, e.g. "metrics.cpu". */
  readonly type: string;
  readonly title: string;
  readonly description: string;
  readonly category: WidgetCategory;
  /** Icon name resolved by the shell's icon map. */
  readonly icon: string;
  /** Data sources the widget binds to, e.g. ["monitoring"] (011 section 24). */
  readonly dataSources: readonly string[];
  readonly defaultSize: WidgetSize;
  readonly defaultRefresh: RefreshPolicy;
}

/** Widget lifecycle states (011 section 18). */
export type WidgetInstanceState = 'created' | 'initialized' | 'active' | 'error' | 'destroyed';

/** Live runtime snapshot of one placed widget (011 sections 18-19, 27). */
export interface WidgetInstanceInfo {
  readonly id: TitanId;
  readonly widgetType: string;
  /** Resolved title; falls back to the type when unregistered. */
  readonly title: string;
  readonly state: WidgetInstanceState;
  readonly config: unknown;
  readonly position: WidgetPosition;
  readonly size: WidgetSize;
  readonly refreshPolicy: RefreshPolicy;
  readonly refreshCount: number;
  readonly lastRefreshAt: EpochMs | null;
  /** Last refresh handling time in milliseconds (011 section 38: <100 ms). */
  readonly lastRefreshMs: number | null;
  readonly error: string | null;
}

/** One widget inside a dashboard layout document. */
export interface DashboardLayoutWidget {
  readonly id: TitanId;
  readonly widgetType: string;
  readonly config?: unknown;
  readonly position: WidgetPosition;
  readonly size: WidgetSize;
  readonly refreshPolicy: RefreshPolicy;
}

/** The persisted arrangement of a dashboard (011 section 22). */
export interface DashboardLayoutDocument {
  readonly version: 1;
  readonly columns: typeof LAYOUT_COLUMNS;
  readonly widgets: readonly DashboardLayoutWidget[];
}

/** Dashboard listing entry (011 section 6). */
export interface DashboardSummary {
  readonly id: TitanId;
  readonly name: string;
  readonly description: string;
  readonly widgetCount: number;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** One widget a built-in template places (011 section 23). */
export interface DashboardTemplateWidget {
  readonly widgetType: string;
  readonly size: WidgetSize;
  readonly refreshPolicy: RefreshPolicy;
}

/** A built-in dashboard template (011 section 23). */
export interface DashboardTemplateDescriptor {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly widgets: readonly DashboardTemplateWidget[];
}

/** Payload of DASHBOARD_CREATED / DASHBOARD_UPDATED (011 section 30). */
export interface DashboardEventPayload {
  readonly dashboardId: TitanId;
  readonly name: string;
  readonly widgetCount: number;
}

/** Payload of WIDGET_CREATED / WIDGET_UPDATED (011 section 30). */
export interface WidgetEventPayload {
  readonly dashboardId: TitanId;
  readonly widgetId: TitanId;
  readonly widgetType: string;
}

/** Payload of LAYOUT_CHANGED (011 section 30). */
export interface LayoutChangedPayload {
  readonly dashboardId: TitanId;
  readonly widgetCount: number;
}

/** Payload of DASHBOARD_EXPORTED (011 section 30). */
export interface DashboardExportedPayload {
  readonly dashboardId: TitanId;
  readonly format: 'json';
  readonly widgetCount: number;
  readonly bytes: number;
}

/** Aggregate refresh statistics surfaced to observability (011 section 38). */
export interface DashboardRuntimeStats {
  readonly activeWidgets: number;
  readonly totalRefreshes: number;
  readonly averageRefreshMs: number;
}
