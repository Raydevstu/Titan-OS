import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';
import { InMemoryAuditSink } from './audit';
import { MemoryRepository } from './memory_repository';

const TEST_KEY = new Uint8Array(32).fill(31);
const audit = new InMemoryAuditSink();
let client: DatabaseClient;
let repository: MemoryRepository;

beforeEach(async () => {
  client = await DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'memory-repo-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
  repository = new MemoryRepository(client, audit);
  audit.clear();
});

describe('MemoryRepository (010 sections 7-8, 14-17 / 004 memories schema)', () => {
  it('creates memories with defaults, derived summary and tags', async () => {
    const memory = await repository.createMemory({
      id: 'mem_1',
      title: 'Aurora launch',
      content: 'The Aurora project launches in March. Benchmarks follow in April.',
      tags: ['launch', 'aurora'],
    });
    expect(memory.type).toBe('OBSERVATION');
    expect(memory.retention).toBe('LONG_TERM');
    expect(memory.importance).toBe(50);
    expect(memory.summary).toBe('The Aurora project launches in March.');
    expect(memory.tags).toEqual(['aurora', 'launch']);

    const loaded = await repository.getMemory('mem_1');
    expect(loaded?.tags).toEqual(['aurora', 'launch']);
  });

  it('updates memories, replaces tags and refreshes the derived summary', async () => {
    await repository.createMemory({
      id: 'mem_2',
      title: 'Roadmap',
      content: 'First draft of the roadmap.',
      tags: ['draft'],
    });
    const updated = await repository.updateMemory('mem_2', {
      title: 'Roadmap v2',
      content: 'Second draft of the roadmap. Ships with the memory engine.',
      tags: ['roadmap', 'phase8'],
    });
    expect(updated?.title).toBe('Roadmap v2');
    expect(updated?.summary).toBe('Second draft of the roadmap.');
    const reloaded = await repository.getMemory('mem_2');
    expect(reloaded?.tags).toEqual(['phase8', 'roadmap']);
  });

  it('archives and restores through the soft-delete column', async () => {
    await repository.createMemory({ id: 'mem_3', title: 'Archive me', content: 'temporary' });
    await repository.archiveMemory('mem_3');
    expect((await repository.getMemory('mem_3'))?.deletedAt).not.toBeNull();
    expect((await repository.listMemories()).map((memory) => memory.id)).not.toContain('mem_3');
    expect((await repository.listMemories({ includeArchived: true })).map((m) => m.id)).toContain('mem_3');

    const restored = await repository.restoreMemory('mem_3');
    expect(restored?.deletedAt).toBeNull();
    expect((await repository.listMemories()).map((memory) => memory.id)).toContain('mem_3');
  });

  it('searches keywords over FTS5 and excludes archived memories', async () => {
    await repository.createMemory({
      id: 'mem_giraffe',
      title: 'Savanna notes',
      content: 'giraffe savanna ecosystem observations',
    });
    await repository.createMemory({
      id: 'mem_other',
      title: 'Cooking',
      content: 'pasta with tomato sauce',
    });
    expect((await repository.searchKeyword('giraffe', 10)).map((m) => m.id)).toEqual(['mem_giraffe']);

    await repository.archiveMemory('mem_giraffe');
    expect(await repository.searchKeyword('giraffe', 10)).toEqual([]);
  });

  it('records access frequency without touching updated_at', async () => {
    await repository.createMemory({ id: 'mem_acc', title: 'Access', content: 'tracked' });
    const before = await repository.getMemory('mem_acc');
    await repository.recordAccess('mem_acc');
    await repository.recordAccess('mem_acc');
    const after = await repository.getMemory('mem_acc');
    expect(after?.accessCount).toBe(2);
    expect(after?.lastAccessedAt).not.toBeNull();
    expect(after?.updatedAt).toBe(before?.updatedAt);
  });

  it('manages knowledge-graph links with duplicate protection', async () => {
    await repository.createMemory({ id: 'mem_a', title: 'A', content: 'a' });
    await repository.createMemory({ id: 'mem_b', title: 'B', content: 'b' });
    await repository.addLink({
      id: 'link_1',
      sourceId: 'mem_a',
      targetId: 'mem_b',
      type: 'DEPENDS_ON',
      strength: 80,
      createdAt: Date.now(),
    });
    await expect(
      repository.addLink({
        id: 'link_2',
        sourceId: 'mem_a',
        targetId: 'mem_b',
        type: 'DEPENDS_ON',
        strength: 40,
        createdAt: Date.now(),
      }),
    ).rejects.toThrow();
    expect((await repository.listLinks()).map((link) => link.type)).toEqual(['DEPENDS_ON']);

    await repository.removeLink('link_1');
    expect(await repository.listLinks()).toEqual([]);
  });

  it('persists, reloads and clears embedding vectors', async () => {
    await repository.createMemory({ id: 'mem_v', title: 'Vector', content: 'embedded' });
    expect(await repository.listVectorRows()).toEqual([]);

    await repository.saveEmbedding('mem_v', [0.1, 0.2, 0.3], 'feature-hash-256:v1');
    const rows = await repository.listVectorRows();
    expect(rows).toEqual([{ id: 'mem_v', vector: [0.1, 0.2, 0.3] }]);

    await repository.clearEmbedding('mem_v');
    expect(await repository.listVectorRows()).toEqual([]);
  });

  it('orders the list pinned first, then most recently updated', async () => {
    await repository.createMemory({ id: 'mem_old', title: 'Old', content: 'o' });
    await repository.createMemory({ id: 'mem_pinned', title: 'Pinned', content: 'p', pinned: true });
    await repository.createMemory({ id: 'mem_new', title: 'New', content: 'n' });
    const ids = (await repository.listMemories()).map((memory) => memory.id);
    expect(ids.indexOf('mem_pinned')).toBe(0);
    expect(ids.indexOf('mem_new')).toBeLessThan(ids.indexOf('mem_old'));
  });

  it('rejects invalid entities through the zod schema', async () => {
    await expect(
      repository.createMemory({ id: 'mem_bad', title: 'Bad', content: 'x', importance: 500 }),
    ).rejects.toThrow();
    await expect(
      repository.createMemory({ id: 'mem_bad', title: '', content: 'x' }),
    ).rejects.toThrow();
  });
});
