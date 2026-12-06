import type { EpochMs } from './common';

/** Log levels (001 section 16 / 015 section 23). */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export const LOG_LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error', 'fatal'];

export const LOG_LEVEL_WEIGHT: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  fatal: 50,
};

/** A single structured log entry. */
export interface LogEntry {
  readonly id: number;
  readonly level: LogLevel;
  readonly module: string;
  readonly message: string;
  readonly details: Record<string, unknown> | null;
  readonly timestamp: EpochMs;
}

/** Sink contract: console today, file + IPC sinks land with the persistence layer. */
export interface LogSink {
  readonly id: string;
  write(entry: LogEntry): void;
  flush(): void;
}
