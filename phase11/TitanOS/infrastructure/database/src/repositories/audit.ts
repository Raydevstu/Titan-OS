/**
 * Audit integration port (007 section 32): every repository operation
 * emits CREATE / UPDATE / DELETE / RESTORE audit records. The
 * audit_logs table arrives with migration 0012 (later phase); until
 * then the logging sink provides the append-only audit trail.
 */
import type { EpochMs } from '@titan/types';
import { getLogger } from '@titan/logging';

export type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'RESTORE';

export interface AuditRecord {
  /** Affected entity, e.g. 'note' or 'workspace_session'. */
  readonly entity: string;
  readonly entityId: string;
  readonly action: AuditAction;
  readonly timestamp: EpochMs;
  readonly details?: Readonly<Record<string, unknown>>;
}

/** Port for audit trail writers. */
export interface AuditSink {
  record(entry: AuditRecord): void;
}

/** Structured-logging audit sink (active implementation for Phase 3). */
export class LoggingAuditSink implements AuditSink {
  private readonly log = getLogger('audit');

  record(entry: AuditRecord): void {
    this.log.info('audit', {
      entity: entry.entity,
      entityId: entry.entityId,
      action: entry.action,
      timestamp: entry.timestamp,
      ...(entry.details ?? {}),
    });
  }
}

/** Collects audit records in memory (tests, verification). */
export class InMemoryAuditSink implements AuditSink {
  private readonly records: AuditRecord[] = [];

  record(entry: AuditRecord): void {
    this.records.push(entry);
  }

  get entries(): readonly AuditRecord[] {
    return this.records;
  }

  clear(): void {
    this.records.length = 0;
  }
}
