import type { LogEntry, LogSink } from '@titan/types';

/**
 * Console sink - always attached in every runtime (015 section 23).
 */
export class ConsoleSink implements LogSink {
  readonly id = 'console';

  write(entry: LogEntry): void {
    const prefix = `[${entry.level.toUpperCase()}] [${entry.module}]`;
    const line = entry.details
      ? `${prefix} ${entry.message} ${JSON.stringify(entry.details)}`
      : `${prefix} ${entry.message}`;
    const bound =
      entry.level === 'error' || entry.level === 'fatal'
        ? console.error
        : entry.level === 'warn'
          ? console.warn
          : entry.level === 'debug'
            ? console.debug
            : console.info;
    bound(line);
  }

  flush(): void {
    // console writes are immediate; nothing to flush.
  }
}

/**
 * In-memory ring buffer sink. Keeps recent entries available for the
 * developer tools surface; the file sink (via Tauri fs) lands with the
 * persistence layer in Phase 3.
 */
export class MemorySink implements LogSink {
  readonly id = 'memory';
  private buffer: LogEntry[] = [];

  constructor(private readonly capacity = 500) {
    if (capacity < 1) throw new Error('MemorySink capacity must be positive');
  }

  write(entry: LogEntry): void {
    this.buffer.push(entry);
    if (this.buffer.length > this.capacity) {
      this.buffer.splice(0, this.buffer.length - this.capacity);
    }
  }

  entries(): readonly LogEntry[] {
    return [...this.buffer];
  }

  clear(): void {
    this.buffer = [];
  }

  flush(): void {
    // ring buffer persists for the process lifetime; nothing to flush.
  }
}
