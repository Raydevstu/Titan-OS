import type {
  ContextPacket,
  CreateMemoryInput,
  EmbeddingProvider,
  InsightDraft,
  Memory,
  MemoryDataPort,
  MemoryLink,
  MemoryMatchKind,
  MemorySearchHit,
  MemorySearchMode,
  MemoryVectorStore,
  UpdateMemoryInput,
} from '@titan/types';
import { cosineSimilarity } from '@titan/types';

/**
 * MemoryEngine - the intelligence backbone of TitanOS (010 sections
 * 10-29): capture (normalize -> classify -> embed -> store), semantic /
 * keyword / hybrid / graph retrieval with the section 27 ranking
 * factors, the decay engine (section 25), the reflection engine
 * (sections 22-24) and the context builder (sections 28-29).
 *
 * The engine operates purely over the MemoryDataPort and
 * MemoryVectorStore swap points; it never touches SQL, the event bus or
 * storage details. Callers (the shell memory service) own ids, events
 * and the fallback wiring (007 section 2 layering).
 */

/** Cosine above which a new capture corroborates an existing memory (010 section 19: multiple sources). */
export const DEDUPE_SIMILARITY = 0.95;

/** Effective importance below this archives a memory (010 section 25). */
export const DECAY_ARCHIVE_THRESHOLD = 25;

/** Persist a decayed score only when it drops at least this far. */
export const DECAY_PERSIST_DELTA = 5;

/** Recency half-life in days for the ranking factor (010 section 27). */
export const RECENCY_HALF_LIFE_DAYS = 7;

/** Retention-driven decay half-life in days (010 section 5). */
export const RETENTION_HALF_LIFE_DAYS: Readonly<Record<Memory['retention'], number>> = {
  WORKING: 1,
  SHORT_TERM: 7,
  EPISODIC: 30,
  LONG_TERM: 90,
  SEMANTIC: 180,
};

/** Ranking weights (010 section 27: similarity, importance, confidence, recency, relationship strength). */
export const RANK_WEIGHTS = {
  similarity: 0.55,
  importance: 0.2,
  confidence: 0.1,
  recency: 0.1,
  links: 0.05,
} as const;

/** GRAPH mode seeds from the hybrid pass, then expands this many hops. */
export const GRAPH_EXPANSION_DEPTH = 2;

/**
 * Minimum vector similarity for a semantic hit (010 section 27:
 * ranking factors only apply to relevant candidates; below this the
 * hit is hash noise, not related text).
 */
export const SEMANTIC_MIN_RELEVANCE = 0.15;

/** Internal candidate before ranking. */
interface CandidateHit {
  readonly memory: Memory;
  readonly similarity: number;
  readonly matchedBy: MemoryMatchKind;
  readonly graphDepth: number;
}

export interface CaptureOptions {
  /** Corroborate near-duplicates instead of storing them (010 section 19). */
  readonly dedupe?: boolean;
}

export interface CaptureResult {
  readonly memory: Memory;
  /** The near-duplicate that absorbed this capture, when dedupe hit. */
  readonly corroboratedWith: Memory | null;
}

export interface DecayResult {
  readonly archived: readonly Memory[];
  readonly decayed: readonly { id: string; from: number; to: number }[];
  /** Memories skipped as decay-protected (010 section 25). */
  readonly protected: readonly Memory[];
}

export interface MemoryEngineOptions {
  readonly data: MemoryDataPort;
  readonly vectors: MemoryVectorStore;
  readonly embedder: EmbeddingProvider;
}

export class MemoryEngine {
  readonly embedder: EmbeddingProvider;
  protected readonly data: MemoryDataPort;
  protected vectors: MemoryVectorStore;

  constructor(options: MemoryEngineOptions) {
    this.data = options.data;
    this.vectors = options.vectors;
    this.embedder = options.embedder;
  }

  /** Prepare the vector store for the embedder's dimensionality. */
  async init(): Promise<void> {
    await this.vectors.ensureReady(this.embedder.dimensions);
  }

  /**
   * Swap the vector store (e.g. a failed Qdrant handshake degrades to
   * the SQLite vector store) and re-prepare it.
   */
  async swapVectorStore(vectors: MemoryVectorStore): Promise<void> {
    this.vectors = vectors;
    await this.init();
  }

  // ----------------------------------------------------------------
  // Capture (010 sections 10-11)
  // ----------------------------------------------------------------

