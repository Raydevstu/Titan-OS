import type { EpochMs, TitanId } from './common';

/**
 * Memory engine contracts (010-Agentic-Memory-Engine-Spec).
 *
 * The Memory object (010 section 7) with the scoring axes of section 17,
 * the knowledge-graph link of section 15 and the retention layers of
 * section 5. Storage lives behind the MemoryDataPort / MemoryVectorStore
 * swap points (004 section: only repositories execute SQL; Qdrant is the
 * embedding store of record, 010 section 16).
 */

/** Memory categories (010 section 8 - the Memory object's `type`). */
export type MemoryType =
  | 'FACT'
  | 'DECISION'
  | 'TASK'
  | 'PROJECT'
  | 'CONVERSATION'
  | 'DOCUMENT'
  | 'OBSERVATION'
  | 'RELATIONSHIP'
  | 'PREDICTION'
  | 'INSIGHT';

/** Retention layers (004 memories layer values / 010 section 5). */
export type MemoryRetention =
  | 'WORKING'
  | 'SHORT_TERM'
  | 'LONG_TERM'
  | 'SEMANTIC'
  | 'EPISODIC';

/** Knowledge-graph relationship types (010 section 14). */
export type MemoryRelationshipType =
  | 'DEPENDS_ON'
  | 'RELATED_TO'
  | 'CREATED_BY'
  | 'SUPPORTS'
  | 'CONTRADICTS'
  | 'REFERENCES'
  | 'INFLUENCES';

/** A stored memory (010 section 7 + section 17 scores, 0-100 each). */
export interface Memory {
  readonly id: TitanId;
  readonly title: string;
  readonly content: string;
  readonly summary: string;
  readonly type: MemoryType;
  readonly retention: MemoryRetention;
  readonly source: string;
  readonly tags: readonly string[];
  readonly importance: number;
  readonly confidence: number;
  readonly stability: number;
  /** Pinned memories never decay (010 section 25). */
  readonly pinned: boolean;
  /** Access frequency (010 section 17). */
  readonly accessCount: number;
  readonly lastAccessedAt: EpochMs | null;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
  /** Soft delete doubles as archive (004 section 9 / 010 section 35). */
  readonly deletedAt: EpochMs | null;
}

export interface CreateMemoryInput {
  readonly id: TitanId;
  readonly title: string;
  readonly content: string;
  readonly summary?: string;
  readonly type?: MemoryType;
  readonly retention?: MemoryRetention;
  readonly source?: string;
  readonly tags?: readonly string[];
  readonly importance?: number;
  readonly confidence?: number;
  readonly stability?: number;
  readonly pinned?: boolean;
}

export interface UpdateMemoryInput {
  readonly title?: string;
  readonly content?: string;
  readonly summary?: string;
  readonly type?: MemoryType;
  readonly retention?: MemoryRetention;
  readonly tags?: readonly string[];
  readonly importance?: number;
  readonly confidence?: number;
  readonly stability?: number;
  readonly pinned?: boolean;
  readonly deletedAt?: EpochMs | null;
}

/** One knowledge-graph edge (010 section 15 MemoryLink). */
export interface MemoryLink {
  readonly id: TitanId;
  readonly sourceId: TitanId;
  readonly targetId: TitanId;
  readonly type: MemoryRelationshipType;
  /** 0-100 edge weight. */
  readonly strength: number;
  readonly createdAt: EpochMs;
}

/** Retrieval modes (010 section 26). */
export type MemorySearchMode = 'KEYWORD' | 'SEMANTIC' | 'HYBRID' | 'GRAPH';

/** How a hit matched (hybrid + graph expansion reporting). */
export type MemoryMatchKind = 'KEYWORD' | 'SEMANTIC' | 'BOTH' | 'GRAPH';

/** One ranked search result (010 section 27 ranking factors). */
export interface MemorySearchHit {
  readonly memory: Memory;
  /** Blended 0-1 relevance (similarity, importance, confidence, recency, links). */
  readonly score: number;
  /** Semantic cosine similarity 0-1 (0 for pure keyword hits). */
  readonly similarity: number;
  /** 0 = direct hit, >0 = graph-expansion hop count (GRAPH mode). */
  readonly graphDepth: number;
  readonly matchedBy: MemoryMatchKind;
}

/** Knowledge-graph snapshot for rendering and analysis. */
export interface MemoryGraphNode {
  readonly id: TitanId;
  readonly title: string;
  readonly type: MemoryType;
  readonly importance: number;
  readonly pinned: boolean;
  readonly archived: boolean;
}

export interface MemoryGraphEdge {
  readonly id: TitanId;
  readonly sourceId: TitanId;
  readonly targetId: TitanId;
  readonly type: MemoryRelationshipType;
  readonly strength: number;
}

