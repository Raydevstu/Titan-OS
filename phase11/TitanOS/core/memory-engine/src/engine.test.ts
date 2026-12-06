import { describe, expect, it } from 'vitest';
import type { CreateMemoryInput, MemoryLink, MemorySearchHit } from '@titan/types';
import { FeatureHashEmbedder } from './embedding';
import { MemoryEngine } from './engine';
import { InMemoryMemoryDataPort, InMemoryVectorStore } from './in-memory';

function input(overrides: Partial<CreateMemoryInput> & { id: string; title: string; content: string }): CreateMemoryInput {
  return { ...overrides };
}

function link(id: string, sourceId: string, targetId: string, type: MemoryLink['type'] = 'RELATED_TO', strength = 60): MemoryLink {
  return { id, sourceId, targetId, type, strength, createdAt: Date.now() };
}

async function harness() {
  const data = new InMemoryMemoryDataPort();
  const vectors = new InMemoryVectorStore();
  const engine = new MemoryEngine({ data, vectors, embedder: new FeatureHashEmbedder() });
  await engine.init();
  return { data, vectors, engine };
}

describe('MemoryEngine capture', () => {
  it('stores, embeds and indexes a captured memory', async () => {
    const { engine, vectors } = await harness();
    const result = await engine.capture(
      input({ id: 'mem_1', title: 'Aurora launch timeline', content: 'The Aurora project launches in March after the benchmarks.' }),
    );
    expect(result.corroboratedWith).toBeNull();
    expect(result.memory.type).toBe('OBSERVATION');
    expect(result.memory.summary.length).toBeGreaterThan(0);
    // The vector was upserted into the store.
    const hits = await vectors.search(await new FeatureHashEmbedder().embed('Aurora launch timeline'), 5);
    expect(hits[0]?.titanId).toBe('mem_1');
    expect(hits[0]?.score).toBeGreaterThan(0.4);
  });

  it('corroborates near-duplicates instead of duplicating them (010 section 19)', async () => {
    const { engine, data } = await harness();
    await engine.capture(
      input({ id: 'mem_a', title: 'Rust toolchain', content: 'TitanOS builds with the Rust toolchain and pnpm workspaces.' }),
    );
    const before = (await data.list()).length;
    const second = await engine.capture(
      input({
        id: 'mem_b',
        title: 'Rust toolchain',
        content: 'TitanOS builds with the Rust toolchain and pnpm workspaces.',
      }),
      { dedupe: true },
    );
    expect(second.corroboratedWith?.id).toBe('mem_a');
    expect(second.memory.id).toBe('mem_a');
    expect(second.memory.confidence).toBe(80);
    expect((await data.list())).toHaveLength(before);

    // A third corroboration promotes to validated (100).
    const third = await engine.capture(
      input({
        id: 'mem_c',
        title: 'Rust toolchain',
        content: 'TitanOS builds with the Rust toolchain and pnpm workspaces.',
      }),
      { dedupe: true },
    );
    expect(third.memory.confidence).toBe(100);
  });

  it('upserts source-captured memories by source key (010 section 9)', async () => {
    const { engine } = await harness();
    const first = await engine.upsertFromSource({
      id: 'mem_note_1',
      title: 'Roadmap note',
      content: 'v1 of the roadmap',
      source: 'notepad:note_1',
    });
    expect(first.created).toBe(true);
    const second = await engine.upsertFromSource({
      id: 'mem_note_2',
      title: 'Roadmap note',
      content: 'v2 of the roadmap with benchmarks',
      source: 'notepad:note_1',
    });
    expect(second.created).toBe(false);
    expect(second.memory.id).toBe('mem_note_1');
    expect(second.memory.content).toContain('v2 of the roadmap');
  });
});

