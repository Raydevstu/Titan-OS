import type { EpochMs, MonitoringSample, RuntimeProcess } from '@titan/types';
import { RAW_METRIC_RETENTION_MS } from '@titan/types';

/**
 * MetricSink - the persistence port for the monitoring pipeline (009
 * sections 21, 27: Historical Store -> system_metrics / process_metrics).
 * Core defines the contract; infrastructure ships the SQLite
 * implementation (migration 0007) - the same swap-point pattern as the
 * Phase 3 SessionStorage and the Phase 4 PluginStore.
 */
export interface MetricSink {
  /** Persist one validated sample (rows in system_metrics + process_metrics). */
  appendSample(sample: MonitoringSample): void;
  /** Drop samples older than the cutoff; returns the removed sample count. */
  pruneBefore(cutoff: EpochMs): number;
}

/** In-memory sink (tests, and the no-database fallback at boot). */
export class InMemoryMetricSink implements MetricSink {
  private samples: MonitoringSample[] = [];

  appendSample(sample: MonitoringSample): void {
    this.samples.push(sample);
  }

  pruneBefore(cutoff: EpochMs): number {
    const keep = this.samples.filter((sample) => sample.collectedAt >= cutoff);
    const removed = this.samples.length - keep.length;
    this.samples = keep;
    return removed;
  }

  /** Newest-first stored samples (diagnostics, tests). */
  list(limit = 20): readonly MonitoringSample[] {
    return this.samples.slice(-limit).reverse();
  }
}

/** Default raw-sample retention window (009 section 26: 30 days). */
export function rawRetentionCutoff(now: EpochMs = Date.now()): EpochMs {
  return now - RAW_METRIC_RETENTION_MS;
}

/** Reduce a sample to the top processes by CPU then memory (009 section 12). */
export function topProcesses(
  processes: readonly RuntimeProcess[],
  limit = 10,
): readonly RuntimeProcess[] {
  return [...processes]
    .sort((a, b) => (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1) || (b.memoryBytes ?? -1) - (a.memoryBytes ?? -1))
    .slice(0, limit);
}
