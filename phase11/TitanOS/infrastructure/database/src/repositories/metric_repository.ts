/**
 * MetricRepository - monitoring historical storage (009 sections 12, 27;
 * 004 monitoring schema): system sample rows and process rows land in
 * the system_metrics / process_metrics tables (migration 0007).
 *
 * Synchronous like every repository over the SQLite drivers; samples
 * arrive pre-validated from the core monitoring engine (Zod at the
 * collector boundary, 009 section 22).
 */
import type { DiskSample, MonitoringSample } from '@titan/types';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import type { SqlRow } from '../provider/driver';
import { numberOrNull, textOrNull } from './rows';

/** Persisted system metric row (004 monitoring schema columns). */
export interface SystemMetricRow {
  readonly id: string;
  readonly timestamp: number;
  readonly cpuUsage: number;
  readonly ramUsage: number | null;
  readonly diskUsage: number | null;
  readonly gpuUsage: number | null;
  readonly networkIn: number | null;
  readonly networkOut: number | null;
  readonly temperature: number | null;
}

/** Persisted process metric row. */
export interface ProcessMetricRow {
  readonly id: string;
  readonly processId: string;
  readonly processName: string;
  readonly cpuUsage: number | null;
  readonly memoryUsage: number | null;
  readonly timestamp: number;
}

const SYSTEM_COLUMNS =
  'id, timestamp, cpu_usage, ram_usage, disk_usage, gpu_usage, network_in, network_out, temperature';
const PROCESS_COLUMNS = 'id, process_id, process_name, cpu_usage, memory_usage, timestamp';

export class MetricRepository {
  constructor(
    private readonly client: DatabaseClient,
    private readonly audit: AuditSink,
  ) {}

  /** Persist one validated sample: one system row + its process rows. */
  appendSample(sample: MonitoringSample): void {
    this.client.withTransaction(['system_metrics', 'process_metrics'], () => {
      this.client.run(
        `INSERT INTO system_metrics (${SYSTEM_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `smt_${sample.collectedAt}_${Math.floor(sample.cpu.usagePercent * 10)}`,
          sample.collectedAt,
          sample.cpu.usagePercent,
          sample.memory.usageMb,
          primaryDiskUsage(sample.disks),
          null, // GPU joins with its phase (009 section 11).
          sample.network.inKbps,
          sample.network.outKbps,
          sample.temperature,
        ],
      );
      for (const process of sample.processes.slice(0, 25)) {
        this.client.run(
          `INSERT INTO process_metrics (${PROCESS_COLUMNS})
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            `pmt_${sample.collectedAt}_${process.id}`,
            process.id,
            process.name,
            process.cpuPercent,
            process.memoryBytes,
            sample.collectedAt,
          ],
        );
      }
    });
    this.audit.record({
      entity: 'system_metrics',
      entityId: String(sample.collectedAt),
      action: 'CREATE',
      timestamp: Date.now(),
    });
  }

  /** System rows since a timestamp, newest-first. */
  listSystemMetrics(since = 0, limit = 500): readonly SystemMetricRow[] {
    const rows = this.client.all(
      `SELECT ${SYSTEM_COLUMNS} FROM system_metrics
       WHERE timestamp >= ? ORDER BY timestamp DESC LIMIT ?`,
      [since, limit],
    );
    return rows.map((row) => mapSystemRow(row));
  }

  /** Latest process rows (top-process surface). */
  listProcessMetrics(limit = 100): readonly ProcessMetricRow[] {
    const rows = this.client.all(
      `SELECT ${PROCESS_COLUMNS} FROM process_metrics
       ORDER BY timestamp DESC LIMIT ?`,
      [limit],
    );
    return rows.map((row) => mapProcessRow(row));
  }

  /** Rows for one process over time (process detail view). */
  listProcessHistory(processId: string, limit = 100): readonly ProcessMetricRow[] {
    const rows = this.client.all(
      `SELECT ${PROCESS_COLUMNS} FROM process_metrics
       WHERE process_id = ? ORDER BY timestamp DESC LIMIT ?`,
      [processId, limit],
    );
    return rows.map((row) => mapProcessRow(row));
  }

  /** Drop rows older than the cutoff (009 section 26 retention). */
  pruneBefore(cutoff: number): number {
    const before =
      this.client.get('SELECT COUNT(*) AS n FROM system_metrics WHERE timestamp < ?', [cutoff])?.n ??
      0;
    this.client.withTransaction(['system_metrics', 'process_metrics'], () => {
      this.client.run('DELETE FROM system_metrics WHERE timestamp < ?', [cutoff]);
      this.client.run('DELETE FROM process_metrics WHERE timestamp < ?', [cutoff]);
    });
    return Number(before);
  }

  /** Total stored system rows (diagnostics / retention surfaces). */
  count(): number {
    return Number(
      this.client.get('SELECT COUNT(*) AS n FROM system_metrics')?.n ?? 0,
    );
  }
}

function primaryDiskUsage(disks: readonly DiskSample[]): number | null {
  const measured = disks.find((disk) => disk.usagePercent !== null);
  return measured?.usagePercent ?? null;
}

function mapSystemRow(row: SqlRow): SystemMetricRow {
  return {
    id: textOrNull(row, 'id') ?? '',
    timestamp: Number(row.timestamp),
    cpuUsage: Number(row.cpu_usage),
    ramUsage: numberOrNull(row, 'ram_usage'),
    diskUsage: numberOrNull(row, 'disk_usage'),
    gpuUsage: numberOrNull(row, 'gpu_usage'),
    networkIn: numberOrNull(row, 'network_in'),
    networkOut: numberOrNull(row, 'network_out'),
    temperature: numberOrNull(row, 'temperature'),
  };
}

function mapProcessRow(row: SqlRow): ProcessMetricRow {
  return {
    id: textOrNull(row, 'id') ?? '',
    processId: textOrNull(row, 'process_id') ?? '',
    processName: textOrNull(row, 'process_name') ?? '',
    cpuUsage: numberOrNull(row, 'cpu_usage'),
    memoryUsage: numberOrNull(row, 'memory_usage'),
    timestamp: Number(row.timestamp),
  };
}
