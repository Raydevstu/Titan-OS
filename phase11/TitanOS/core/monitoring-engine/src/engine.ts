import { getLogger } from '@titan/logging';
import { monitoringSampleSchema } from '@titan/validation';
import type {
  DiskUpdatedPayload,
  HealthThresholds,
  MonitoringSample,
  ProcessUpdatedPayload,
  RamUpdatedPayload,
  SystemHealth,
  SystemMetricsSnapshot,
} from '@titan/types';
import { CollectorError, SampleValidationError } from './errors';
import type { MetricCollector } from './collector';
import { computeSystemHealth } from './health';
import { rawRetentionCutoff, topProcesses, type MetricSink } from './sink';

/**
 * MonitoringEngine - the Phase 5 metrics pipeline (009 sections 2, 22, 25):
 *
 *   Collector -> Validation -> History ring -> Event stream -> Storage
 *
 * - samples every `intervalMs` (default 1000 ms, 009 section 7);
 * - validates collector output with the strict Zod schema (009 section 22);
 * - publishes the canonical CPU_UPDATED / RAM_UPDATED / DISK_UPDATED /
 *   PROCESS_UPDATED events with the payload contracts the status bar
 *   already binds to;
 * - computes the system health score (009 sections 28, 33);
 * - persists every `persistEvery`-th sample through the MetricSink and
 *   prunes rows past the 30-day raw retention (009 section 26);
 * - isolates collector failures: a broken tick is counted and skipped,
 *   the loop never stops (009 section 3).
 */

const log = getLogger('monitoring-engine');

/** Default sampling interval: 1 second (009 sections 7, 34). */
export const DEFAULT_SAMPLE_INTERVAL_MS = 1000;
/** In-memory ring capacity: 5 minutes of 1-second samples. */
export const DEFAULT_HISTORY_LIMIT = 300;
/** Persist every 10th sample: one row per ~10 s of wall time. */
export const DEFAULT_PERSIST_EVERY = 10;

export interface MonitoringEngineOptions {
  readonly collector: MetricCollector;
  readonly intervalMs?: number;
  readonly historyLimit?: number;
  readonly sink?: MetricSink;
  readonly persistEvery?: number;
  readonly healthThresholds?: HealthThresholds;
  /** Event stream port (the shell wires the shared bus). */
  readonly onEvent?: (type: string, payload: Record<string, unknown>) => void;
  /** Valid-sample observer (the monitoring store refreshes on each tick). */
  readonly onSample?: (sample: MonitoringSample, health: SystemHealth) => void;
  /** Collector failure observer (notifications, dead-letter surfaces). */
  readonly onError?: (error: unknown) => void;
}

export interface MonitoringEngineStats {
  readonly source: string;
  readonly intervalMs: number;
  readonly startedAt: number | null;
  readonly samples: number;
  readonly persisted: number;
  readonly errors: number;
  readonly lastError: string | null;
  readonly lastCollectionMs: number | null;
}

export class MonitoringEngine {
  private readonly collector: MetricCollector;
  private readonly intervalMs: number;
  private readonly historyLimit: number;
  private readonly sink: MetricSink | null;
  private readonly persistEvery: number;
  private readonly onEvent: (type: string, payload: Record<string, unknown>) => void;
  private readonly onSample: (sample: MonitoringSample, health: SystemHealth) => void;
  private readonly onError: (error: unknown) => void;

  private historyBuffer: MonitoringSample[] = [];
  private health: SystemHealth | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt: number | null = null;
  private tickCounter = 0;
  private statsState = {
    samples: 0,
    persisted: 0,
    errors: 0,
    lastError: null as string | null,
    lastCollectionMs: null as number | null,
  };

  constructor(private readonly options: MonitoringEngineOptions) {
    this.collector = options.collector;
    this.intervalMs = options.intervalMs ?? DEFAULT_SAMPLE_INTERVAL_MS;
    this.historyLimit = options.historyLimit ?? DEFAULT_HISTORY_LIMIT;
    this.sink = options.sink ?? null;
    this.persistEvery = options.persistEvery ?? DEFAULT_PERSIST_EVERY;
    this.onEvent = options.onEvent ?? (() => undefined);
    this.onSample = options.onSample ?? (() => undefined);
    this.onError = options.onError ?? (() => undefined);
  }

  /** Start the sampling loop. Idempotent. */
  start(): void {
    if (this.timer) return;
    this.startedAt = Date.now();
    // First sample fires immediately so surfaces light up without
    // waiting a full interval (009 section 34: dashboard refresh <100 ms
    // after the stream starts).
    void this.tick();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    log.info('monitoring engine started', {
      source: this.collector.id,
      intervalMs: this.intervalMs,
      persisted: this.sink !== null,
    });
  }

