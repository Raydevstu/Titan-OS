import type {
  CreateMemoryInput,
  EmbeddingVector,
  Memory,
  MemoryDataPort,
  MemoryLink,
  MemoryVectorStore,
  TitanId,
  UpdateMemoryInput,
  VectorHit,
} from '@titan/types';
import { cosineSimilarity } from '@titan/types';

/**
 * In-memory fallbacks for the memory engine swap points: used when the
 * database cannot open (the shell keeps running with session-scoped
 * memories, mirroring the Phase 7 productivity ports) and by the engine
 * unit tests. Behavior matches the SQLite ports: soft delete archives,
 * live-only search, newest-first listing.
 */
export class InMemoryMemoryDataPort implements MemoryDataPort {
  private readonly memories = new Map<string, Memory>();
  private readonly links = new Map<string, MemoryLink>();

  async list(includeArchived = false): Promise<readonly Memory[]> {
    return [...this.memories.values()]
      .filter((memory) => includeArchived || memory.deletedAt === null)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }

  async get(id: TitanId): Promise<Memory | null> {
    return this.memories.get(id) ?? null;
  }

  async findBySource(source: string): Promise<readonly Memory[]> {
    return [...this.memories.values()].filter(
      (memory) => memory.source === source && memory.deletedAt === null,
    );
  }

  async create(input: CreateMemoryInput): Promise<Memory> {
    const now = Date.now();
    const memory: Memory = {
      id: input.id,
      title: input.title,
      content: input.content,
      summary: input.summary ?? deriveInMemorySummary(input.content),
      type: input.type ?? 'OBSERVATION',
      retention: input.retention ?? 'LONG_TERM',
      source: input.source ?? 'memory-app',
      tags: [...(input.tags ?? [])],
      importance: input.importance ?? 50,
      confidence: input.confidence ?? 40,
      stability: input.stability ?? 50,
      pinned: input.pinned ?? false,
      accessCount: 0,
      lastAccessedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.memories.set(memory.id, memory);
    return memory;
  }

  async update(id: TitanId, patch: UpdateMemoryInput): Promise<Memory | null> {
    const current = this.memories.get(id);
    if (!current) return null;
    const next: Memory = {
      ...current,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.content !== undefined ? { content: patch.content } : {}),
      ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
      ...(patch.type !== undefined ? { type: patch.type } : {}),
      ...(patch.retention !== undefined ? { retention: patch.retention } : {}),
      ...(patch.importance !== undefined ? { importance: patch.importance } : {}),
      ...(patch.confidence !== undefined ? { confidence: patch.confidence } : {}),
      ...(patch.stability !== undefined ? { stability: patch.stability } : {}),
      ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
      ...(patch.deletedAt !== undefined ? { deletedAt: patch.deletedAt } : {}),
      ...(patch.tags !== undefined ? { tags: [...patch.tags] } : {}),
      ...(patch.content !== undefined && patch.summary === undefined
        ? { summary: deriveInMemorySummary(patch.content) }
        : {}),
      updatedAt: Date.now(),
    };
    this.memories.set(id, next);
    return next;
  }

  async remove(id: TitanId): Promise<void> {
    const current = this.memories.get(id);
    if (current) this.memories.set(id, { ...current, deletedAt: Date.now() });
  }

  async restore(id: TitanId): Promise<Memory | null> {
    const current = this.memories.get(id);
    if (!current) return null;
    const restored: Memory = { ...current, deletedAt: null, updatedAt: Date.now() };
    this.memories.set(id, restored);
    return restored;
  }

  async recordAccess(id: TitanId): Promise<void> {
    const current = this.memories.get(id);
    if (!current || current.deletedAt !== null) return;
    this.memories.set(id, {
      ...current,
      accessCount: current.accessCount + 1,
      lastAccessedAt: Date.now(),
    });
  }

  async searchKeyword(query: string, limit: number): Promise<readonly Memory[]> {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return [];
    const live = await this.list(false);
    return live
      .filter(
        (memory) =>
          memory.title.toLowerCase().includes(needle) ||
          memory.content.toLowerCase().includes(needle) ||
          memory.summary.toLowerCase().includes(needle),
      )
      .slice(0, Math.max(1, limit));
  }

  async listLinks(): Promise<readonly MemoryLink[]> {
    return [...this.links.values()].sort((a, b) => a.createdAt - b.createdAt);
  }

  async addLink(link: MemoryLink): Promise<MemoryLink> {
    const duplicate = [...this.links.values()].find(
      (existing) =>
        existing.sourceId === link.sourceId &&
        existing.targetId === link.targetId &&
        existing.type === link.type,
    );
    if (duplicate) {
      throw new Error(
        `memory link ${link.sourceId} -> ${link.targetId} (${link.type}) already exists`,
      );
    }
    this.links.set(link.id, link);
    return link;
  }

  async removeLink(id: TitanId): Promise<void> {
    this.links.delete(id);
  }
}

/** First-sentence summary, matching the repository heuristic. */
function deriveInMemorySummary(content: string): string {
  const condensed = content.replace(/\s+/g, ' ').trim();
  if (condensed.length === 0) return '';
  const firstSentence = condensed.split(/(?<=[.!?])\s/)[0] ?? condensed;
  return firstSentence.length <= 200 ? firstSentence : `${firstSentence.slice(0, 197)}...`;
}

/** In-memory vector store: cosine ranking over a Map of vectors. */
export class InMemoryVectorStore implements MemoryVectorStore {
  readonly backend = 'in-memory' as const;

  private readonly vectors = new Map<TitanId, EmbeddingVector>();

  async ensureReady(_dimensions: number): Promise<void> {
    void _dimensions;
  }

  async upsertMemory(id: TitanId, vector: EmbeddingVector, _model: string): Promise<void> {
    this.vectors.set(id, [...vector]);
  }

  async removeMemory(id: TitanId): Promise<void> {
    this.vectors.delete(id);
  }

  async search(vector: EmbeddingVector, limit: number): Promise<readonly VectorHit[]> {
    return [...this.vectors.entries()]
      .map(([titanId, candidate]) => ({
        titanId,
        score: cosineSimilarity(vector, candidate),
      }))
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, limit));
  }
}