describe('MemoryEngine search', () => {
  it('ranks the related memory first in SEMANTIC mode', async () => {
    const { engine } = await harness();
    await engine.capture(input({ id: 'mem_aurora', title: 'Aurora launch timeline', content: 'Aurora project launch timeline with milestones and benchmarks.' }));
    await engine.capture(input({ id: 'mem_cook', title: 'Pasta recipe', content: 'Cooking pasta with tomato sauce and basil tonight.' }));
    const hits = await engine.search('aurora project launch timeline', 'SEMANTIC', 10);
    expect(hits[0]?.memory.id).toBe('mem_aurora');
    expect(hits[0]?.matchedBy).toBe('SEMANTIC');
    expect(hits[0]?.similarity).toBeGreaterThan(hits[1]?.similarity ?? 0);
  });

  it('uses the FTS keyword path in KEYWORD mode', async () => {
    const { engine, data } = await harness();
    await engine.capture(input({ id: 'mem_k', title: 'Giraffe habitat', content: 'Giraffes roam the savanna.' }));
    const spy = { keywordCalls: 0 };
    const original = data.searchKeyword.bind(data);
    data.searchKeyword = async (query, limit) => {
      spy.keywordCalls += 1;
      return original(query, limit);
    };
    const hits = await engine.search('giraffe', 'KEYWORD', 10);
    expect(spy.keywordCalls).toBe(1);
    expect(hits.map((hit) => hit.memory.id)).toEqual(['mem_k']);
    expect(hits[0]?.matchedBy).toBe('KEYWORD');
  });

  it('blends both sources in HYBRID mode', async () => {
    const { engine } = await harness();
    await engine.capture(input({ id: 'mem_h', title: 'Hybrid search design', content: 'Hybrid search blends keyword and semantic retrieval.' }));
    const hits = await engine.search('hybrid search', 'HYBRID', 10);
    const top = hits[0];
    expect(top?.memory.id).toBe('mem_h');
    expect(top?.matchedBy === 'BOTH' || top?.matchedBy === 'SEMANTIC').toBe(true);
  });

  it('expands over the knowledge graph in GRAPH mode (010 section 26)', async () => {
    const { engine, data } = await harness();
    await engine.capture(input({ id: 'mem_seed', title: 'Qdrant deployment', content: 'Qdrant runs as the vector store sidecar.' }));
    await engine.capture(input({ id: 'mem_child', title: 'Sidecar networking', content: 'The sidecar binds to localhost for tests.' }));
    await engine.capture(input({ id: 'mem_grandchild', title: 'Loopback security', content: 'Loopback binding keeps the port unreachable remotely.' }));
    await data.addLink(link('link_1', 'mem_seed', 'mem_child', 'DEPENDS_ON'));
    await data.addLink(link('link_2', 'mem_child', 'mem_grandchild', 'SUPPORTS'));

    const hits = await engine.search('qdrant vector store', 'GRAPH', 10);
    const ids = hits.map((hit: MemorySearchHit) => hit.memory.id);
    expect(ids).toContain('mem_seed');
    expect(ids).toContain('mem_child');
    expect(ids).toContain('mem_grandchild');
    const grandchild = hits.find((hit) => hit.memory.id === 'mem_grandchild');
    expect(grandchild?.matchedBy).toBe('GRAPH');
    expect(grandchild?.graphDepth).toBe(2);
  });

  it('records access frequency on returned hits (010 section 17)', async () => {
    const { engine, data } = await harness();
    await engine.capture(input({ id: 'mem_acc', title: 'Access tracking', content: 'Access frequency is part of the ranking model.' }));
    await engine.search('access frequency ranking', 'SEMANTIC', 10);
    const memory = await data.get('mem_acc');
    expect(memory?.accessCount).toBeGreaterThan(0);
    expect(memory?.lastAccessedAt).not.toBeNull();
  });

  it('boosts important, confident, recent, connected memories (010 section 27)', async () => {
    const { engine, data } = await harness();
    await engine.capture(input({ id: 'mem_low', title: 'low signal', content: 'garden vegetables lettuce carrots' }));
    await engine.capture(input({ id: 'mem_high', title: 'garden vegetables lettuce carrots', content: 'garden vegetables lettuce carrots', importance: 95, confidence: 100 }));
    await data.addLink(link('link_x', 'mem_high', 'mem_low', 'REFERENCES'));
    const hits = await engine.search('garden vegetables', 'SEMANTIC', 10);
    expect(hits[0]?.memory.id).toBe('mem_high');
    expect(hits[0]?.score).toBeGreaterThan(hits[1]?.score ?? 0);
  });

  it('returns nothing for an empty query', async () => {
    const { engine } = await harness();
    await engine.capture(input({ id: 'mem_e', title: 'Empty', content: 'nothing to see' }));
    expect(await engine.search('   ', 'SEMANTIC', 10)).toEqual([]);
  });
});

