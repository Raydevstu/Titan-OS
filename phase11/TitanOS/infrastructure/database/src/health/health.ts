/**
 * Database health checks (Phase 3 definition: "Health Checks"; targets
 * from 004-Database-Spec section 13). Every check is structured so the
 * monitoring platform (Phase 5) can stream it and the status bar can
 * render it.
 */
import type { DatabaseClient } from '../client';
import type { MigrationStatus } from '../migrations/runner';

export type HealthCheckStatus = 'pass' | 'warn' | 'fail';

export interface HealthCheck {
  readonly name: string;
  readonly status: HealthCheckStatus;
  readonly detail: string;
  readonly latencyMs?: number;
}

export interface HealthReport {
  readonly database: string;
  readonly status: 'healthy' | 'degraded' | 'unhealthy';
  readonly checks: readonly HealthCheck[];
  readonly tookMs: number;
  readonly generatedAt: number;
}

/** Latency budgets (004-Database-Spec section 13). */
export const TARGETS = {
  /** Roundtrip write probe. */
  writeMs: 50,
  /** Database open, including migrations. */
  openMs: 250,
} as const;

export class DatabaseHealthCheck {
  constructor(private readonly client: DatabaseClient) {}

  async run(): Promise<HealthReport> {
    const startedAt = Date.now();
    const checks: HealthCheck[] = [
      this.checkConnection(),
      await this.checkEncryption(),
      this.checkSchema(),
      this.checkIntegrity(),
      this.checkForeignKeys(),
      await this.checkWritePath(),
      this.checkOpenTime(),
    ];
    const failed = checks.some((check) => check.status === 'fail');
    const degraded = checks.some((check) => check.status === 'warn');
    return {
      database: this.client.databaseName,
      status: failed ? 'unhealthy' : degraded ? 'degraded' : 'healthy',
      checks,
      tookMs: Date.now() - startedAt,
      generatedAt: Date.now(),
    };
  }

  private checkConnection(): HealthCheck {
    const startedAt = performance.now();
    const row = this.client.get('SELECT 1 AS ping');
    const latencyMs = Math.round(performance.now() - startedAt);
    const ok = row !== null && Number(row.ping) === 1;
    return {
      name: 'connection',
      status: ok ? 'pass' : 'fail',
      detail: ok ? `SQLite ${this.client.driver.kind} driver responds` : 'SELECT 1 did not return a row',
      latencyMs,
    };
  }

  private checkSchema(): HealthCheck {
    let status: MigrationStatus;
    try {
      status = this.client.migrations.status();
    } catch (error) {
      return {
        name: 'schema',
        status: 'fail',
        detail: `migration status unreadable: ${String(error)}`,
      };
    }
    if (!status.healthy) {
      return {
        name: 'schema',
        status: 'fail',
        detail: `corruption: ${status.issues.join('; ')}`,
      };
    }
    if (status.pending.length > 0) {
      return {
        name: 'schema',
        status: 'fail',
        detail: `${String(status.pending.length)} pending migrations (latest applied: ${status.latest ?? 'none'})`,
      };
    }
    return {
      name: 'schema',
      status: 'pass',
      detail: `migrated to ${status.latest ?? '(none)'} (${String(status.applied.length)} applied)`,
    };
  }

  private checkIntegrity(): HealthCheck {
    const row = this.client.get('PRAGMA integrity_check');
    const result = row ? String(row.integrity_check) : 'no result';
    if (result === 'ok') {
      return { name: 'integrity', status: 'pass', detail: 'PRAGMA integrity_check: ok' };
    }
    return { name: 'integrity', status: 'fail', detail: `integrity_check: ${result}` };
  }

  private checkForeignKeys(): HealthCheck {
    const row = this.client.get('PRAGMA foreign_keys');
    const enabled = row !== null && Number(row.foreign_keys) === 1;
    return {
      name: 'foreign-keys',
      status: enabled ? 'pass' : 'fail',
      detail: enabled ? 'foreign key enforcement is ON' : 'foreign key enforcement is OFF',
    };
  }

  private async checkEncryption(): Promise<HealthCheck> {
    const cipher = this.client.getCipher();
    if (!cipher) {
      return {
        name: 'encryption',
        status: 'warn',
        detail: 'no key provider; settings stored unencrypted (SQLCipher activates in the desktop runtime)',
      };
    }
    const probe = 'titan-health-probe';
    const envelope = await cipher.encryptText(probe);
    const decrypted = await cipher.decryptText(envelope);
    if (decrypted !== probe) {
      return { name: 'encryption', status: 'fail', detail: 'AES-256-GCM roundtrip failed' };
    }
    return {
      name: 'encryption',
      status: 'pass',
      detail: 'AES-256-GCM roundtrip verified for encrypted columns',
    };
  }

  private async checkWritePath(): Promise<HealthCheck> {
    const probeKey = 'titan.health.write-probe';
    const startedAt = performance.now();
    try {
      this.client.setSystemMetadata(probeKey, String(Date.now()));
      const row = this.client.getSystemMetadata(probeKey);
      this.client.setSystemMetadata('titan.health.write-probe-2', 'x');
      const rows = this.client.all(
        'SELECT key FROM system_metadata WHERE key LIKE ?',
        ['titan.health.write-probe%'],
      );
      for (const rowKey of rows) {
        this.client.exec(
          `DELETE FROM system_metadata WHERE key = '${String(rowKey.key).replace(/'/g, "''")}'`,
        );
      }
      const latencyMs = Math.round(performance.now() - startedAt);
      const ok = row !== null;
      const status: HealthCheckStatus = !ok
        ? 'fail'
        : latencyMs > TARGETS.writeMs * 5
          ? 'fail'
          : latencyMs > TARGETS.writeMs
            ? 'warn'
            : 'pass';
      return {
        name: 'write-path',
        status,
        detail: ok
          ? `write/read/delete roundtrip in ${String(latencyMs)} ms (target ${String(TARGETS.writeMs)} ms)`
          : 'write probe never read back',
        latencyMs,
      };
    } catch (error) {
      return { name: 'write-path', status: 'fail', detail: `write probe failed: ${String(error)}` };
    }
  }

  private checkOpenTime(): HealthCheck {
    const openTimeMs = this.client.openTimeMs;
    const status: HealthCheckStatus =
      openTimeMs > TARGETS.openMs ? 'warn' : 'pass';
    return {
      name: 'open-time',
      status,
      detail: `database opened in ${String(openTimeMs)} ms (target < ${String(TARGETS.openMs)} ms)`,
    };
  }
}
