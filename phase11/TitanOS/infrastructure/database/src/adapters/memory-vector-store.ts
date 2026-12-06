/**
 * SqliteMemoryVectorStore - the offline embedding store (010 section 16)
 * over the Phase 8 MemoryRepository. Vectors persist on the memories row
 * (migration 0008: embedding / embedding_model); search is an exact
 * brute-force cosine pass over the live vector rows. Qdrant replaces
 * this store when a server is configured - the MemoryVectorStore port
 * is the swap point.
 */
import type { EmbeddingVector, MemoryVectorStore, TitanId, VectorHit } from '@titan/types';
import { cosineSimilarity } from '@titan/types';
import type { MemoryRepository } from '../repositories/memory_repository';

export class SqliteMemoryVectorStore implements MemoryVectorStore {
  readonly backend = 'sqlite' as const;

  constructor(private readonly repository: MemoryRepository) {}

  /**
   * No index to create: embeddings live on the memories rows. The
   * dimensionality is validated on first write instead.
   */
  async ensureReady(_dimensions: number): Promise<void> {
    void _dimensions;
  }

  async upsertMemory(id: TitanId, vector: EmbeddingVector, model: string): Promise<void> {
    await this.repository.saveEmbedding(id, vector, model);
  }

  async removeMemory(id: TitanId): Promise<void> {
    // Archive drops the vector; restoring re-embeds through the engine.
    await this.repository.clearEmbedding(id);
  }

  async search(vector: EmbeddingVector, limit: number): Promise<readonly VectorHit[]> {
    const rows = await this.repository.listVectorRows();
    const hits: VectorHit[] = rows
      .map((row) => ({
        titanId: row.id,
        score: cosineSimilarity(vector, row.vector),
      }))
      .filter((hit) => Number.isFinite(hit.score) && hit.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, limit));
    return hits;
  }
}
