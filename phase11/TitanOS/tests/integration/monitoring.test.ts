import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DatabaseClient,
  MetricRepository,
  MIGRATIONS,
  SqliteMetricStore,
  StaticKeyProvider,
} from '@titan/infrastructure-database';
import { NodeSqliteDriver } from '@titan/infrastructure-database/node';
import {
  InMemoryMetricSink,
  MonitoringEngine,
  rawRetentionCutoff,
} from '@titan/core-monitoring-engine';
import type { MetricCollector, MetricSink } from '@titan/core-monitoring-engine';
import type { MonitoringSample } from '@titan/types';

/**
 * Phase 5 integration acceptance (016-MVP-Implementation-Roadmap):
 * the monitoring pipeline streams validated samples into the SQLite
 * historical store through the MetricSink swap point, and the 30-day
 * retention prune keeps the tables bounded.
 */

const TEST_KEY = new Uint8Array(32).fill(53);
let workDir: string;

/** Deterministic collector: every tick produces a valid, changing sample. */
class CountingCollector implements MetricCollector {
  readonly id = 'web-runtime' as const;
  readonly label = 'Integration collector';
  private sequence = 0;

  collect(): MonitoringSample {
    this.sequence += 1;
    return {
      source: 'web-runtime',
      collectedAt: Date.now(),
      collectionMs: 1,
      cpu: { usagePercent: 10 + this.sequence, perCore: null, loadAverages: null },
      memory: {
        usageMb: 8_000 + this.sequence,
        totalMb: 16_000,
        availableMb: 8_000,
        swapUsageMb: 0,
        swapTotalMb: 0,
      },
      disks: [
        {
          id: 'origin-storage',
          label: 'Origin storage',
          totalBytes: 1_000_000,
          usedBytes: 400_000 + this.sequence,
          usagePercent: 40 + this.sequence,
        },
      ],
      processes: [
        {
          id: 'titan.monitor',
          name: 'System Monitor',
          cpuPercent: 5,
          memoryBytes: 2048,
          status: 'running',
          uptimeMs: this.sequence * 100,
        },
      ],
      network: { inKbps: 10, outKbps: 5 },
      temperature: null,
    };
  }
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titanos-phase5-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

async function openClient(tag: string): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: join(workDir, `titanos-${tag}.db`) }),
    migrations: MIGRATIONS,
    databaseName: `titanos-${tag}`,
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
}

describe('Phase 5 monitoring persistence integration', () => {
  it('streams engine samples into system_metrics and process_metrics', async () => {
    const client = await openClient('stream');
    const repository = new MetricRepository(client, { record: () => undefined });
    const sink: MetricSink = new SqliteMetricStore(repository);
    const engine = new MonitoringEngine({
      collector: new CountingCollector(),
      intervalMs: 5,
      persistEvery: 1,
      sink,
      onEvent: () => undefined,
    });

    engine.start();
    await new Promise((resolve) => setTimeout(resolve, 40));
    engine.stop();

    const samples = engine.stats().samples;
    expect(samples).toBeGreaterThanOrEqual(3);
    expect(repository.count()).toBeGreaterThanOrEqual(3);
    const rows = repository.listSystemMetrics();
    expect(rows[0]?.cpuUsage).toBeGreaterThan(0);
    const processRows = repository.listProcessMetrics();
    expect(processRows.length).toBeGreaterThanOrEqual(3);
    expect(processRows[0]?.processId).toBe('titan.monitor');
    await client.close();
  }, 10_000);

  it('keeps persisted history across a restart and prunes past retention', async () => {
    const first = await openClient('restart');
    const repository = new MetricRepository(first, { record: () => undefined });
    const store = new SqliteMetricStore(repository);

    // Seed one old sample (beyond retention) and fresh ones through the engine.
    store.appendSample({
      source: 'desktop-sysinfo',
      collectedAt: Date.now() - 40 * 24 * 60 * 60 * 1000,
      collectionMs: 1,
      cpu: { usagePercent: 50, perCore: null, loadAverages: null },
      memory: { usageMb: 1, totalMb: 2, availableMb: 1, swapUsageMb: 0, swapTotalMb: 0 },
      disks: [{ id: 'd', label: 'D', totalBytes: 10, usedBytes: 5, usagePercent: 50 }],
      processes: [],
      network: { inKbps: null, outKbps: null },
      temperature: null,
    });
    store.appendSample({
      source: 'desktop-sysinfo',
      collectedAt: Date.now(),
      collectionMs: 1,
      cpu: { usagePercent: 25, perCore: null, loadAverages: null },
      memory: { usageMb: 4, totalMb: 8, availableMb: 4, swapUsageMb: 0, swapTotalMb: 0 },
      disks: [{ id: 'd', label: 'D', totalBytes: 10, usedBytes: 5, usagePercent: 50 }],
      processes: [
        { id: '42', name: 'titanos', cpuPercent: 3, memoryBytes: 1000, status: 'Run', uptimeMs: 9000 },
      ],
      network: { inKbps: null, outKbps: null },
      temperature: null,
    });
    await first.close();

    // Restart: the same file, fresh client + repository.
    const second = await openClient('restart');
    expect(second.migrationsAppliedAtOpen).toHaveLength(0);
    const restored = new MetricRepository(second, { record: () => undefined });
    expect(restored.count()).toBe(2);

    // Retention pass drops the 40-day-old row, keeps the fresh one (009 section 26).
    const removed = restored.pruneBefore(rawRetentionCutoff());
    expect(removed).toBe(1);
    expect(restored.count()).toBe(1);
    expect(restored.listProcessMetrics()).toHaveLength(1);
    await second.close();
  });

  it('the in-memory sink backs the no-database runtime honestly', () => {
    const sink = new InMemoryMetricSink();
    const engine = new MonitoringEngine({
      collector: new CountingCollector(),
      intervalMs: 5,
      persistEvery: 1,
      sink,
      onEvent: () => undefined,
    });
    engine.start();
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        engine.stop();
        expect(sink.list().length).toBeGreaterThan(0);
        resolve();
      }, 25);
    });
  }, 10_000);
});