  /**
   * Capture a memory: classify defaults, embed the text, store the row
   * and upsert the vector. With dedupe, a near-identical live memory
   * absorbs the capture instead: its confidence rises (single source
   * 40 -> multiple sources 80 -> validated 100, 010 section 19) and
   * its access count bumps - no duplicate row is written.
   */
  async capture(input: CreateMemoryInput, options: CaptureOptions = {}): Promise<CaptureResult> {
    if (options.dedupe) {
      const vector = await this.embedder.embed(embeddingText(input.title, input.content));
      const near = await this.vectors.search(vector, 5);
      for (const hit of near) {
        if (hit.score < DEDUPE_SIMILARITY) break;
        const existing = await this.liveMemory(hit.titanId);
        if (!existing) continue;
        const confidence = existing.confidence >= 80 ? 100 : 80;
        const merged = await this.data.update(existing.id, { confidence });
        await this.data.recordAccess(existing.id);
        if (merged) {
          return { memory: merged, corroboratedWith: existing };
        }
      }
    }

    const created = await this.data.create(input);
    await this.reindex(created);
    return { memory: created, corroboratedWith: null };
  }

  /**
   * Upsert the memory captured from one source (010 section 9): a live
   * memory with the same source key is updated in place and re-indexed;
   * otherwise a new memory is captured.
   */
  async upsertFromSource(
    input: Omit<CreateMemoryInput, 'source'> & { source: string },
  ): Promise<{ memory: Memory; created: boolean }> {
    const existing = (await this.data.findBySource(input.source))[0];
    if (existing) {
      const patch: UpdateMemoryInput = {
        title: input.title,
        content: input.content,
        ...(input.summary !== undefined ? { summary: input.summary } : {}),
        ...(input.importance !== undefined ? { importance: input.importance } : {}),
        ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
      };
      const updated = await this.data.update(existing.id, patch);
      if (updated) {
        await this.reindex(updated);
        return { memory: updated, created: false };
      }
    }
    const created = await this.data.create(input);
    await this.reindex(created);
    return { memory: created, created: true };
  }

  /** Re-embed and re-index a memory after a content change or restore. */
  async reindex(memory: Memory): Promise<void> {
    const vector = await this.embedder.embed(embeddingText(memory.title, memory.content));
    await this.vectors.upsertMemory(memory.id, vector, this.embedder.model);
  }

  // ----------------------------------------------------------------
  // Retrieval (010 sections 26-27)
  // ----------------------------------------------------------------

  /**
   * Search across the four retrieval modes. Ranking blends similarity,
   * importance, confidence, recency and relationship strength; GRAPH
   * mode seeds from the hybrid pass and expands over the knowledge
   * graph. Top hits record access frequency (010 section 17).
   */
  async search(
    query: string,
    mode: MemorySearchMode = 'SEMANTIC',
    limit = 10,
  ): Promise<readonly MemorySearchHit[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) return [];

    const keyword =
      mode === 'KEYWORD' || mode === 'HYBRID' || mode === 'GRAPH'
        ? await this.keywordHits(trimmed, 50)
        : new Map<string, Memory>();
    const semantic =
      mode === 'SEMANTIC' || mode === 'HYBRID' || mode === 'GRAPH'
        ? await this.semanticHits(trimmed, 50)
        : new Map<string, { memory: Memory; similarity: number }>();

    let candidates = this.mergeHits(keyword, semantic, limit);
    if (mode === 'GRAPH') {
      candidates = await this.expandOverGraph(candidates, limit);
    }
    if (candidates.length === 0) return [];

