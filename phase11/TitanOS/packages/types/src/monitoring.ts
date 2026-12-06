import type { EpochMs } from './common';

/**
 * System metrics snapshot streamed by the monitoring pipeline.
 * The Phase 5 monitoring platform publishes these on CPU_UPDATED /
 * RAM_UPDATED / DISK_UPDATED events; types ship early so the shell
 * status bar can bind to them today.
 */
export interface SystemMetricsSnapshot {
  readonly cpuUsage: number;
  readonly ramUsageMb: number;
  readonly ramTotalMb: number;
  readonly diskUsagePercent: number;
  readonly gpuUsage: number | null;
  readonly networkInKbps: number;
  readonly networkOutKbps: number;
  readonly temperature: number | null;
  readonly timestamp: EpochMs;
}

/** Rolling live metrics the status bar renders (segment appears once data flows). */
export interface LiveMetrics {
  readonly cpu: number | null;
  readonly ramMb: number | null;
  readonly ramTotalMb: number | null;
  readonly updatedAt: EpochMs | null;
}

/**
 * Phase 5 monitoring platform (009-Monitoring-and-Observability-Engine-Spec).
 * One MonitoringSample is the aggregate a collector produces each tick;
 * the engine validates it, streams the canonical events, keeps history
 * and hands it to the persistence sink.
 */

/** Where a sample was measured (009 section 2: system sources). */
export type MonitoringSource = 'desktop-sysinfo' | 'web-runtime';

/** CPU metrics (009 section 7). */
export interface CpuMetrics {
  /** Total utilization estimate, 0-100. */
  readonly usagePercent: number;
  /** Per-core utilization when the runtime exposes it (desktop). */
  readonly perCore: readonly number[] | null;
  /** Load averages (1/5/15) when the runtime exposes them. */
  readonly loadAverages: readonly number[] | null;
}

/** Memory metrics (009 section 8). Null when the runtime cannot measure. */
export interface MemoryMetrics {
  readonly usageMb: number | null;
  readonly totalMb: number | null;
  readonly availableMb: number | null;
  readonly swapUsageMb: number | null;
  readonly swapTotalMb: number | null;
}

/** One mounted volume / storage scope (009 section 9). */
export interface DiskSample {
  /** Mount point (desktop) or storage scope id (web: origin-storage). */
  readonly id: string;
  readonly label: string;
  readonly totalBytes: number | null;
  readonly usedBytes: number | null;
  readonly usagePercent: number | null;
}

/** One tracked process (009 section 12). CPU/memory null when unmeasurable. */
export interface RuntimeProcess {
  /** OS pid (desktop) or runtime entity id (web: app id). */
  readonly id: string;
  readonly name: string;
  readonly cpuPercent: number | null;
  readonly memoryBytes: number | null;
  readonly status: string | null;
  readonly uptimeMs: number | null;
}

/** Network throughput since the previous sample (009 section 10). */
export interface NetworkMetrics {
  readonly inKbps: number | null;
  readonly outKbps: number | null;
}

/** The aggregate one collector tick produces (009 sections 7-12). */
export interface MonitoringSample {
  readonly source: MonitoringSource;
  readonly collectedAt: EpochMs;
  /** How long the collection itself took (009 section 39: <5 ms target). */
  readonly collectionMs: number;
  readonly cpu: CpuMetrics;
  readonly memory: MemoryMetrics;
  readonly disks: readonly DiskSample[];
  readonly processes: readonly RuntimeProcess[];
  readonly network: NetworkMetrics;
  readonly temperature: number | null;
}

/** Health score status band (009 section 33). */
export type HealthStatus = 'good' | 'warn' | 'critical';

/** One contributing factor to the system health score. */
export interface HealthFactor {
  readonly label: string;
  readonly score: number;
  readonly detail: string;
}

/** System health score, 0-100 (009 sections 28, 33). */
export interface SystemHealth {
  readonly score: number;
  readonly status: HealthStatus;
  readonly factors: readonly HealthFactor[];
  readonly evaluatedAt: EpochMs;
}

/** Thresholds used by the health scorer; defaults mirror 009 section 28. */
export interface HealthThresholds {
  readonly cpuWarnPercent: number;
  readonly cpuCriticalPercent: number;
  readonly memoryWarnPercent: number;
  readonly memoryCriticalPercent: number;
  readonly diskWarnPercent: number;
  readonly diskCriticalPercent: number;
}

export const DEFAULT_HEALTH_THRESHOLDS: HealthThresholds = {
  cpuWarnPercent: 80,
  cpuCriticalPercent: 95,
  memoryWarnPercent: 85,
  memoryCriticalPercent: 95,
  diskWarnPercent: 90,
  diskCriticalPercent: 97,
};

/** Payload of the RAM_UPDATED event (status-bar contract, frozen in Phase 2). */
export interface RamUpdatedPayload {
  readonly usageMb: number;
  readonly totalMb: number;
}

/** Payload of the DISK_UPDATED event. */
export interface DiskUpdatedPayload {
  readonly disks: readonly DiskSample[];
}

/** Payload of the PROCESS_UPDATED event. */
export interface ProcessUpdatedPayload {
  readonly processes: readonly RuntimeProcess[];
}

/** Retention: raw samples are pruned after 30 days (009 section 26). */
export const RAW_METRIC_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
