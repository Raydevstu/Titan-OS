/**
 * @titan/core-dashboard-engine - the Dashboard, Widget Framework &
 * Visual Intelligence platform core (011-Dashboard-and-Widget-Engine-Spec;
 * 016-MVP-Implementation-Roadmap Phase 6).
 *
 * Composition (011 section 4):
 *   WidgetRegistry      - installable widget types
 *   LayoutEngine        - 12-column grid placement (011 section 20)
 *   WidgetRuntime       - lifecycle + refresh scheduling (011 sections 18-19, 27)
 *   DashboardManager    - CRUD, templates, export, events (011 sections 6, 22-23, 30-32)
 *   DashboardStore port - the persistence swap point (migration 0005)
 *
 * The shell wires the registry (system widgets), the store (SQLite or
 * in-memory) and the runtime; charts render in the shell app through
 * Apache ECharts (011 section 11).
 */
export {
  WidgetTypeNotRegisteredError,
  WidgetNotFoundError,
  DashboardNotFoundError,
  LayoutDocumentError,
  WidgetStateError,
  TemplateNotFoundError,
  InvalidWidgetDefinitionError,
} from './errors';

export { WidgetRegistry } from './registry';

export {
  buildLayout,
  parseLayoutDocument,
  normalizeLayout,
  findFreePosition,
  placeWidget,
  findWidget,
  moveWidget,
  swapWidgets,
  resizeWidget,
  updateWidgetFields,
  sortWidgets,
  defaultRefreshPolicy,
  isValidWidgetType,
} from './layout';

export { InMemoryDashboardStore } from './store';
export type { DashboardStore } from './store';

export {
  SYSTEM_OPERATIONS_TEMPLATE,
  DASHBOARD_TEMPLATES,
  findDashboardTemplate,
} from './templates';

export {
  DashboardManager,
  type DashboardManagerOptions,
  type AddWidgetOptions,
  type UpdateWidgetPatch,
} from './manager';

export { WidgetRuntime } from './runtime';
export type {
  WidgetRuntimeOptions,
  WidgetTickHandler,
  WidgetSnapshotHandler,
} from './runtime';
