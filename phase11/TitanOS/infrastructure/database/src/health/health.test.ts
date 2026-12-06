import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseHealthCheck } from './health';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';

const TEST_KEY = new Uint8Array(32).fill(11);

async function openClient(): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'health-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
}

describe('DatabaseHealthCheck', () => {
  let client: DatabaseClient;

  beforeEach(async () => {
    client = await openClient();
  });

  it('reports healthy on a freshly opened, migrated, encrypted database', async () => {
    const report = await new DatabaseHealthCheck(client).run();
    expect(report.status).toBe('healthy');
    expect(report.database).toBe('health-test');
    expect(report.tookMs).toBeGreaterThanOrEqual(0);
    const byName = new Map(report.checks.map((check) => [check.name, check]));
    expect(byName.get('connection')?.status).toBe('pass');
    expect(byName.get('schema')?.detail).toContain('0011_marketplace');
    expect(byName.get('integrity')?.status).toBe('pass');
    expect(byName.get('foreign-keys')?.status).toBe('pass');
    expect(byName.get('encryption')?.status).toBe('pass');
    expect(byName.get('write-path')?.status).toBe('pass');
    expect(byName.get('open-time')?.status).toBe('pass');
  });

  it('reports degraded when encryption is not configured', async () => {
    const plain = await DatabaseClient.open({
      createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
      migrations: MIGRATIONS,
      databaseName: 'plain-test',
    });
    const report = await new DatabaseHealthCheck(plain).run();
    expect(report.status).toBe('degraded');
    const encryption = report.checks.find((check) => check.name === 'encryption');
    expect(encryption?.status).toBe('warn');
    expect(encryption?.detail).toContain('no key provider');
    await plain.close();
  });

  it('fails the schema check when migrations are tampered with', async () => {
    client.driver.run('UPDATE schema_migrations SET checksum = ?', ['0000000000000000']);
    const report = await new DatabaseHealthCheck(client).run();
    expect(report.status).toBe('unhealthy');
    const schema = report.checks.find((check) => check.name === 'schema');
    expect(schema?.status).toBe('fail');
    expect(schema?.detail).toContain('checksum mismatch');
  });

  it('fails the schema check when migrations are rolled back after open', async () => {
    // Simulate a database that was downgraded behind the app's back:
    // the last migration is rolled back while the client stays open.
    client.driver.exec(
      `DELETE FROM schema_migrations WHERE id = '0007_monitoring'`,
    );
    const report = await new DatabaseHealthCheck(client).run();
    expect(report.status).toBe('unhealthy');
    const schema = report.checks.find((check) => check.name === 'schema');
    expect(schema?.status).toBe('fail');
  });

  it('measures write-path latency against the 50 ms target (004 section 13)', async () => {
    const report = await new DatabaseHealthCheck(client).run();
    const writePath = report.checks.find((check) => check.name === 'write-path');
    expect(writePath?.latencyMs).toBeDefined();
    expect(writePath?.latencyMs).toBeLessThan(1000);
    // The probe cleans up after itself.
    const probeRows = client.all("SELECT key FROM system_metadata WHERE key LIKE 'titan.health.write-probe%'");
    expect(probeRows).toHaveLength(0);
  });
});