    const links = await this.data.listLinks();
    const ranked = candidates
      .map((candidate) => this.rankHit(candidate, candidates, links))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, limit));

    for (const hit of ranked.slice(0, 10)) {
      await this.data.recordAccess(hit.memory.id);
    }
    return ranked;
  }

  /** FTS5 keyword hits keyed by memory id (position-based relevance). */
  private async keywordHits(query: string, limit: number): Promise<Map<string, Memory>> {
    const memories = await this.data.searchKeyword(query, limit);
    const hits = new Map<string, Memory>();
    for (const memory of memories) {
      hits.set(memory.id, memory);
    }
    return hits;
  }

  /** Vector hits keyed by memory id, hydrated through the data port. */
  private async semanticHits(
    query: string,
    limit: number,
  ): Promise<Map<string, { memory: Memory; similarity: number }>> {
    const vector = await this.embedder.embed(query);
    const near = await this.vectors.search(vector, limit);
    const hits = new Map<string, { memory: Memory; similarity: number }>();
    for (const hit of near) {
      if (hit.score < SEMANTIC_MIN_RELEVANCE) continue;
      if (hits.has(hit.titanId)) continue;
      const memory = await this.liveMemory(hit.titanId);
      if (!memory) continue;
      hits.set(memory.id, { memory, similarity: hit.score });
    }
    return hits;
  }

  /** Blend the two hit sources into the shared candidate shape. */
  private mergeHits(
    keyword: ReadonlyMap<string, Memory>,
    semantic: ReadonlyMap<string, { memory: Memory; similarity: number }>,
    limit: number,
  ): CandidateHit[] {
    const merged = new Map<string, { memory: Memory; similarity: number; matchedBy: MemoryMatchKind }>();
    keyword.forEach((memory, id) => {
      merged.set(id, { memory, similarity: 0, matchedBy: 'KEYWORD' });
    });
    semantic.forEach((entry, id) => {
      const existing = merged.get(id);
      if (existing) {
        merged.set(id, { ...existing, similarity: entry.similarity, matchedBy: 'BOTH' });
      } else {
        merged.set(id, { memory: entry.memory, similarity: entry.similarity, matchedBy: 'SEMANTIC' });
      }
    });
    // Keyword-only hits keep a positional pseudo-similarity so they
    // rank fairly against semantic hits in the blended formula.
    let position = 0;
    const keywordOrder = new Map<string, number>();
    keyword.forEach((_memory, id) => {
      keywordOrder.set(id, position);
      position += 1;
    });
    const candidates: CandidateHit[] = [...merged.entries()].map(([id, entry]) => ({
      memory: entry.memory,
      similarity:
        entry.matchedBy === 'KEYWORD'
          ? Math.max(0.2, 1 - (keywordOrder.get(id) ?? 0) / Math.max(4, keywordOrder.size))
          : entry.similarity,
      matchedBy: entry.matchedBy,
      graphDepth: 0,
    }));
    return candidates.slice(0, Math.max(1, limit) * 2);
  }

  /** GRAPH mode: BFS over memory_links from the seed hits (010 section 26). */
  private async expandOverGraph(
    seeds: readonly CandidateHit[],
    limit: number,
  ): Promise<CandidateHit[]> {
    const links = await this.data.listLinks();
    const adjacency = new Map<string, string[]>();
    for (const link of links) {
      append(adjacency, link.sourceId, link.targetId);
      append(adjacency, link.targetId, link.sourceId);
    }

    const results = new Map<string, CandidateHit>();
    for (const seed of seeds) {
      results.set(seed.memory.id, { ...seed, graphDepth: 0 });
    }
    const frontier = seeds.map((seed) => ({
      id: seed.memory.id,
      depth: 0,
      similarity: seed.similarity,
    }));
    const visited = new Set<string>(frontier.map((entry) => entry.id));
    while (frontier.length > 0) {
      const current = frontier.shift();
      if (!current || current.depth >= GRAPH_EXPANSION_DEPTH) continue;
      for (const neighborId of adjacency.get(current.id) ?? []) {
        if (visited.has(neighborId)) continue;
        visited.add(neighborId);
        const neighbor = await this.liveMemory(neighborId);
        if (!neighbor) continue;
        const similarity = Math.max(0.1, current.similarity * 0.6);
        results.set(neighborId, {
          memory: neighbor,
          similarity,
          matchedBy: 'GRAPH',
          graphDepth: current.depth + 1,
        });
        frontier.push({ id: neighborId, depth: current.depth + 1, similarity });
        if (results.size >= limit * 2) {
          return [...results.values()];
        }
      }
    }
    return [...results.values()];
  }

  /** The ranking formula (010 section 27). */
  private rankHit(
    candidate: CandidateHit,
    allCandidates: readonly CandidateHit[],
    links: readonly MemoryLink[],
  ): MemorySearchHit {
    const { memory } = candidate;
    const ageDays = Math.max(0, (Date.now() - memory.updatedAt) / 86_400_000);
    const recency = Math.pow(2, -ageDays / RECENCY_HALF_LIFE_DAYS);
    const otherIds = new Set(
      allCandidates.filter((entry) => entry.memory.id !== memory.id).map((entry) => entry.memory.id),
    );
    let linkedHits = 0;
    for (const link of links) {
      if (
        (link.sourceId === memory.id && otherIds.has(link.targetId)) ||
        (link.targetId === memory.id && otherIds.has(link.sourceId))
      ) {
        linkedHits += 1;
      }
    }
    const linkBonus = otherIds.size === 0 ? 0 : Math.min(1, linkedHits / otherIds.size);
    const score =
      RANK_WEIGHTS.similarity * clamp01(candidate.similarity) +
      RANK_WEIGHTS.importance * (memory.importance / 100) +
      RANK_WEIGHTS.confidence * (memory.confidence / 100) +
      RANK_WEIGHTS.recency * recency +
      RANK_WEIGHTS.links * linkBonus;
    return {
      memory,
      score,
      similarity: clamp01(candidate.similarity),
      graphDepth: candidate.graphDepth,
      matchedBy: candidate.matchedBy,
    };
  }

  // ----------------------------------------------------------------
  // Decay (010 section 25)
  // ----------------------------------------------------------------

  /**
   * One decay pass: retention-driven half-lives shrink importance over
   * time, access frequency and stability damp the decay, and memories
   * falling below the archive threshold are archived. Pinned memories,
   * critical memories (importance >= 90) and project standards
   * (PROJECT category) never decay.
   */
  async decay(now: number = Date.now()): Promise<DecayResult> {
    const memories = await this.data.list(false);
    const archived: Memory[] = [];
    const decayed: { id: string; from: number; to: number }[] = [];
    const protectedMemories: Memory[] = [];

    for (const memory of memories) {
      if (isDecayProtected(memory)) {
        protectedMemories.push(memory);
        continue;
      }
      const ageDays = Math.max(0, (now - memory.updatedAt) / 86_400_000);
      const halfLife = RETENTION_HALF_LIFE_DAYS[memory.retention] ?? RETENTION_HALF_LIFE_DAYS.LONG_TERM;
      const accessBoost = 1 + Math.min(0.5, memory.accessCount * 0.05);
      const stabilityFactor = 0.5 + memory.stability / 200;
      const effective = Math.round(
        memory.importance * Math.pow(2, -ageDays / halfLife) * accessBoost * stabilityFactor,
      );
      if (effective < DECAY_ARCHIVE_THRESHOLD) {
        await this.data.update(memory.id, { deletedAt: now });
        await this.vectors.removeMemory(memory.id);
        archived.push({ ...memory, deletedAt: now });
      } else if (effective <= memory.importance - DECAY_PERSIST_DELTA) {
        await this.data.update(memory.id, { importance: effective });
        decayed.push({ id: memory.id, from: memory.importance, to: effective });
      }
    }
    return { archived, decayed, protected: protectedMemories };
  }

  // ----------------------------------------------------------------
  // Reflection (010 sections 22-24)
  // ----------------------------------------------------------------

  /**
   * Reflect over the memory store and the knowledge graph: hub
   * observations, category patterns, CONTRADICTS warnings and linking
   * recommendations (010 sections 23-24). Deterministic; capped at
   * eight drafts.
   */
  async reflect(): Promise<readonly InsightDraft[]> {
    const memories = await this.data.list(false);
    const links = await this.data.listLinks();
    if (memories.length === 0) return [];
    const drafts: InsightDraft[] = [];

    // Contradiction analysis (010 section 24).
    for (const link of links) {
      if (link.type !== 'CONTRADICTS') continue;
      const source = memories.find((memory) => memory.id === link.sourceId);
      const target = memories.find((memory) => memory.id === link.targetId);
      if (!source || !target) continue;
      drafts.push({
        kind: 'CONTRADICTION',
        title: `"${source.title}" contradicts "${target.title}"`,
        detail:
          `${source.title} and ${target.title} are linked as contradicting ` +
          `(strength ${link.strength}). Reconcile them or record which fact supersedes the other.`,
        memoryIds: [source.id, target.id],
      });
    }

    // Hub observation: memories anchoring the graph.
    const degree = new Map<string, number>();
    for (const link of links) {
      degree.set(link.sourceId, (degree.get(link.sourceId) ?? 0) + 1);
      degree.set(link.targetId, (degree.get(link.targetId) ?? 0) + 1);
    }
    const hubs = [...degree.entries()]
      .filter(([, count]) => count >= 3)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2);
    for (const [hubId, count] of hubs) {
      const hub = memories.find((memory) => memory.id === hubId);
      if (!hub) continue;
      drafts.push({
        kind: 'OBSERVATION',
        title: `"${hub.title}" anchors the knowledge graph`,
        detail:
          `"${hub.title}" carries ${count} links - other memories gravitate around it; ` +
          `consider promoting it to a PROJECT or DECISION with high importance.`,
        memoryIds: [hub.id],
      });
    }

    // Category pattern (010 section 23: detect patterns).
    const byType = new Map<string, Memory[]>();
    for (const memory of memories) {
      const bucket = byType.get(memory.type) ?? [];
      bucket.push(memory);
      byType.set(memory.type, bucket);
    }
    let dominant: { type: string; bucket: readonly Memory[] } | null = null;
    for (const [type, bucket] of byType) {
      if (dominant === null || bucket.length > dominant.bucket.length) {
        dominant = { type, bucket };
      }
    }
    if (dominant && dominant.bucket.length >= 3 && dominant.bucket.length / memories.length >= 0.4) {
      drafts.push({
        kind: 'PATTERN',
        title: `${dominant.bucket.length} of ${memories.length} memories are ${dominant.type}`,
        detail:
          `${dominant.type} memories dominate the store (${dominant.bucket.length} of ${memories.length}). ` +
          `If that matches the workspace's focus, link them into the knowledge graph; if not, diversify the capture sources.`,
        memoryIds: dominant.bucket.slice(0, 6).map((memory) => memory.id),
      });
    }

    // Linking recommendation: high-importance loners (010 section 23).
    const loners = memories.filter((memory) => memory.importance >= 70 && !degree.has(memory.id));
    if (loners.length > 0) {
      drafts.push({
        kind: 'RECOMMENDATION',
        title: `${loners.length} high-importance memor${loners.length === 1 ? 'y has' : 'ies have'} no graph links`,
        detail:
          `High-importance memories without links cannot be reached by graph search: ` +
          `${loners.slice(0, 3).map((memory) => `"${memory.title}"`).join(', ')}${loners.length > 3 ? ', …' : ''}. ` +
          `Link them to related memories.`,
        memoryIds: loners.slice(0, 6).map((memory) => memory.id),
      });
    }

    return drafts.slice(0, 8);
  }

  // ----------------------------------------------------------------
  // Context builder (010 sections 28-29)
  // ----------------------------------------------------------------

  /**
   * Build a compressed context packet for agents: hybrid retrieval,
   * summaries first, content excerpted, trimmed to the token budget
   * by dropping the lowest-ranked memories.
   */
  async buildContextPacket(
    topic: string,
    options: { limit?: number; tokenBudget?: number } = {},
  ): Promise<ContextPacket> {
    const limit = options.limit ?? 8;
    const tokenBudget = options.tokenBudget ?? 2_000;
    const hits = await this.search(topic, 'HYBRID', limit);
    const compressed = hits.map((hit) => ({
      ...hit.memory,
      content: excerpt(hit.memory.content),
    }));
    let memories: Memory[] = compressed;
    let tokens = estimateTokens(memories);
    while (memories.length > 1 && tokens > tokenBudget) {
      memories = memories.slice(0, memories.length - 1);
      tokens = estimateTokens(memories);
    }
    return {
      topic,
      memories,
      tokenBudget,
      estimatedTokens: tokens,
      builtAt: Date.now(),
    };
  }

  /** A live (non-archived) memory by id, or null. */
  protected async liveMemory(id: string): Promise<Memory | null> {
    const memory = await this.data.get(id);
    return memory && memory.deletedAt === null ? memory : null;
  }
}

function isDecayProtected(memory: Memory): boolean {
  return memory.pinned || memory.importance >= 90 || memory.type === 'PROJECT';
}

/** Title + content is the embedding input (010 section 10 chunking: one vector per memory). */
function embeddingText(title: string, content: string): string {
  return `${title}\n${content}`;
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function append(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key) ?? [];
  list.push(value);
  map.set(key, list);
}

function excerpt(content: string): string {
  const condensed = content.replace(/\s+/g, ' ').trim();
  return condensed.length <= 240 ? condensed : `${condensed.slice(0, 237)}...`;
}

function estimateTokens(memories: readonly Memory[]): number {
  let characters = 0;
  for (const memory of memories) {
    characters += memory.title.length + memory.summary.length + memory.content.length;
  }
  return Math.ceil(characters / 4);
}

export { cosineSimilarity };
