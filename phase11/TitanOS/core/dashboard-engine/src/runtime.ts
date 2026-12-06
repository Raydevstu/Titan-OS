import type {
  DashboardLayoutDocument,
  DashboardLayoutWidget,
  EpochMs,
  RefreshPolicy,
  WidgetDescriptor,
  WidgetInstanceInfo,
  WidgetInstanceState,
  DashboardRuntimeStats,
} from '@titan/types';
import { REFRESH_INTERVAL_MS } from '@titan/types';
import type { WidgetRegistry } from './registry';

/** Fired every time a widget's refresh policy triggers (011 section 27). */
export type WidgetTickHandler = (widgetId: string, policy: RefreshPolicy) => void;

/** Emitted after any runtime state change (lifecycle, tick, policy). */
export type WidgetSnapshotHandler = (widgets: readonly WidgetInstanceInfo[]) => void;

export interface WidgetRuntimeOptions {
  readonly registry: WidgetRegistry;
  /** The shell binds tick handlers to data sources and reports back. */
  readonly onTick: WidgetTickHandler;
  readonly onSnapshot?: WidgetSnapshotHandler;
  /** Injectable clock for deterministic tests. */
  readonly clock?: () => number;
}

interface RuntimeEntry {
  widget: DashboardLayoutWidget;
  descriptor: WidgetDescriptor | null;
  state: WidgetInstanceState;
  refreshCount: number;
  lastRefreshAt: EpochMs | null;
  lastRefreshMs: number | null;
  error: string | null;
  timer: ReturnType<typeof setInterval> | null;
}

/**
 * WidgetRuntime - the lifecycle and refresh scheduler of the Dashboard
 * Engine (011 sections 4, 18, 19, 27):
 *
 *  - applyLayout() reconciles placed widgets with the persisted layout
 *    document (create -> initialize -> active; destroy removed widgets),
 *    keeping refresh counters of surviving widgets across re-layouts.
 *  - start()/stop() arm and clear the per-widget refresh timers;
 *    'realtime' widgets tick on notifyDataEvent() (streamed data), the
 *    interval policies tick on their timer, 'manual' only on refresh().
 *  - reportRefresh() records handling time and failures; a failing or
 *    unregistered widget is isolated (state 'error') - one bad widget
 *    never stops the dashboard (011 section 38).
 */
export class WidgetRuntime {
  private readonly entries = new Map<string, RuntimeEntry>();
  private readonly registry: WidgetRegistry;
  private readonly onTick: WidgetTickHandler;
  private readonly onSnapshot: WidgetSnapshotHandler | null;
  private readonly clock: () => number;
  private running = false;

  constructor(options: WidgetRuntimeOptions) {
    this.registry = options.registry;
    this.onTick = options.onTick;
    this.onSnapshot = options.onSnapshot ?? null;
    this.clock = options.clock ?? Date.now;
  }

  /** Reconcile the runtime with a (new) layout document. */
  applyLayout(layout: DashboardLayoutDocument): void {
    const next = new Set(layout.widgets.map((widget) => widget.id));
    for (const [id, entry] of this.entries) {
      if (!next.has(id)) {
        this.clearTimer(entry);
        this.entries.delete(id);
      }
    }
    for (const widget of layout.widgets) {
      const existing = this.entries.get(widget.id);
      if (existing) {
        existing.widget = widget;
        const descriptor = this.registry.get(widget.widgetType);
        existing.descriptor = descriptor;
        if (!descriptor) {
          existing.state = 'error';
          existing.error = `Widget type "${widget.widgetType}" is not registered`;
        }
        continue;
      }
      // Lifecycle (011 section 18): create -> initialize.
      const entry: RuntimeEntry = {
        widget,
        descriptor: null,
        state: 'created',
        refreshCount: 0,
        lastRefreshAt: null,
        lastRefreshMs: null,
        error: null,
        timer: null,
      };
      this.entries.set(widget.id, entry);
      this.initialize(entry);
    }
    if (this.running) this.armTimers();
    this.emitSnapshot();
  }

  /** Activate every placed widget and arm refresh timers. */
  start(): void {
    this.running = true;
    for (const entry of this.entries.values()) {
      if (entry.state === 'initialized' || entry.state === 'created') entry.state = 'active';
    }
    this.armTimers();
    this.emitSnapshot();
  }

  /** Pause the runtime: timers clear, widgets return to 'initialized'. */
  stop(): void {
    this.running = false;
    for (const entry of this.entries.values()) {
      this.clearTimer(entry);
      if (entry.state === 'active') entry.state = 'initialized';
    }
    this.emitSnapshot();
  }

