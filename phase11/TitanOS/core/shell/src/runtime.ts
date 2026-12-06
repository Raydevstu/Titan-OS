import type { EventBusLike } from '@titan/types';
import { getLogger } from '@titan/logging';

/** Fixed startup sequence (008-Core-Shell-Implementation-Spec section 3). */
export const SHELL_STAGES = [
  'bootstrap',
  'initialize',
  'validate',
  'recover',
  'ready',
  'failed',
] as const;

export type ShellStage = (typeof SHELL_STAGES)[number];

export interface StageRecord {
  readonly stage: ShellStage;
  readonly durationMs: number;
}

export interface ShellRuntimeOptions {
  readonly bus: EventBusLike;
  readonly version: string;
}

/**
 * ShellRuntime - owns the shell boot state machine and publishes the
 * SYSTEM_* lifecycle events (008 section 25). The startup service drives
 * it; the store mirrors it for the UI.
 */
export class ShellRuntime {
  readonly version: string;
  private stage: ShellStage = 'bootstrap';
  private readonly stageRecords: StageRecord[] = [];
  private stageStartedAt = Date.now();

  constructor(private readonly options: ShellRuntimeOptions) {
    this.version = options.version;
  }

  getStage(): ShellStage {
    return this.stage;
  }

  getStageRecords(): readonly StageRecord[] {
    return [...this.stageRecords];
  }

  /** Total boot time once ready, in milliseconds. */
  bootDurationMs(): number | null {
    const ready = this.stageRecords.find((record) => record.stage === 'ready');
    return ready?.durationMs ?? null;
  }

  start(): void {
    this.stage = 'bootstrap';
    this.stageStartedAt = Date.now();
    this.publish('SYSTEM_STARTING', { version: this.version });
  }

  advance(stage: Exclude<ShellStage, 'bootstrap' | 'ready' | 'failed'>): void {
    this.record(stage);
    this.stage = stage;
  }

  markReady(): void {
    this.record('ready');
    this.stage = 'ready';
    this.publish('SYSTEM_READY', {
      version: this.version,
      bootMs: this.bootDurationMs() ?? 0,
    });
  }

  markFailed(reason: string): void {
    this.record('failed');
    this.stage = 'failed';
    getLogger('shell-runtime').fatal('shell boot failed', { reason });
    this.publish('SYSTEM_ERROR', { reason, version: this.version });
  }

  /** Recovery marker for crash-recovery flows (001 section 17). */
  reportRecovery(restored: boolean): void {
    this.publish('SYSTEM_RECOVERY', { restored });
  }

  reset(): void {
    this.stage = 'bootstrap';
    this.stageRecords.length = 0;
    this.stageStartedAt = Date.now();
  }

  private record(stage: ShellStage): void {
    const now = Date.now();
    const durationMs = now - this.stageStartedAt;
    this.stageRecords.push({ stage, durationMs });
    this.stageStartedAt = now;
  }

  private publish(type: string, payload: Record<string, unknown>): void {
    this.options.bus.publish(type, payload, { source: 'shell-runtime' });
  }
}
