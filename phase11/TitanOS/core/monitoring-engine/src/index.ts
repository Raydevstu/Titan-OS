/**
 * @titan/core-monitoring-engine - the Phase 5 monitoring platform
 * (009-Monitoring-and-Observability-Engine-Spec): collectors, the
 * sampling engine, health scoring and the historical-storage port.
 */
export { MonitoringError, CollectorError, SampleValidationError } from './errors';
export type { MetricCollector } from './collector';
export {
  computeSystemHealth,
  cpuFactor,
  diskFactor,
  memoryFactor,
  scorePercent,
} from './health';
export { MonitoringEngine } from './engine';
export {
  DEFAULT_SAMPLE_INTERVAL_MS,
  DEFAULT_HISTORY_LIMIT,
  DEFAULT_PERSIST_EVERY,
} from './engine';
export type { MonitoringEngineOptions, MonitoringEngineStats } from './engine';
export { InMemoryMetricSink, rawRetentionCutoff, topProcesses } from './sink';
export type { MetricSink } from './sink';
