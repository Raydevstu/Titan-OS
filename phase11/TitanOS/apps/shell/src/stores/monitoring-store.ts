import { create } from 'zustand';
import type { EventBusStats, MonitoringSample, SystemHealth } from '@titan/types';
import type { MonitoringEngineStats } from '@titan/core-monitoring-engine';

/** How many recent samples the sparkline series keep (1 s ticks). */
const SERIES_LIMIT = 60;

export interface MonitoringState {
  readonly latest: MonitoringSample | null;
  readonly health: SystemHealth | null;
  /** Newest-last CPU utilization series for the live sparkline. */
  readonly cpuSeries: readonly number[];
  /** Newest-last memory usage (MB) series. */
  readonly ramSeries: readonly number[];
  readonly engineStats: MonitoringEngineStats | null;
  readonly busStats: EventBusStats | null;
  readonly updatedAt: number | null;
  apply(
    sample: MonitoringSample,
    health: SystemHealth,
    engineStats: MonitoringEngineStats,
    busStats: EventBusStats,
  ): void;
  reset(): void;
}

/**
 * monitoringStore - the reactive surface for the System Monitor app and
 * the status bar (009 section 34: dashboard streaming, 1 s updates).
 * The monitoring service pushes every validated sample in.
 */
export const useMonitoringStore = create<MonitoringState>()((set) => ({
  latest: null,
  health: null,
  cpuSeries: [],
  ramSeries: [],
  engineStats: null,
  busStats: null,
  updatedAt: null,
  apply: (sample, health, engineStats, busStats) =>
    set((state) => ({
      latest: sample,
      health,
      engineStats,
      busStats,
      updatedAt: sample.collectedAt,
      cpuSeries: pushSeries(state.cpuSeries, sample.cpu.usagePercent),
      ramSeries: pushSeries(state.ramSeries, sample.memory.usageMb ?? 0),
    })),
  reset: () =>
    set({
      latest: null,
      health: null,
      cpuSeries: [],
      ramSeries: [],
      engineStats: null,
      busStats: null,
      updatedAt: null,
    }),
}));

function pushSeries(series: readonly number[], value: number): readonly number[] {
  const next = [...series, value];
  return next.length > SERIES_LIMIT ? next.slice(next.length - SERIES_LIMIT) : next;
}
