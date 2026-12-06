import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';
import { InMemoryAuditSink } from './audit';
import { MetricRepository } from './metric_repository';
import { SqliteMetricStore } from '../adapters/metric-store';
import type { MonitoringSample } from '@titan/types';

const TEST_KEY = new Uint8Array(32).fill(29);
const audit = new InMemoryAuditSink();
let client: DatabaseClient;
let repository: MetricRepository;
let store: SqliteMetricStore;

function sample(collectedAt: number, overrides: Partial<MonitoringSample> = {}): MonitoringSample {
  return {
    source: 'web-runtime',
    collectedAt,
    collectionMs: 3,
    cpu: { usagePercent: 42, perCore: [40, 44], loadAverages: null },
    memory: { usageMb: 8_000, totalMb: 16_000, availableMb: 8_000, swapUsageMb: 0, swapTotalMb: 0 },
    disks: [
      { id: 'origin-storage', label: 'Origin storage', totalBytes: 1_000, usedBytes: 600, usagePercent: 60 },
    ],
    processes: [
      { id: 'titan.monitor', name: 'System Monitor', cpuPercent: 5, memoryBytes: 2048, status: 'running', uptimeMs: 100 },
      { id: 'titan.welcome', name: 'Welcome', cpuPercent: 2, memoryBytes: 1024, status: 'running', uptimeMs: 100 },
    ],
    network: { inKbps: 10, outKbps: 5 },
    temperature: null,
    ...overrides,
  };
}

beforeEach(async () => {
  client = await DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'metric-repo-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
  repository = new MetricRepository(client, audit);
  store = new SqliteMetricStore(repository);
  audit.clear();
});

describe('MetricRepository (009 sections 12, 27)', () => {
  it('persists one system row plus process rows per sample', () => {
    repository.appendSample(sample(1_000));
    const rows = repository.listSystemMetrics();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      timestamp: 1_000,
      cpuUsage: 42,
      ramUsage: 8_000,
      diskUsage: 60,
      networkIn: 10,
      networkOut: 5,
    });

    const processes = repository.listProcessMetrics();
    expect(processes).toHaveLength(2);
    expect(processes[0]).toMatchObject({
      processId: 'titan.monitor',
      processName: 'System Monitor',
      cpuUsage: 5,
      memoryUsage: 2048,
      timestamp: 1_000,
    });
  });

  it('caps process rows per sample at 25', () => {
    const processes = Array.from({ length: 40 }, (_, index) => ({
      id: `p${index}`,
      name: `Process ${index}`,
      cpuPercent: index,
      memoryBytes: index * 100,
      status: 'running',
      uptimeMs: 1,
    }));
    repository.appendSample(sample(2_000, { processes }));
    expect(repository.listProcessMetrics()).toHaveLength(25);
  });

  it('lists history since a timestamp, newest first', () => {
    repository.appendSample(sample(1_000));
    repository.appendSample(sample(2_000));
    repository.appendSample(sample(3_000));
    const since = repository.listSystemMetrics(2_000);
    expect(since.map((row) => row.timestamp)).toEqual([3_000, 2_000]);
    expect(repository.count()).toBe(3);
  });

  it('tracks per-process history over time', () => {
    repository.appendSample(sample(1_000));
    repository.appendSample(sample(2_000));
    const history = repository.listProcessHistory('titan.monitor');
    expect(history.map((row) => row.timestamp)).toEqual([2_000, 1_000]);
  });

  it('prunes rows past the retention cutoff (009 section 26)', () => {
    repository.appendSample(sample(1_000));
    repository.appendSample(sample(2_000));
    repository.appendSample(sample(3_000));
    const removed = repository.pruneBefore(2_500);
    expect(removed).toBe(2);
    expect(repository.count()).toBe(1);
    // The surviving sample (t=3000) keeps both of its process rows.
    expect(repository.listProcessMetrics()).toHaveLength(2);
  });

  it('SqliteMetricStore structurally implements the core MetricSink port', () => {
    store.appendSample(sample(5_000));
    expect(store.pruneBefore(6_000)).toBe(1);
    expect(repository.count()).toBe(0);
  });
});
