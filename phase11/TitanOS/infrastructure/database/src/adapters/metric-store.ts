/**
 * SqliteMetricStore - the Phase 5 swap point for the core
 * monitoring-engine's MetricSink contract (009 sections 21, 27): one
 * appendSample persists the system row plus its process rows to
 * system_metrics / process_metrics (migration 0007).
 *
 * TypeScript structural typing keeps the layering clean: this adapter
 * satisfies core's MetricSink interface without infrastructure
 * importing core (007 section 2) - the same pattern as the Phase 3
 * SessionStorage and the Phase 4 PluginStore.
 */
import type { MonitoringSample } from '@titan/types';
import type { MetricRepository } from '../repositories/metric_repository';

export class SqliteMetricStore {
  constructor(private readonly repository: MetricRepository) {}

  /** Persist one validated sample (system row + process rows). */
  appendSample(sample: MonitoringSample): void {
    this.repository.appendSample(sample);
  }

  /** Drop rows older than the cutoff; returns removed system rows. */
  pruneBefore(cutoff: number): number {
    return this.repository.pruneBefore(cutoff);
  }
}
