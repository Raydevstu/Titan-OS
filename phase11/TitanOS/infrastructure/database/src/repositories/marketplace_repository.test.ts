import { beforeEach, describe, expect, it } from 'vitest';
import type {
  CreateMarketplaceInstallInput,
  MarketplaceInstall,
  PublishedMarketplacePackage,
  TitanPackageManifest,
} from '@titan/types';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';
import { InMemoryAuditSink } from './audit';
import { MarketplaceRepository } from './marketplace_repository';

const TEST_KEY = new Uint8Array(32).fill(31);
const audit = new InMemoryAuditSink();
let client: DatabaseClient;
let marketplace: MarketplaceRepository;

function manifest(overrides: Partial<TitanPackageManifest> = {}): TitanPackageManifest {
  return {
    id: 'titan.clock',
    name: 'Titan Clock',
    version: '1.1.0',
    author: 'Titan Labs',
    description: 'A live clock application.',
    category: 'application',
    entry: 'src/main.tsx',
    icon: 'clock',
    permissions: [],
    dependencies: [],
    minTitanVersion: '0.2.0',
    maxTitanVersion: '2.0.0',
    tags: ['clock', 'time'],
    publisher: 'Titan Labs',
    ...overrides,
  };
}

function installInput(
  overrides: Partial<CreateMarketplaceInstallInput> = {},
): CreateMarketplaceInstallInput {
  return {
    id: 'install-1',
    packageId: 'titan.clock',
    version: '1.0.0',
    previousVersion: null,
    source: 'registry',
    category: 'application',
    manifest: manifest({ version: '1.0.0' }),
    asset: null,
    permissions: [],
    ...overrides,
  };
}

beforeEach(async () => {
  client = await DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'marketplace-repo-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
  marketplace = new MarketplaceRepository(client, audit);
  audit.clear();
});

