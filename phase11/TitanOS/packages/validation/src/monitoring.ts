import { z } from 'zod';
import { DEFAULT_HEALTH_THRESHOLDS } from '@titan/types';

/**
 * Monitoring pipeline validation (009 sections 22, 24): collector output
 * is untrusted input - every sample passes the schema before it reaches
 * the engine's history, the event bus or the storage layer.
 */

const nullableNumber = z.number().nullable();

export const cpuMetricsSchema = z.object({
  usagePercent: z.number().min(0).max(100),
  perCore: z.array(z.number().min(0).max(100)).nullable(),
  loadAverages: z.array(z.number()).nullable(),
});

export const memoryMetricsSchema = z.object({
  usageMb: nullableNumber,
  totalMb: nullableNumber,
  availableMb: nullableNumber,
  swapUsageMb: nullableNumber,
  swapTotalMb: nullableNumber,
});

export const diskSampleSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(120),
  totalBytes: nullableNumber,
  usedBytes: nullableNumber,
  usagePercent: z.number().min(0).max(100).nullable(),
});

export const runtimeProcessSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  cpuPercent: z.number().min(0).max(100).nullable(),
  memoryBytes: nullableNumber,
  status: z.string().max(60).nullable(),
  uptimeMs: z.number().int().min(0).nullable(),
});

export const networkMetricsSchema = z.object({
  inKbps: nullableNumber,
  outKbps: nullableNumber,
});

export const monitoringSampleSchema = z
  .object({
    source: z.enum(['desktop-sysinfo', 'web-runtime']),
    collectedAt: z.number().int().positive(),
    collectionMs: z.number().min(0),
    cpu: cpuMetricsSchema,
    memory: memoryMetricsSchema,
    disks: z.array(diskSampleSchema).max(32),
    processes: z.array(runtimeProcessSchema).max(200),
    network: networkMetricsSchema,
    temperature: nullableNumber,
  })
  .strict();

export const healthThresholdsSchema = z
  .object({
    cpuWarnPercent: z.number().min(1).max(100),
    cpuCriticalPercent: z.number().min(1).max(100),
    memoryWarnPercent: z.number().min(1).max(100),
    memoryCriticalPercent: z.number().min(1).max(100),
    diskWarnPercent: z.number().min(1).max(100),
    diskCriticalPercent: z.number().min(1).max(100),
  })
  .default(DEFAULT_HEALTH_THRESHOLDS);

/** Summary snapshot persisted to system_metrics (004 monitoring schema). */
export const systemMetricsRowSchema = z.object({
  timestamp: z.number().int().positive(),
  cpu_usage: z.number().min(0).max(100),
  ram_usage: nullableNumber,
  disk_usage: nullableNumber,
  gpu_usage: nullableNumber,
  network_in: nullableNumber,
  network_out: nullableNumber,
  temperature: nullableNumber,
});