export interface MemoryGraphSnapshot {
  readonly nodes: readonly MemoryGraphNode[];
  readonly links: readonly MemoryGraphEdge[];
}

/** Reflection output kinds (010 sections 22-24). */
export type InsightKind = 'OBSERVATION' | 'PATTERN' | 'RECOMMENDATION' | 'CONTRADICTION';

/** A generated insight (010 section 23). Ids are assigned by the caller. */
export interface Insight {
  readonly id: TitanId;
  readonly kind: InsightKind;
  readonly title: string;
  readonly detail: string;
  readonly memoryIds: readonly TitanId[];
  readonly createdAt: EpochMs;
}

/** Reflection output before the caller assigns ids and timestamps. */
export interface InsightDraft {
  readonly kind: InsightKind;
  readonly title: string;
  readonly detail: string;
  readonly memoryIds: readonly TitanId[];
}

/** Compressed context packet for agents (010 sections 28-29). */
export interface ContextPacket {
  readonly topic: string;
  readonly memories: readonly Memory[];
  readonly tokenBudget: number;
  readonly estimatedTokens: number;
  readonly builtAt: EpochMs;
}

/** Dense embedding vector (010 section 16). */
export type EmbeddingVector = readonly number[];

/**
 * Cosine similarity between two vectors of equal dimensionality
 * (-1..1; 0 for empty or orthogonal vectors). The canonical measure of
 * the EmbeddingVector contract, shared by the vector stores, the
 * embedding engine and ranking.
 */
export function cosineSimilarity(a: EmbeddingVector, b: EmbeddingVector): number {
  const length = Math.min(a.length, b.length);
  if (length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    dot += left * right;
    normA += left * left;
    normB += right * right;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** One vector-store search result. */
export interface VectorHit {
  readonly titanId: TitanId;
  /** Similarity score from the store (cosine 0-1 for Qdrant Cosine collections). */
  readonly score: number;
}

/**
 * MemoryVectorStore - the embedding store port (010 section 16).
 * Qdrant is the store of record; the SQLite-backed implementation keeps
 * semantic search fully operational offline (016 Phase 8 acceptance).
 */
export interface MemoryVectorStore {
  readonly backend: 'qdrant' | 'sqlite' | 'in-memory';
  /** Create the collection / prepare the index for the given dimensionality. */
  ensureReady(dimensions: number): Promise<void>;
  /** Store the vector under the embedding model label. */
  upsertMemory(id: TitanId, vector: EmbeddingVector, model: string): Promise<void>;
  removeMemory(id: TitanId): Promise<void>;
  search(vector: EmbeddingVector, limit: number): Promise<readonly VectorHit[]>;
}

/** Dense-vector provider contract (the embedding engine, 010 section 16). */
export interface EmbeddingProvider {
  /** Stable model label persisted next to each vector. */
  readonly model: string;
  readonly dimensions: number;
  embed(text: string): Promise<EmbeddingVector>;
}

/**
 * MemoryDataPort - the storage boundary the memory engine operates over
 * (007 section 2: App -> Service -> Repository -> Database; the engine
 * never touches SQL). Implemented by the SQLite port over the Phase 8
 * MemoryRepository and by the in-memory fallback port.
 */
export interface MemoryDataPort {
  list(includeArchived?: boolean): Promise<readonly Memory[]>;
  get(id: TitanId): Promise<Memory | null>;
  findBySource(source: string): Promise<readonly Memory[]>;
  create(input: CreateMemoryInput): Promise<Memory>;
  update(id: TitanId, patch: UpdateMemoryInput): Promise<Memory | null>;
  /** Archive (soft delete, 004 section 9). */
  remove(id: TitanId): Promise<void>;
  restore(id: TitanId): Promise<Memory | null>;
  /** Bump access frequency + recency (010 section 17). */
  recordAccess(id: TitanId): Promise<void>;
  /** Keyword search over the FTS5 index (010 section 26). */
  searchKeyword(query: string, limit: number): Promise<readonly Memory[]>;
  listLinks(): Promise<readonly MemoryLink[]>;
  addLink(link: MemoryLink): Promise<MemoryLink>;
  removeLink(id: TitanId): Promise<void>;
}

/** Memory-engine telemetry (010 section 37 memory dashboard). */
export interface MemoryEngineStats {
  readonly total: number;
  readonly archived: number;
  readonly links: number;
  readonly insights: number;
  readonly vectorBackend: string;
  readonly embeddingModel: string;
  readonly embeddingDimensions: number;
  readonly lastDecayAt: EpochMs | null;
}
