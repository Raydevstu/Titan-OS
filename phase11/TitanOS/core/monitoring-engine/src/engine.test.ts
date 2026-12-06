import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonitoringSample } from '@titan/types';
import { CollectorError, SampleValidationError } from './errors';
import { InMemoryMetricSink, rawRetentionCutoff, topProcesses } from './sink';
import { MonitoringEngine } from './engine';
import type { MetricCollector } from './collector';

function makeSample(sequence: number): MonitoringSample {
  return {
    source: 'web-runtime',
    collectedAt: sequence,
    collectionMs: 2,
    cpu: { usagePercent: 10 + sequence, perCore: null, loadAverages: null },
    memory: { usageMb: 8_000, totalMb: 16_000, availableMb: 8_000, swapUsageMb: 0, swapTotalMb: 0 },
    disks: [{ id: 'origin-storage', label: 'Origin storage', totalBytes: 100, usedBytes: 50, usagePercent: 50 }],
    processes: [
      { id: `p${sequence}`, name: `Process ${sequence}`, cpuPercent: sequence, memoryBytes: 100, status: 'running', uptimeMs: 10 },
    ],
    network: { inKbps: 1, outKbps: 1 },
    temperature: null,
  };
}

function collectorWith(
  collect: (sequence: number) => MonitoringSample | Promise<MonitoringSample>,
): MetricCollector & { calls: () => number } {
  let sequence = 0;
  const impl: MetricCollector = {
    id: 'web-runtime',
    label: 'Test collector',
    collect: () => {
      sequence += 1;
      return collect(sequence);
    },
  };
  return Object.assign(impl, { calls: () => sequence });
}

