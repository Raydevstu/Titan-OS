import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardLayoutDocument, RefreshPolicy, WidgetInstanceInfo } from '@titan/types';
import { WidgetRegistry } from './registry';
import { buildLayout } from './layout';
import { WidgetRuntime } from './runtime';

describe('WidgetRuntime - lifecycle & refresh policies (011 sections 18-19, 27)', () => {
  let registry: WidgetRegistry;

  beforeEach(() => {
    vi.useFakeTimers();
    registry = new WidgetRegistry();
    registry.register({
      type: 'metrics.cpu',
      title: 'CPU Usage',
      description: 'Live CPU utilization',
      category: 'metrics',
      icon: 'cpu',
      dataSources: ['monitoring'],
      defaultSize: { w: 6, h: 2 },
      defaultRefresh: 'realtime',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function layout(policies: Record<string, RefreshPolicy>): DashboardLayoutDocument {
    return buildLayout(
      Object.entries(policies).map(([id, refreshPolicy], index) => ({
        id,
        widgetType: 'metrics.cpu',
        position: { x: (index * 6) % 12, y: Math.floor((index * 6) / 12) },
        size: { w: 6, h: 2 },
        refreshPolicy,
      })),
    );
  }

  it('walks the lifecycle: created -> initialized -> active -> destroyed', () => {
    const snapshots: WidgetInstanceInfo[][] = [];
    const runtime = new WidgetRuntime({
      registry,
      onTick: () => undefined,
      onSnapshot: (widgets) => snapshots.push([...widgets]),
    });
    runtime.applyLayout(layout({ a: 'realtime' }));
    expect(snapshots.at(-1)?.[0]?.state).toBe('initialized');
    runtime.start();
    expect(runtime.snapshot()[0]?.state).toBe('active');
    runtime.destroy();
    expect(runtime.snapshot()).toEqual([]);
    expect(snapshots.length).toBeGreaterThanOrEqual(3);
  });

  it('isolates unregistered widget types in the error state', () => {
    const runtime = new WidgetRuntime({ registry, onTick: () => undefined });
    runtime.applyLayout(
      buildLayout([
        {
          id: 'ghost',
          widgetType: 'metrics.ghost',
          position: { x: 0, y: 0 },
          size: { w: 6, h: 2 },
          refreshPolicy: 'realtime',
        },
      ]),
    );
    const ghost = runtime.snapshot()[0]!;
    expect(ghost.state).toBe('error');
    expect(ghost.error).toContain('not registered');
    expect(ghost.title).toBe('metrics.ghost');
  });

  it('realtime widgets tick on data events and report refresh handling', () => {
    const ticks: Array<{ id: string; policy: RefreshPolicy }> = [];
    const runtime = new WidgetRuntime({
      registry,
      onTick: (id, policy) => {
        ticks.push({ id, policy });
        // The shell measures and reports back (011 section 38).
        runtime.reportRefresh(id, 12);
      },
    });
    runtime.applyLayout(layout({ a: 'realtime', b: 'manual' }));
    runtime.start();

    runtime.notifyDataEvent();
    expect(ticks).toEqual([{ id: 'a', policy: 'realtime' }]);
    // The manual widget does not tick on data events.
    expect(ticks.some((tick) => tick.id === 'b')).toBe(false);

    const a = runtime.snapshot().find((entry) => entry.id === 'a')!;
    expect(a.refreshCount).toBe(1);
    expect(a.lastRefreshMs).toBe(12);
    expect(a.lastRefreshAt).not.toBeNull();

    // A failed refresh is recorded but never stops the widget.
    runtime.reportRefresh('a', 4, false);
    expect(runtime.snapshot().find((entry) => entry.id === 'a')?.error).toBe('refresh failed');
    runtime.reportRefresh('a', 4, true);
    expect(runtime.snapshot().find((entry) => entry.id === 'a')?.error).toBeNull();
  });

  it('manual refresh fires only on demand', () => {
    const ticks: string[] = [];
    const runtime = new WidgetRuntime({ registry, onTick: (id) => ticks.push(id) });
    runtime.applyLayout(layout({ m: 'manual' }));
    runtime.start();
    expect(ticks).toEqual([]);
    expect(runtime.refresh('m')).toBe(true);
    expect(ticks).toEqual(['m']);
    expect(runtime.refresh('missing')).toBe(false);
  });

  it('interval policies tick on their schedule', () => {
    const ticks: string[] = [];
    const runtime = new WidgetRuntime({ registry, onTick: (id) => ticks.push(id) });
    runtime.applyLayout(layout({ slow: '5s', fast: '1s' }));
    runtime.start();

    vi.advanceTimersByTime(1_000);
    expect(ticks.filter((id) => id === 'fast')).toHaveLength(1);
    expect(ticks.filter((id) => id === 'slow')).toHaveLength(0);

    vi.advanceTimersByTime(4_000);
    expect(ticks.filter((id) => id === 'fast')).toHaveLength(5);
    expect(ticks.filter((id) => id === 'slow')).toHaveLength(1);

    // Stopping the runtime clears every timer.
    runtime.stop();
    const before = ticks.length;
    vi.advanceTimersByTime(10_000);
    expect(ticks.length).toBe(before);
    expect(runtime.snapshot().every((entry) => entry.state === 'initialized')).toBe(true);
  });

  it('changing the refresh policy re-arms the timer', () => {
    const ticks: string[] = [];
    const runtime = new WidgetRuntime({ registry, onTick: (id) => ticks.push(id) });
    runtime.applyLayout(layout({ w: 'realtime' }));
    runtime.start();

    runtime.setRefreshPolicy('w', '1s');
    expect(runtime.snapshot()[0]?.refreshPolicy).toBe('1s');
    // Data events no longer tick the widget.
    runtime.notifyDataEvent();
    expect(ticks).toEqual([]);
    vi.advanceTimersByTime(1_000);
    expect(ticks).toEqual(['w']);
  });

  it('keeps refresh counters when the layout is re-applied', () => {
    const runtime = new WidgetRuntime({ registry, onTick: (id) => runtime.reportRefresh(id, 5) });
    runtime.applyLayout(layout({ keep: 'realtime', drop: 'realtime' }));
    runtime.start();
    runtime.notifyDataEvent();
    expect(runtime.stats().totalRefreshes).toBe(2);

    runtime.applyLayout(layout({ keep: 'realtime' }));
    const kept = runtime.snapshot().find((entry) => entry.id === 'keep')!;
    expect(kept.refreshCount).toBe(1);
    expect(runtime.snapshot().some((entry) => entry.id === 'drop')).toBe(false);

    // Totals count current widgets only; keep's counter survived the re-layout.
    expect(runtime.stats()).toEqual({
      activeWidgets: 1,
      totalRefreshes: 1,
      averageRefreshMs: 5,
    });
  });
});