describe('MemoryEngine decay (010 section 25)', () => {
  it('archives stale working memories below the threshold', async () => {
    const { engine } = await harness();
    await engine.capture(input({ id: 'mem_stale', title: 'Old scratch', content: 'temporary working note', retention: 'WORKING', importance: 30 }));
    const result = await engine.decay(Date.now() + 30 * 86_400_000);
    expect(result.archived.map((memory) => memory.id)).toContain('mem_stale');
  });

  it('never decays pinned, critical or project-standard memories', async () => {
    const { engine } = await harness();
    await engine.capture(input({ id: 'mem_pin', title: 'Pinned', content: 'pinned scratch note', retention: 'WORKING', importance: 30, pinned: true }));
    await engine.capture(input({ id: 'mem_critical', title: 'Critical', content: 'critical scratch note', retention: 'WORKING', importance: 95 }));
    await engine.capture(input({ id: 'mem_standard', title: 'Standard', content: 'project standard scratch note', retention: 'WORKING', importance: 30, type: 'PROJECT' }));
    const result = await engine.decay(Date.now() + 30 * 86_400_000);
    expect(result.protected.map((memory) => memory.id)).toEqual(
      expect.arrayContaining(['mem_pin', 'mem_critical', 'mem_standard']),
    );
    expect(result.archived).toHaveLength(0);
  });

  it('persists partial decay instead of archiving mid-range memories', async () => {
    const { engine } = await harness();
    await engine.capture(input({ id: 'mem_mid', title: 'Mid range', content: 'a long-term note that slowly fades', retention: 'LONG_TERM', importance: 60 }));
    const result = await engine.decay(Date.now() + 60 * 86_400_000);
    expect(result.decayed.length + result.archived.length).toBe(1);
    if (result.decayed.length === 1) {
      expect(result.decayed[0]?.from).toBe(60);
      expect(result.decayed[0]?.to).toBeLessThan(60);
      expect(result.decayed[0]?.to).toBeGreaterThanOrEqual(25);
    }
  });
});

describe('MemoryEngine reflection (010 sections 22-24)', () => {
  it('flags CONTRADICTS links as contradictions', async () => {
    const { engine, data } = await harness();
    await engine.capture(input({ id: 'mem_a', title: 'Rust build', content: 'The build uses Rust.' }));
    await engine.capture(input({ id: 'mem_b', title: 'Go build', content: 'The build uses Go, not Rust.' }));
    await data.addLink(link('link_c', 'mem_a', 'mem_b', 'CONTRADICTS'));
    const drafts = await engine.reflect();
    const contradiction = drafts.find((draft) => draft.kind === 'CONTRADICTION');
    expect(contradiction?.memoryIds).toEqual(['mem_a', 'mem_b']);
    expect(contradiction?.detail).toContain('contradicting');
  });

  it('observes graph hubs and recommends linking loners', async () => {
    const { engine, data } = await harness();
    await engine.capture(input({ id: 'mem_hub', title: 'Hub memory', content: 'The hub of the knowledge base.', importance: 80 }));
    await engine.capture(input({ id: 'mem_s1', title: 'Spoke one', content: 'Connected to the hub.' }));
    await engine.capture(input({ id: 'mem_s2', title: 'Spoke two', content: 'Also connected to the hub.' }));
    await engine.capture(input({ id: 'mem_s3', title: 'Spoke three', content: 'Linked to the hub too.' }));
    await engine.capture(input({ id: 'mem_loner', title: 'Important loner', content: 'High importance, no links.', importance: 90 }));
    await data.addLink(link('link_1', 'mem_hub', 'mem_s1'));
    await data.addLink(link('link_2', 'mem_hub', 'mem_s2'));
    await data.addLink(link('link_3', 'mem_hub', 'mem_s3'));
    const drafts = await engine.reflect();
    expect(drafts.some((draft) => draft.kind === 'OBSERVATION' && draft.detail.includes('3 links'))).toBe(true);
    const recommendation = drafts.find((draft) => draft.kind === 'RECOMMENDATION');
    expect(recommendation?.memoryIds).toContain('mem_loner');
  });

  it('detects category concentration as a pattern', async () => {
    const { engine } = await harness();
    await engine.capture(input({ id: 'mem_d1', title: 'Decision one', content: 'First decision.', type: 'DECISION' }));
    await engine.capture(input({ id: 'mem_d2', title: 'Decision two', content: 'Second decision.', type: 'DECISION' }));
    await engine.capture(input({ id: 'mem_d3', title: 'Decision three', content: 'Third decision.', type: 'DECISION' }));
    await engine.capture(input({ id: 'mem_f1', title: 'Fact one', content: 'A single fact.', type: 'FACT' }));
    const drafts = await engine.reflect();
    const pattern = drafts.find((draft) => draft.kind === 'PATTERN');
    expect(pattern?.title).toContain('DECISION');
  });

  it('reflects nothing over an empty store', async () => {
    const { engine } = await harness();
    expect(await engine.reflect()).toEqual([]);
  });
});

describe('MemoryEngine context builder (010 sections 28-29)', () => {
  it('packs ranked memories with excerpted content inside the token budget', async () => {
    const { engine } = await harness();
    await engine.capture(input({ id: 'mem_ctx', title: 'Context memory', content: 'A'.repeat(4_000) }));
    const packet = await engine.buildContextPacket('context memory', { tokenBudget: 200 });
    expect(packet.memories[0]?.id).toBe('mem_ctx');
    expect((packet.memories[0]?.content ?? '').length).toBeLessThanOrEqual(240);
    expect(packet.estimatedTokens).toBeLessThanOrEqual(200);
    expect(packet.tokenBudget).toBe(200);
  });
});