  /** Stop the sampling loop. Idempotent. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** True while the loop runs. */
  get running(): boolean {
    return this.timer !== null;
  }

  /** Latest validated sample (null before the first tick). */
  latest(): MonitoringSample | null {
    return this.historyBuffer[this.historyBuffer.length - 1] ?? null;
  }

  /** Newest-first history, up to `limit` samples. */
  history(limit?: number): readonly MonitoringSample[] {
    const slice = limit ? this.historyBuffer.slice(-limit) : this.historyBuffer;
    return [...slice].reverse();
  }

  /** Latest health score (null before the first tick). */
  currentHealth(): SystemHealth | null {
    return this.health;
  }

  /** Engine counters (observability surfaces). */
  stats(): MonitoringEngineStats {
    return {
      source: this.collector.id,
      intervalMs: this.intervalMs,
      startedAt: this.startedAt,
      ...this.statsState,
    };
  }

  /** Collect one sample now (test seam, on-demand refresh). */
  async collectOnce(): Promise<MonitoringSample | null> {
    return this.tick();
  }

  private async tick(): Promise<MonitoringSample | null> {
    const startedAt = Date.now();
    let sample: MonitoringSample;
    try {
      const collected = await this.collector.collect();
      sample = collected;
    } catch (error) {
      this.recordError(new CollectorError(error));
      return null;
    }

    const parsed = monitoringSampleSchema.safeParse(sample);
    if (!parsed.success) {
      this.recordError(
        new SampleValidationError(
          parsed.error.issues.map(
            (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
          ),
        ),
      );
      return null;
    }
    const validated = parsed.data;
    this.statsState.lastCollectionMs = Date.now() - startedAt;

    this.historyBuffer.push(validated);
    if (this.historyBuffer.length > this.historyLimit) {
      this.historyBuffer = this.historyBuffer.slice(-this.historyLimit);
    }
    this.statsState.samples += 1;
    this.tickCounter += 1;

    this.health = computeSystemHealth(validated, this.options.healthThresholds);
    this.publishEvents(validated);
    this.onSample(validated, this.health);

    if (this.sink && this.tickCounter % this.persistEvery === 0) {
      try {
        this.sink.appendSample(validated);
        this.statsState.persisted += 1;
        if (this.tickCounter % (this.persistEvery * 60) === 0) {
          // Periodic retention pass (009 section 26).
          this.sink.pruneBefore(rawRetentionCutoff());
        }
      } catch (error) {
        this.recordError(error);
      }
    }
    return validated;
  }

  /** Stream the canonical events with the frozen payload contracts. */
  private publishEvents(sample: MonitoringSample): void {
    const primaryDisk =
      sample.disks.find((disk) => disk.usagePercent !== null) ?? sample.disks[0] ?? null;
    const cpuSnapshot: SystemMetricsSnapshot = {
      cpuUsage: sample.cpu.usagePercent,
      ramUsageMb: sample.memory.usageMb ?? 0,
      ramTotalMb: sample.memory.totalMb ?? 0,
      diskUsagePercent: primaryDisk?.usagePercent ?? 0,
      gpuUsage: null,
      networkInKbps: sample.network.inKbps ?? 0,
      networkOutKbps: sample.network.outKbps ?? 0,
      temperature: sample.temperature,
      timestamp: sample.collectedAt,
    };
    this.onEvent('CPU_UPDATED', { ...cpuSnapshot });

    if (sample.memory.usageMb !== null && sample.memory.totalMb !== null) {
      const ram: RamUpdatedPayload = {
        usageMb: sample.memory.usageMb,
        totalMb: sample.memory.totalMb,
      };
      this.onEvent('RAM_UPDATED', { ...ram });
    }

    if (sample.disks.length > 0) {
      const disks: DiskUpdatedPayload = { disks: sample.disks };
      this.onEvent('DISK_UPDATED', { ...disks });
    }

    const processes: ProcessUpdatedPayload = {
      processes: topProcesses(sample.processes, 15),
    };
    this.onEvent('PROCESS_UPDATED', { ...processes });
  }

  private recordError(error: unknown): void {
    this.statsState.errors += 1;
    this.statsState.lastError = error instanceof Error ? error.message : String(error);
    this.onError(error);
    log.warn('monitoring tick failed', { error: this.statsState.lastError });
  }
}
