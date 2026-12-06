import { describe, expect, it } from 'vitest';
import {
  computeSystemHealth,
  cpuFactor,
  diskFactor,
  memoryFactor,
  scorePercent,
} from './health';
import type { HealthThresholds, MonitoringSample } from '@titan/types';
import { DEFAULT_HEALTH_THRESHOLDS } from '@titan/types';

export function sample(overrides: Partial<MonitoringSample> = {}): MonitoringSample {
  return {
    source: 'web-runtime',
    collectedAt: 1_000,
    collectionMs: 2,
    cpu: { usagePercent: 20, perCore: null, loadAverages: null },
    memory: { usageMb: 8_192, totalMb: 16_384, availableMb: 8_192, swapUsageMb: 0, swapTotalMb: 0 },
    disks: [
      { id: 'origin-storage', label: 'Origin storage', totalBytes: 1_000, usedBytes: 500, usagePercent: 50 },
    ],
    processes: [
      { id: 'titan.welcome', name: 'Welcome', cpuPercent: null, memoryBytes: null, status: 'running', uptimeMs: 500 },
    ],
    network: { inKbps: 12, outKbps: 4 },
    temperature: null,
    ...overrides,
  };
}

describe('scorePercent (009 sections 28, 33)', () => {
  it('is perfect below the warn threshold and zero at critical', () => {
    expect(scorePercent(10, 80, 95)).toBe(100);
    expect(scorePercent(80, 80, 95)).toBe(100);
    expect(scorePercent(95, 80, 95)).toBe(0);
    expect(scorePercent(87.5, 80, 95)).toBe(50);
  });
});

describe('health factors', () => {
  const thresholds: HealthThresholds = DEFAULT_HEALTH_THRESHOLDS;

  it('scores cpu, memory and the worst disk', () => {
    expect(cpuFactor(sample().cpu, thresholds).score).toBe(100);
    expect(memoryFactor(sample().memory, thresholds).detail).toContain('8192 / 16384 MB');

    const hot = sample({
      cpu: { usagePercent: 97, perCore: [97], loadAverages: [4] },
      memory: { usageMb: 16_000, totalMb: 16_384, availableMb: 384, swapUsageMb: 0, swapTotalMb: 0 },
      disks: [
        { id: 'a', label: 'Disk A', totalBytes: 100, usedBytes: 50, usagePercent: 40 },
        { id: 'b', label: 'Disk B', totalBytes: 100, usedBytes: 98, usagePercent: 98 },
      ],
    });
    expect(cpuFactor(hot.cpu, thresholds).score).toBe(0);
    expect(diskFactor(hot.disks, thresholds).detail).toContain('Disk B');
    expect(memoryFactor(hot.memory, thresholds).score).toBe(0);
  });

  it('stays neutral when a metric is not measurable', () => {
    expect(
      memoryFactor({ usageMb: null, totalMb: null, availableMb: null, swapUsageMb: null, swapTotalMb: null }, DEFAULT_HEALTH_THRESHOLDS)
        .score,
    ).toBe(100);
    expect(diskFactor([], DEFAULT_HEALTH_THRESHOLDS).detail).toContain('not measurable');
  });
});

describe('computeSystemHealth (009 section 33)', () => {
  it('produces a 0-100 score with weighted factors and a status band', () => {
    const healthy = computeSystemHealth(sample());
    expect(healthy.score).toBe(100);
    expect(healthy.status).toBe('good');
    expect(healthy.factors.map((factor) => factor.label)).toEqual(['CPU', 'Memory', 'Disk']);
    expect(healthy.evaluatedAt).toBe(1_000);

    const critical = computeSystemHealth(
      sample({
        cpu: { usagePercent: 99, perCore: null, loadAverages: null },
        memory: { usageMb: 16_300, totalMb: 16_384, availableMb: 84, swapUsageMb: 0, swapTotalMb: 0 },
        disks: [{ id: 'x', label: 'X', totalBytes: 10, usedBytes: 10, usagePercent: 99 }],
      }),
    );
    expect(critical.score).toBe(0);
    expect(critical.status).toBe('critical');

    const mid = computeSystemHealth(
      sample({
        cpu: { usagePercent: 88, perCore: null, loadAverages: null },
        memory: { usageMb: 9_000, totalMb: 16_384, availableMb: 7_384, swapUsageMb: 0, swapTotalMb: 0 },
      }),
    );
    expect(mid.status).toBe(mid.score >= 80 ? 'good' : 'warn');
    expect(mid.score).toBeGreaterThan(0);
    expect(mid.score).toBeLessThan(100);
  });
});
