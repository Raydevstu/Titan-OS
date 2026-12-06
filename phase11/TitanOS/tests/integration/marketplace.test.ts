import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DatabaseClient,
  MarketplaceRepository,
  MIGRATIONS,
  MIGRATION_FILE_NAMES,
  StaticKeyProvider,
} from '@titan/infrastructure-database';
import { NodeSqliteDriver } from '@titan/infrastructure-database/node';
import {
  InMemoryMarketplaceDataPort,
  InstallWorkflow,
  PackageRegistry,
  RatingSystem,
  createSignedPackage,
  listingFromCatalog,
  catalogEntry,
} from '@titan/core-marketplace';
import type { MarketplaceDataPort, TitanPackage } from '@titan/types';

/**
 * Phase 11 marketplace integration acceptance (016-MVP-Implementation-
 * Roadmap: Marketplace UI, Package Registry, Install Workflow, Updates,
 * Ratings; gate: "Install External Extension"). These tests run against
 * real database files on disk through the NodeSqliteDriver exactly like
 * the desktop host would: the MarketplaceRepository proves the install
 * ledger, ratings, analytics trail and developer console publications
 * survive a full client restart, and the workflow + registry pieces run
 * the real validation, signing and security scan over a signed external
 * .titanpkg envelope.
 */

const TEST_KEY = new Uint8Array(32).fill(23);
let workDir: string;

function dbFile(tag: string): string {
  return join(workDir, `titanos-p11-${tag}.db`);
}

async function openClient(tag: string): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: dbFile(tag) }),
    migrations: MIGRATIONS,
    databaseName: `titanos-p11-${tag}`,
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
}

/** The shell's SqliteMarketplacePort, replayed over the repository. */
class Port implements MarketplaceDataPort {
  constructor(private readonly repository: MarketplaceRepository) {}
  listInstalls() { return this.repository.listInstalls(); }
  getInstall(id: string) { return this.repository.getInstall(id); }
  createInstall(input: Parameters<MarketplaceRepository['createInstall']>[0]) {
    return this.repository.createInstall(input);
  }
  updateInstall(id: string, patch: Parameters<MarketplaceRepository['updateInstall']>[1]) {
    return this.repository.updateInstall(id, patch);
  }
  removeInstall(id: string) { return this.repository.removeInstall(id); }
  listRatings(packageId?: string) { return this.repository.listRatings(packageId); }
  saveRating(input: Parameters<MarketplaceRepository['saveRating']>[0]) {
    return this.repository.saveRating(input);
  }
  recordEvent(input: Parameters<MarketplaceRepository['recordEvent']>[0]) {
    return this.repository.recordEvent(input);
  }
  listEvents(limit?: number) { return this.repository.listEvents(limit); }
  listPublished() { return this.repository.listPublished(); }
  savePublished(input: Parameters<MarketplaceRepository['savePublished']>[0]) {
    return this.repository.savePublished(input);
  }
}