  /** A data event arrived: every 'realtime' widget ticks (011 sections 26-27). */
  notifyDataEvent(): void {
    for (const entry of this.entries.values()) {
      if (entry.widget.refreshPolicy === 'realtime' && entry.state === 'active') {
        this.fire(entry);
      }
    }
  }

  /** Manual refresh (policy 'manual', or a user-forced refresh). */
  refresh(widgetId: string): boolean {
    const entry = this.entries.get(widgetId);
    if (!entry || entry.state !== 'active') return false;
    this.fire(entry);
    return true;
  }

  /** Change a widget's refresh policy and re-arm its timer (011 section 27). */
  setRefreshPolicy(widgetId: string, policy: RefreshPolicy): boolean {
    const entry = this.entries.get(widgetId);
    if (!entry) return false;
    entry.widget = { ...entry.widget, refreshPolicy: policy };
    if (this.running) this.armTimer(entry);
    this.emitSnapshot();
    return true;
  }

  /** The shell reports tick handling time back to the runtime (011 section 38). */
  reportRefresh(widgetId: string, durationMs: number, ok = true): void {
    const entry = this.entries.get(widgetId);
    if (!entry) return;
    entry.lastRefreshAt = this.clock();
    entry.lastRefreshMs = Math.max(0, Math.round(durationMs));
    entry.refreshCount += 1;
    if (!ok) {
      entry.error = 'refresh failed';
    } else if (entry.error === 'refresh failed') {
      entry.error = null;
    }
    this.emitSnapshot();
  }

  /** Live snapshot of every placed widget, in layout order. */
  snapshot(): readonly WidgetInstanceInfo[] {
    return [...this.entries.values()].map((entry) => this.toInfo(entry));
  }

  /** Aggregate refresh statistics (011 section 38). */
  stats(): DashboardRuntimeStats {
    let refreshes = 0;
    let durationTotal = 0;
    let timed = 0;
    let active = 0;
    for (const entry of this.entries.values()) {
      refreshes += entry.refreshCount;
      if (entry.lastRefreshMs !== null) {
        durationTotal += entry.lastRefreshMs;
        timed += 1;
      }
      if (entry.state === 'active') active += 1;
    }
    return {
      activeWidgets: active,
      totalRefreshes: refreshes,
      averageRefreshMs: timed === 0 ? 0 : Math.round(durationTotal / timed),
    };
  }

  /** Stop everything and mark all widgets destroyed (011 section 18). */
  destroy(): void {
    this.stop();
    for (const entry of this.entries.values()) {
      entry.state = 'destroyed';
    }
    this.emitSnapshot();
    this.entries.clear();
  }

  /** Resolve the descriptor for a fresh entry (lifecycle: initialize). */
  private initialize(entry: RuntimeEntry): void {
    const descriptor = this.registry.get(entry.widget.widgetType);
    entry.descriptor = descriptor;
    if (!descriptor) {
      entry.state = 'error';
      entry.error = `Widget type "${entry.widget.widgetType}" is not registered`;
      return;
    }
    entry.state = this.running ? 'active' : 'initialized';
  }

  private fire(entry: RuntimeEntry): void {
    this.onTick(entry.widget.id, entry.widget.refreshPolicy);
  }

  private armTimers(): void {
    for (const entry of this.entries.values()) {
      this.armTimer(entry);
    }
  }

  private armTimer(entry: RuntimeEntry): void {
    this.clearTimer(entry);
    if (entry.state !== 'active') return;
    const interval = REFRESH_INTERVAL_MS[entry.widget.refreshPolicy as '1s' | '5s' | '30s'];
    if (interval === undefined) return;
    const widgetId = entry.widget.id;
    entry.timer = setInterval(() => {
      const current = this.entries.get(widgetId);
      if (current && current.state === 'active') this.fire(current);
    }, interval);
  }

  private clearTimer(entry: RuntimeEntry): void {
    if (entry.timer !== null) {
      clearInterval(entry.timer);
      entry.timer = null;
    }
  }

  private toInfo(entry: RuntimeEntry): WidgetInstanceInfo {
    return {
      id: entry.widget.id,
      widgetType: entry.widget.widgetType,
      title: entry.descriptor?.title ?? entry.widget.widgetType,
      state: entry.state,
      config: entry.widget.config ?? null,
      position: entry.widget.position,
      size: entry.widget.size,
      refreshPolicy: entry.widget.refreshPolicy,
      refreshCount: entry.refreshCount,
      lastRefreshAt: entry.lastRefreshAt,
      lastRefreshMs: entry.lastRefreshMs,
      error: entry.error,
    };
  }

  private emitSnapshot(): void {
    this.onSnapshot?.(this.snapshot());
  }
}
