import {
  DEFAULT_HEALTH_THRESHOLDS,
  type CpuMetrics,
  type DiskSample,
  type HealthFactor,
  type HealthStatus,
  type HealthThresholds,
  type MemoryMetrics,
  type MonitoringSample,
  type SystemHealth,
} from '@titan/types';

/**
 * System health score, 0-100 (009 sections 28, 33): weighted factors over
 * CPU, memory and the worst disk, with the documented threshold bands.
 */

/** Score one 0-100 percentage against warn/critical thresholds. */
export function scorePercent(value: number, warn: number, critical: number): number {
  if (value <= warn) return 100;
  if (value >= critical) return 0;
  // Linear decay between the warn and critical thresholds.
  return Math.round(100 - ((value - warn) / (critical - warn)) * 100);
}

function classify(score: number): HealthStatus {
  if (score >= 80) return 'good';
  if (score >= 60) return 'warn';
  return 'critical';
}

/** CPU factor (009 section 7). */
export function cpuFactor(cpu: CpuMetrics, thresholds: HealthThresholds): HealthFactor {
  const score = scorePercent(cpu.usagePercent, thresholds.cpuWarnPercent, thresholds.cpuCriticalPercent);
  return {
    label: 'CPU',
    score,
    detail: `utilization ${cpu.usagePercent.toFixed(1)}% (warn ${thresholds.cpuWarnPercent}%, critical ${thresholds.cpuCriticalPercent}%)`,
  };
}

/** Memory factor (009 section 8); neutral when the runtime cannot measure. */
export function memoryFactor(
  memory: MemoryMetrics,
  thresholds: HealthThresholds,
): HealthFactor {
  if (memory.usageMb === null || memory.totalMb === null || memory.totalMb <= 0) {
    return { label: 'Memory', score: 100, detail: 'not measurable in this runtime' };
  }
  const percent = (memory.usageMb / memory.totalMb) * 100;
  const score = scorePercent(percent, thresholds.memoryWarnPercent, thresholds.memoryCriticalPercent);
  return {
    label: 'Memory',
    score,
    detail: `${Math.round(memory.usageMb)} / ${Math.round(memory.totalMb)} MB (${percent.toFixed(1)}%)`,
  };
}

/** Disk factor: the worst-mounted volume wins (009 section 9). */
export function diskFactor(disks: readonly DiskSample[], thresholds: HealthThresholds): HealthFactor {
  const measured = disks.filter((disk) => disk.usagePercent !== null);
  if (measured.length === 0) {
    return { label: 'Disk', score: 100, detail: 'not measurable in this runtime' };
  }
  const worst = measured.reduce((acc, disk) => (disk.usagePercent! > acc.usagePercent! ? disk : acc));
  const score = scorePercent(
    worst.usagePercent!,
    thresholds.diskWarnPercent,
    thresholds.diskCriticalPercent,
  );
  return {
    label: 'Disk',
    score,
    detail: `${worst.label} at ${worst.usagePercent!.toFixed(1)}% (highest of ${measured.length})`,
  };
}

/** Compute the aggregate system health for one sample (009 section 33). */
export function computeSystemHealth(
  sample: MonitoringSample,
  thresholds: HealthThresholds = DEFAULT_HEALTH_THRESHOLDS,
): SystemHealth {
  const factors: readonly HealthFactor[] = [
    cpuFactor(sample.cpu, thresholds),
    memoryFactor(sample.memory, thresholds),
    diskFactor(sample.disks, thresholds),
  ];
  // Weighted: CPU 40%, memory 40%, disk 20% - CPU and RAM are the
  // spec's High CPU / High RAM alert triggers (009 section 28).
  const score = Math.round(
    factors[0]!.score * 0.4 + factors[1]!.score * 0.4 + factors[2]!.score * 0.2,
  );
  return {
    score: Math.max(0, Math.min(100, score)),
    status: classify(score),
    factors,
    evaluatedAt: sample.collectedAt,
  };
}