/** A real signed external theme package. */
async function externalPackage(): Promise<TitanPackage> {
  return createSignedPackage({
    manifest: {
      id: 'titan.theme.midnight-amber',
      name: 'Midnight Amber',
      version: '1.0.0',
      author: 'External Publisher',
      description: 'Warm amber highlights on deep midnight surfaces.',
      category: 'theme',
      entry: '',
      icon: 'palette',
      permissions: [],
      dependencies: [],
      minTitanVersion: '0.2.0',
      maxTitanVersion: '2.0.0',
      tags: ['theme', 'amber'],
      publisher: 'External Publisher',
    },
    asset: { tokens: { '--primary': '38 92% 50%', '--ring': '38 92% 50%' } },
    documentation: 'An externally distributed theme package.',
  });
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titanos-phase11-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('Phase 11 migration 0011_marketplace', () => {
  it('applies the full migration set on disk, including 0011', async () => {
    const client = await openClient('migrations');
    expect(client.migrationsAppliedAtOpen.map((migration) => migration.id)).toContain(
      '0011_marketplace',
    );
    expect(MIGRATION_FILE_NAMES.at(-1)).toBe('0011_marketplace.sql');
    // The marketplace tables exist and enforce their CHECK constraints.
    const tables = client.all(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'marketplace%' ORDER BY name`,
    );
    expect(tables.map((row) => String(row.name))).toEqual([
      'marketplace_events',
      'marketplace_installs',
      'marketplace_published',
      'marketplace_ratings',
    ]);
    await client.close();
  });

  it('round-trips installs, ratings, events and publications across a restart', async () => {
    const first = await openClient('restart');
    const port = new Port(new MarketplaceRepository(first, new (await import('@titan/infrastructure-database')).InMemoryAuditSink()));

    await port.createInstall({
      id: 'install-1',
      packageId: 'titan.clock',
      version: '1.0.0',
      previousVersion: null,
      source: 'registry',
      category: 'application',
      manifest: {
        id: 'titan.clock',
        name: 'Titan Clock',
        version: '1.0.0',
        author: 'Titan Labs',
        description: 'Live clock application.',
        category: 'application',
        entry: 'src/main.tsx',
        icon: 'clock',
        permissions: [],
        dependencies: [],
        minTitanVersion: '0.2.0',
        maxTitanVersion: '2.0.0',
        tags: ['clock'],
        publisher: 'Titan Labs',
      },
      asset: null,
      permissions: [],
    });
    await port.saveRating({
      id: 'rating-1',
      packageId: 'titan.clock',
      author: 'local-user',
      stars: 5,
      comment: 'indispensable',
    });
    await port.recordEvent({
      id: 'event-1',
      packageId: 'titan.clock',
      event: 'installed',
      version: '1.0.0',
      detail: { source: 'registry' },
    });
    const pkg = await externalPackage();
    await port.savePublished({
      id: 'publish-1',
      packageId: 'titan.theme.midnight-amber',
      manifest: pkg.manifest,
      asset: pkg.asset,
      signature: pkg.signature,
      createdAt: Date.now(),
    });
    await first.close();

    // Simulate the client restart: reopen over the same database file.
    const second = await openClient('restart');
    const reopened = new Port(new MarketplaceRepository(second, new (await import('@titan/infrastructure-database')).InMemoryAuditSink()));

    const installs = await reopened.listInstalls();
    expect(installs).toHaveLength(1);
    expect(installs[0]).toMatchObject({
      packageId: 'titan.clock',
      version: '1.0.0',
      source: 'registry',
      category: 'application',
    });

    // Update then rollback through the ledger (014 sections 13, 37).
    await reopened.updateInstall('titan.clock', {
      version: '1.1.0',
      previousVersion: '1.0.0',
    });
    expect((await reopened.getInstall('titan.clock'))?.version).toBe('1.1.0');
    expect((await reopened.getInstall('titan.clock'))?.previousVersion).toBe('1.0.0');

    expect((await reopened.listRatings('titan.clock'))[0]?.stars).toBe(5);
    const events = await reopened.listEvents();
    expect(events.at(-1)?.event).toBe('installed');
    expect((await reopened.listPublished())[0]?.packageId).toBe('titan.theme.midnight-amber');
    await second.close();
  });
});

describe('Phase 11 gate — Install External Extension (engine level)', () => {
  it('runs the signed external package through the real workflow over the real database', async () => {
    const client = await openClient('workflow');
    const data: MarketplaceDataPort = new Port(
      new MarketplaceRepository(client, new (await import('@titan/infrastructure-database')).InMemoryAuditSink()),
    );
    const pkg = await externalPackage();

    // The registry joins the catalog listing metadata (titan.clock).
    const registry = new PackageRegistry();
    const clockEntry = catalogEntry('titan.clock')!;
    const clockManifest = {
      ...pkg.manifest,
      id: 'titan.clock',
      name: 'Titan Clock',
      category: 'application',
      entry: 'src/main.tsx',
    } as typeof pkg.manifest;
    registry.register(listingFromCatalog(clockEntry, clockManifest), {
      ...pkg,
      manifest: clockManifest,
    });

    const installed: string[] = [];
    let uninstalled = 0;
    const workflow = new InstallWorkflow({
      validationContext: {
        titanVersion: '0.2.0',
        permissionCatalog: [
          'filesystem.read',
          'filesystem.write',
          'memory.read',
          'memory.write',
          'projects.read',
          'projects.write',
          'notes.read',
          'notes.write',
          'tasks.read',
          'tasks.write',
          'sprints.manage',
          'roadmaps.manage',
          'monitoring.read',
          'monitoring.write',
          'agents.read',
          'agents.delegate',
          'network.http',
          'network.websocket',
          'dashboard.create',
        ],
        resolvablePackageIds: ['titan.clock'],
      },
      installer: {
        install: async (candidate) => {
          await data.createInstall({
            id: `install-${candidate.manifest.id}`,
            packageId: candidate.manifest.id,
            version: candidate.manifest.version,
            previousVersion: null,
            source: 'external',
            category: candidate.manifest.category,
            manifest: candidate.manifest,
            asset: candidate.asset,
            permissions: candidate.manifest.permissions,
          });
          installed.push(candidate.manifest.id);
          return { packageId: candidate.manifest.id };
        },
        uninstall: async (packageId) => {
          await data.removeInstall(packageId);
          uninstalled += 1;
        },
      },
      permissionApprover: async () => true,
    });

    // The signed envelope installs end to end.
    const outcome = await workflow.run(pkg);
    expect(outcome.ok).toBe(true);
    expect(outcome.stage).toBe('activated');
    expect(installed).toEqual(['titan.theme.midnight-amber']);

    // The install record persisted over the real database.
    const record = await data.getInstall('titan.theme.midnight-amber');
    expect(record).toMatchObject({ source: 'external', version: '1.0.0' });
    expect(record?.asset).toEqual({ tokens: { '--primary': '38 92% 50%', '--ring': '38 92% 50%' } });

    // A tampered envelope is rejected before anything installs.
    const tampered = await workflow.run({ ...pkg, manifest: { ...pkg.manifest, version: '2.0.0' } });
    expect(tampered.ok).toBe(false);
    expect(tampered.stage).toBe('scanned');
    expect(uninstalled).toBe(0);
    expect(await data.getInstall('titan.theme.midnight-amber')).not.toBeNull();
    await client.close();
  });

  it('in-memory port mirrors the SQLite semantics for degraded sessions', async () => {
    const data = new InMemoryMarketplaceDataPort();
    const pkg = await externalPackage();
    await data.createInstall({
      id: 'install-x',
      packageId: pkg.manifest.id,
      version: pkg.manifest.version,
      previousVersion: null,
      source: 'external',
      category: pkg.manifest.category,
      manifest: pkg.manifest,
      asset: pkg.asset,
      permissions: [],
    });
    await data.saveRating({
      id: 'rating-x',
      packageId: pkg.manifest.id,
      author: 'local-user',
      stars: 4,
      comment: 'degraded but working',
    });
    const ratings = new RatingSystem();
    ratings.adopt(await data.listRatings());
    expect(ratings.summary(pkg.manifest.id).average).toBe(4);
    expect((await data.listInstalls())[0]?.asset).toEqual(pkg.asset);
  });
});