describe('MarketplaceRepository (016 Phase 11)', () => {
  it('creates, reads and lists install records', async () => {
    await marketplace.createInstall(installInput());
    await marketplace.createInstall(
      installInput({
        id: 'install-2',
        packageId: 'titan.theme.ocean-blue',
        version: '1.0.0',
        category: 'theme',
        manifest: manifest({ id: 'titan.theme.ocean-blue', category: 'theme', entry: '' }),
      }),
    );

    const all = await marketplace.listInstalls();
    expect(all).toHaveLength(2);
    expect(await marketplace.getInstall('titan.clock')).toMatchObject({
      packageId: 'titan.clock',
      version: '1.0.0',
      source: 'registry',
      category: 'application',
    });
    expect(await marketplace.getInstall('titan.missing')).toBeNull();
  });

  it('walks the update + rollback lifecycle with the retained previous version', async () => {
    await marketplace.createInstall(installInput());

    const updated = await marketplace.updateInstall('titan.clock', {
      version: '1.1.0',
      previousVersion: '1.0.0',
      manifest: manifest({ version: '1.1.0' }),
    });
    expect(updated?.version).toBe('1.1.0');
    expect(updated?.previousVersion).toBe('1.0.0');

    const rolledBack = await marketplace.updateInstall('titan.clock', {
      version: '1.0.0',
      previousVersion: '1.1.0',
    });
    expect(rolledBack?.version).toBe('1.0.0');
    expect(rolledBack?.manifest.version).toBe('1.1.0'); // manifest not patched on rollback

    expect(await marketplace.updateInstall('titan.missing', {
      version: '1.0.0',
      previousVersion: null,
    })).toBeNull();
  });

  it('removes install records; ratings are community data and survive', async () => {
    await marketplace.createInstall(installInput());
    await marketplace.saveRating({
      id: 'rating-1',
      packageId: 'titan.clock',
      author: 'ada',
      stars: 5,
      comment: 'great',
    });
    await marketplace.removeInstall('titan.clock');
    expect(await marketplace.listInstalls()).toHaveLength(0);
    expect(await marketplace.listRatings('titan.clock')).toHaveLength(1);
  });

  it('rejects duplicate installs and validates the write boundary', async () => {
    await marketplace.createInstall(installInput());
    await expect(marketplace.createInstall(installInput())).rejects.toThrow();
    await expect(
      marketplace.createInstall(installInput({ version: 'not-semver' })),
    ).rejects.toThrow(/validation failed/);
  });

  it('upserts ratings per (package, author) and lists them', async () => {
    await marketplace.createInstall(installInput());
    await marketplace.saveRating({
      id: 'rating-1',
      packageId: 'titan.clock',
      author: 'ada',
      stars: 5,
      comment: 'indispensable',
    });
    await marketplace.saveRating({
      id: 'rating-2',
      packageId: 'titan.clock',
      author: 'grace',
      stars: 3,
      comment: 'fine',
    });
    // Re-rate: replaces ada's score, never duplicates.
    await marketplace.saveRating({
      id: 'rating-3',
      packageId: 'titan.clock',
      author: 'ada',
      stars: 4,
      comment: 'after the update',
    });

    const ratings = await marketplace.listRatings('titan.clock');
    expect(ratings).toHaveLength(2);
    expect(ratings.find((rating) => rating.author === 'ada')?.stars).toBe(4);
    expect(await marketplace.listRatings()).toHaveLength(2);

    await expect(
      marketplace.saveRating({
        id: 'rating-4',
        packageId: 'titan.clock',
        author: 'ada',
        stars: 6,
        comment: '',
      }),
    ).rejects.toThrow(/validation failed/);
  });

  it('records and lists analytics events newest-last within the limit', async () => {
    for (let index = 0; index < 5; index += 1) {
      await marketplace.recordEvent({
        id: `event-${index}`,
        packageId: 'titan.clock',
        event: index % 2 === 0 ? 'installed' : 'rated',
        version: '1.0.0',
        detail: { seq: index },
      });
    }
    const events = await marketplace.listEvents(3);
    expect(events).toHaveLength(3);
    expect(events.map((event) => event.id)).toEqual(['event-2', 'event-3', 'event-4']);
    expect(events[0]?.detail).toMatchObject({ seq: 2 });
  });

  it('stores and reloads developer console publications', async () => {
    const publication: PublishedMarketplacePackage = {
      id: 'publish-1',
      packageId: 'titan.theme.midnight-amber',
      manifest: manifest({
        id: 'titan.theme.midnight-amber',
        name: 'Midnight Amber',
        category: 'theme',
        entry: '',
        tags: ['theme'],
      }),
      asset: { tokens: { '--primary': '#f59e0b', '--accent': '#78350f' } },
      signature: 'a'.repeat(64),
      createdAt: 1_800_000_000_000,
    };
    await marketplace.savePublished(publication);
    // Re-publish: upsert, not duplicate.
    await marketplace.savePublished({ ...publication, signature: 'b'.repeat(64) });

    const published = await marketplace.listPublished();
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      packageId: 'titan.theme.midnight-amber',
      signature: 'b'.repeat(64),
    });
    expect(published[0]?.asset).toEqual({
      tokens: { '--primary': '#f59e0b', '--accent': '#78350f' },
    });

    await expect(
      marketplace.savePublished({ ...publication, signature: 'nope' }),
    ).rejects.toThrow(/validation failed/);
  });

  it('round-trips a full install record with every manifest field', async () => {
    const input = installInput({
      id: 'install-3',
      packageId: 'titan.theme.cyberpunk',
      source: 'external',
      category: 'theme',
      manifest: manifest({
        id: 'titan.theme.cyberpunk',
        category: 'theme',
        entry: '',
        permissions: ['network.http'],
        tags: ['theme', 'neon'],
      }),
      asset: { tokens: { '--primary': '#22d3ee' } },
      permissions: ['network.http'],
    });
    await marketplace.createInstall(input);
    const record: MarketplaceInstall | null = await marketplace.getInstall('titan.theme.cyberpunk');
    expect(record).not.toBeNull();
    expect(record?.source).toBe('external');
    expect(record?.manifest.tags).toEqual(['theme', 'neon']);
    expect(record?.asset).toEqual({ tokens: { '--primary': '#22d3ee' } });
    expect(record?.permissions).toEqual(['network.http']);
    expect(typeof record?.installedAt).toBe('number');
  });
});
