/**
 * dashboard-service - the shell's dashboard platform bootstrap
 * (Phase 6, 011-Dashboard-and-Widget-Engine-Spec).
 *
 * App -> Service -> core/dashboard-engine -> repositories (006
 * layering): this service registers the system widget types, wires the
 * DashboardManager over the persistence swap point (SqliteDashboardStore
 * over migration 0005 when the database is available, InMemoryStore
 * otherwise), starts the WidgetRuntime, feeds it the monitoring stream
 * (011 section 12: the Phase 5 pipeline is the data source) and pushes
 * every runtime snapshot into the dashboard store. Failures degrade:
 * the dashboard never bricks the boot.
 */
import {
  DashboardManager,
  InMemoryDashboardStore,
  WidgetRegistry,
  WidgetRuntime,
  type DashboardStore,
} from '@titan/core-dashboard-engine';
import { getEventBus } from '@titan/core-event-bus';
import { createTitanId } from '@titan/state';
import { getLogger } from '@titan/logging';
import type { WidgetDescriptor } from '@titan/types';
import { useDashboardStore } from '../stores/dashboard-store';
import { getShellDatabase } from './database-service';

const log = getLogger('dashboard-service');

/**
 * The system widget library (011 section 10): the CPU, RAM and Disk
 * widgets of the 016 Phase 6 roadmap, fed by the monitoring pipeline
 * (data source 'monitoring', 011 section 12). Later phases extend this
 * catalog through the same registry (memory, projects, agents...).
 */
const SYSTEM_WIDGETS: readonly WidgetDescriptor[] = [
  {
    type: 'metrics.cpu',
    title: 'CPU Usage',
    description: 'Total utilization with the live series from the monitoring pipeline',
    category: 'metrics',
    icon: 'cpu',
    dataSources: ['monitoring'],
    defaultSize: { w: 6, h: 2 },
    defaultRefresh: 'realtime',
  },
  {
    type: 'metrics.ram',
    title: 'RAM Usage',
    description: 'Memory usage with the live series from the monitoring pipeline',
    category: 'metrics',
    icon: 'memory-stick',
    dataSources: ['monitoring'],
    defaultSize: { w: 6, h: 2 },
    defaultRefresh: 'realtime',
  },
  {
    type: 'metrics.disk',
    title: 'Disk Usage',
    description: 'Per-volume utilization reported by the monitoring pipeline',
    category: 'metrics',
    icon: 'hard-drive',
    dataSources: ['monitoring'],
    defaultSize: { w: 12, h: 2 },
    defaultRefresh: 'realtime',
  },
];

export interface DashboardServiceRuntime {
  readonly registry: WidgetRegistry;
  readonly manager: DashboardManager;
  readonly runtime: WidgetRuntime;
  readonly persisted: boolean;
}

let service: DashboardServiceRuntime | null = null;
let servicePromise: Promise<DashboardServiceRuntime> | null = null;
let detachBus: (() => void) | null = null;

/**
 * Initialize the dashboard platform (boot stage, 008 section 3). Runs
 * after the monitoring pipeline so widgets can bind to the live
 * stream. Idempotent.
 */
export async function initDashboardService(): Promise<DashboardServiceRuntime> {
  if (service) return service;
  if (servicePromise) return servicePromise;
  servicePromise = (async () => {
    const database = await getShellDatabase();
    const store: DashboardStore = database ? database.dashboardStore : new InMemoryDashboardStore();
    if (!database) {
      log.warn('dashboard layouts will not persist (no database)');
    }

    const registry = new WidgetRegistry();
    for (const descriptor of SYSTEM_WIDGETS) {
      registry.register(descriptor);
    }

    const runtime = new WidgetRuntime({
      registry,
      onTick: (widgetId) => {
        // The tick handler runs synchronously (pull from the reactive
        // stores); we measure it for the 011 section 38 latency budget.
        const started = performance.now();
        runtime.reportRefresh(widgetId, performance.now() - started);
      },
      onSnapshot: (widgets) => {
        useDashboardStore.getState().applyRuntimeSnapshot(widgets);
      },
    });

    const manager = new DashboardManager({
      store,
      registry,
      idFactory: (prefix) => createTitanId(prefix),
      onEvent: (type, payload) => {
        getEventBus().publish(type, payload, { source: 'dashboard-engine' });
      },
    });

    // First boot creates the System Operations dashboard from the
    // template (011 sections 23, 36); returning sessions restore the
    // persisted one (011 section 22: layout saved).
    const dashboard = await manager.ensureDefault();
    await manager.setActive(dashboard.id);
    const layout = await manager.getLayout(dashboard.id);
    runtime.applyLayout(layout);
    runtime.start();
    const shellStore = useDashboardStore.getState();
    shellStore.registerWidgets(registry.list());
    await shellStore.refreshFromManager(manager, dashboard.id);

    // 011 sections 12 + 26: monitoring events stream into realtime
    // widgets (CPU/RAM/DISK/PROCESS_UPDATED from the Phase 5 pipeline).
    const bus = getEventBus();
    const onDataEvent = (): void => runtime.notifyDataEvent();
    bus.subscribe('CPU_UPDATED', onDataEvent);
    bus.subscribe('RAM_UPDATED', onDataEvent);
    bus.subscribe('DISK_UPDATED', onDataEvent);
    bus.subscribe('PROCESS_UPDATED', onDataEvent);
    detachBus = () => {
      bus.unsubscribe('CPU_UPDATED', onDataEvent);
      bus.unsubscribe('RAM_UPDATED', onDataEvent);
      bus.unsubscribe('DISK_UPDATED', onDataEvent);
      bus.unsubscribe('PROCESS_UPDATED', onDataEvent);
    };

    service = { registry, manager, runtime, persisted: database !== null };
    log.info('dashboard platform started', {
      dashboard: dashboard.name,
      widgets: layout.widgets.length,
      persisted: database !== null,
    });
    return service;
  })();
  return servicePromise;
}

/** The running dashboard service (null before initDashboardService resolves). */
export function getDashboardService(): DashboardServiceRuntime | null {
  return service;
}

/** Test seam: stop the runtime, drop subscriptions and live state. */
export function resetDashboardServiceForTests(): void {
  detachBus?.();
  detachBus = null;
  service?.runtime.destroy();
  service = null;
  servicePromise = null;
  useDashboardStore.getState().reset();
}
