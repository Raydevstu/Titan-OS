import type { LogEntry, LogSink, LogLevel } from '@titan/types';
import { LOG_LEVEL_WEIGHT } from '@titan/types';
import { ConsoleSink, MemorySink } from './sinks';

/**
 * TitanOS structured logging service (001 section 16 / 015 section 23).
 *
 * Levels: DEBUG, INFO, WARN, ERROR, FATAL.
 * Sinks: console + in-memory ring buffer today; file/IPC sinks plug in
 * through the LogSink contract when the persistence layer lands.
 */
export class LoggerService {
  private sequence = 0;
  private sinks: LogSink[] = [];
  private minLevel: LogLevel = 'info';

  constructor(options: { minLevel?: LogLevel; sinks?: LogSink[] } = {}) {
    if (options.minLevel) this.minLevel = options.minLevel;
    this.addSink(new ConsoleSink());
    this.memorySink = new MemorySink();
    this.addSink(this.memorySink);
    for (const sink of options.sinks ?? []) this.addSink(sink);
  }

  private readonly memorySink: MemorySink;

  addSink(sink: LogSink): void {
    this.sinks.push(sink);
  }

  setLevel(level: LogLevel): void {
    this.minLevel = level;
  }

  getLevel(): LogLevel {
    return this.minLevel;
  }

  /** Module-scoped logger factory - the primary developer entry point. */
  createLogger(module: string): ModuleLogger {
    return new ModuleLogger(module, this);
  }

  log(level: LogLevel, module: string, message: string, details?: Record<string, unknown>): void {
    if (LOG_LEVEL_WEIGHT[level] < LOG_LEVEL_WEIGHT[this.minLevel]) return;
    const entry: LogEntry = {
      id: (this.sequence += 1),
      level,
      module,
      message,
      details: details ?? null,
      timestamp: Date.now(),
    };
    for (const sink of this.sinks) {
      try {
        sink.write(entry);
      } catch {
        // A broken sink must never take the application down; other
        // sinks still receive the entry.
      }
    }
  }

  recentEntries(count = 50): readonly LogEntry[] {
    return this.memorySink.entries().slice(-count);
  }

  shutdown(): void {
    for (const sink of this.sinks) sink.flush();
  }
}

/** Logger bound to one module name. */
export class ModuleLogger {
  constructor(
    private readonly module: string,
    private readonly service: LoggerService,
  ) {}

  debug(message: string, details?: Record<string, unknown>): void {
    this.service.log('debug', this.module, message, details);
  }

  info(message: string, details?: Record<string, unknown>): void {
    this.service.log('info', this.module, message, details);
  }

  warn(message: string, details?: Record<string, unknown>): void {
    this.service.log('warn', this.module, message, details);
  }

  error(message: string, details?: Record<string, unknown>): void {
    this.service.log('error', this.module, message, details);
  }

  fatal(message: string, details?: Record<string, unknown>): void {
    this.service.log('fatal', this.module, message, details);
  }
}

/** Shared process-wide logger service. */
export const loggerService = new LoggerService();

/** Convenience accessor matching 015 section 23: getLogger(module). */
export function getLogger(module: string): ModuleLogger {
  return loggerService.createLogger(module);
}
