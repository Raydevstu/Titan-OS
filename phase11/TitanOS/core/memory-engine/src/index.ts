/**
 * @titan/core-memory-engine - the agentic memory engine (010-Agentic-
 * Memory-Engine-Spec, Phase 8): embedding engine, Qdrant integration,
 * capture / retrieval / decay / reflection / context orchestration.
 *
 * The engine is pure domain logic over the MemoryDataPort and
 * MemoryVectorStore swap points from @titan/types (007 section 2:
 * apps -> services -> repositories -> database; the engine never
 * touches SQL or the event bus).
 */
export { FeatureHashEmbedder, FEATURE_HASH_MODEL, FEATURE_HASH_DIMENSIONS, EMBED_INPUT_LIMIT, fnv1a32, tokenize } from './embedding';
export {
  QdrantVectorStore,
  QDRANT_COLLECTION,
  VectorStoreError,
  qdrantPointId,
} from './qdrant';
export type { QdrantVectorStoreOptions } from './qdrant';
export {
  MemoryEngine,
  DEDUPE_SIMILARITY,
  DECAY_ARCHIVE_THRESHOLD,
  DECAY_PERSIST_DELTA,
  RECENCY_HALF_LIFE_DAYS,
  RETENTION_HALF_LIFE_DAYS,
  RANK_WEIGHTS,
  GRAPH_EXPANSION_DEPTH,
} from './engine';
export type {
  CaptureOptions,
  CaptureResult,
  DecayResult,
  MemoryEngineOptions,
} from './engine';
export { InMemoryMemoryDataPort, InMemoryVectorStore } from './in-memory';