describe('MonitoringEngine (009 sections 22, 25, 34)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function flush(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  it('samples immediately on start, then every interval', async () => {
    const collector = collectorWith((sequence) => makeSample(sequence));
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const engine = new MonitoringEngine({
      collector,
      intervalMs: 1000,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    engine.start();
    await flush();
    expect(engine.stats().samples).toBe(1);
    expect(engine.latest()?.cpu.usagePercent).toBe(11);

    await vi.advanceTimersByTimeAsync(1000);
    expect(engine.stats().samples).toBe(2);

    await vi.advanceTimersByTimeAsync(3000);
    expect(engine.stats().samples).toBe(5);
    engine.stop();
    expect(engine.running).toBe(false);
  });

  it('publishes the canonical events with the frozen payload contracts', async () => {
    const collector = collectorWith((sequence) => makeSample(sequence));
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const engine = new MonitoringEngine({
      collector,
      onEvent: (type, payload) => events.push({ type, payload }),
    });
    engine.start();
    await flush();
    engine.stop();

    const byType = new Map(events.map((event) => [event.type, event.payload]));
    expect(byType.get('CPU_UPDATED')).toMatchObject({
      cpuUsage: 11,
      ramUsageMb: 8_000,
      ramTotalMb: 16_000,
      diskUsagePercent: 50,
      timestamp: 1,
    });
    expect(byType.get('RAM_UPDATED')).toEqual({ usageMb: 8_000, totalMb: 16_000 });
    expect(byType.get('DISK_UPDATED')).toMatchObject({
      disks: [{ id: 'origin-storage', usagePercent: 50 }],
    });
    expect(byType.get('PROCESS_UPDATED')).toMatchObject({
      processes: [{ id: 'p1', name: 'Process 1' }],
    });
  });

  it('skips RAM_UPDATED when memory is not measurable (honest stream)', async () => {
    const collector = collectorWith(() => ({
      ...makeSample(1),
      memory: { usageMb: null, totalMb: null, availableMb: null, swapUsageMb: null, swapTotalMb: null },
    }));
    const types: string[] = [];
    const engine = new MonitoringEngine({
      collector,
      onEvent: (type) => types.push(type),
    });
    engine.start();
    await flush();
    engine.stop();
    expect(types).toContain('CPU_UPDATED');
    expect(types).not.toContain('RAM_UPDATED');
  });

  it('validates collector output and rejects invalid samples (009 section 22)', async () => {
    const collector = collectorWith((sequence) =>
      sequence === 1
        ? ({ ...makeSample(1), cpu: { usagePercent: 250, perCore: null, loadAverages: null } } as unknown as MonitoringSample)
        : makeSample(sequence),
    );
    const errors: unknown[] = [];
    const engine = new MonitoringEngine({
      collector,
      onError: (error) => errors.push(error),
    });
    engine.start();
    await flush();
    engine.stop();

    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(SampleValidationError);
    expect(engine.stats().samples).toBe(0);
    expect(engine.stats().errors).toBe(1);
    expect(engine.latest()).toBeNull();
  });

  it('isolates collector failures: the loop keeps running', async () => {
    const collector = collectorWith((sequence) => {
      if (sequence === 2) throw new Error('probe exploded');
      return makeSample(sequence);
    });
    const errors: unknown[] = [];
    const engine = new MonitoringEngine({
      collector,
      onError: (error) => errors.push(error),
    });
    engine.start();
    await vi.advanceTimersByTimeAsync(3000);
    engine.stop();

    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(CollectorError);
    // Ticks 1, 3, 4 succeeded; tick 2 failed.
    expect(engine.stats().samples).toBe(3);
    expect(engine.stats().errors).toBe(1);
    expect(engine.latest()?.collectedAt).toBe(4);
  });

  it('keeps a bounded history ring, newest-first', async () => {
    const collector = collectorWith((sequence) => makeSample(sequence));
    const engine = new MonitoringEngine({
      collector,
      intervalMs: 1000,
      historyLimit: 3,
    });
    engine.start();
    await vi.advanceTimersByTimeAsync(5000);
    engine.stop();

    // Ticks at 0..5000 ms -> 6 samples, ring keeps the last 3.
    expect(engine.history().length).toBeLessThanOrEqual(3);
    expect(engine.history()[0]?.collectedAt).toBe(6);
  });

  it('persists every Nth sample through the sink and prunes old rows', async () => {
    const collector = collectorWith((sequence) => makeSample(sequence));
    const sink = new InMemoryMetricSink();
    const engine = new MonitoringEngine({
      collector,
      intervalMs: 1000,
      persistEvery: 2,
      sink,
    });
    engine.start();
    await vi.advanceTimersByTimeAsync(6000);
    engine.stop();

    // 6 samples: ticks 2, 4, 6 persist.
    expect(engine.stats().persisted).toBe(3);
    expect(sink.list().length).toBe(3);

    const removed = sink.pruneBefore(rawRetentionCutoff(Date.now() + 40 * 24 * 60 * 60 * 1000));
    expect(removed).toBe(3);
  });

  it('computes and exposes the system health score', async () => {
    const collector = collectorWith(() => makeSample(1));
    const engine = new MonitoringEngine({ collector });
    expect(engine.currentHealth()).toBeNull();
    engine.start();
    await flush();
    engine.stop();
    expect(engine.currentHealth()?.score).toBe(100);
    expect(engine.currentHealth()?.status).toBe('good');
  });
});

describe('topProcesses (009 section 12)', () => {
  it('orders by cpu then memory and caps the list', () => {
    const processes = [
      { id: 'a', name: 'A', cpuPercent: 5, memoryBytes: 100, status: null, uptimeMs: null },
      { id: 'b', name: 'B', cpuPercent: 50, memoryBytes: 10, status: null, uptimeMs: null },
      { id: 'c', name: 'C', cpuPercent: null, memoryBytes: 900, status: null, uptimeMs: null },
      { id: 'd', name: 'D', cpuPercent: 50, memoryBytes: 500, status: null, uptimeMs: null },
    ];
    const top = topProcesses(processes, 3);
    expect(top.map((process) => process.id)).toEqual(['d', 'b', 'a']);
  });
});
