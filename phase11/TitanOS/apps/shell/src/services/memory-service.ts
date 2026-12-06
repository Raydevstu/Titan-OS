/**
 * memory-service - the Memory Engine's persistence, capture and event
 * surface (Phase 8, 010-Agentic-Memory-Engine-Spec / 016 Phase 8:
 * Memory Store, Embeddings, Qdrant Integration, Memory Graph, Memory
 * Search).
 *
 * App -> Service -> Repository -> Database (007 section 2): the Memory
 * view and store never touch storage directly; this service owns the
 * swap points - SqliteMemoryPort over the Phase 8 MemoryRepository with
 * the SQLite vector store (or the QdrantVectorStore when QDRANT_URL is
 * configured) when the database is available, InMemoryMemoryDataPort
 * with the in-memory vector store otherwise, so a persistence failure
 * degrades the engine to in-session memories without bricking it.
 * Mutations publish the 010 section 35 event catalog on the shared bus.
 */
import type {
  CreateMemoryInput,
  Insight,
  Memory,
  MemoryDataPort,
  MemoryEngineStats,
  MemoryGraphEdge,
  MemoryGraphNode,
  MemoryLink,
  MemoryRelationshipType,
  MemorySearchHit,
  MemorySearchMode,
  MemoryVectorStore,
  UpdateMemoryInput,
} from '@titan/types';
import { getEventBus } from '@titan/core-event-bus';
import {
  FeatureHashEmbedder,
  InMemoryMemoryDataPort,
  InMemoryVectorStore,
  MemoryEngine,
  QdrantVectorStore,
  type DecayResult,
} from '@titan/core-memory-engine';
import { createTitanId } from '@titan/state';
import { getLogger } from '@titan/logging';
import type { MemoryRepository } from '@titan/infrastructure-database';
import { getShellDatabase } from './database-service';
import { getNotesService } from './notes-service';
import { useMemoryStore } from '../stores/memory-store';

const log = getLogger('memory-service');

/**
 * Qdrant endpoint for the embedding store (010 section 16). Set
 * VITE_QDRANT_URL (or QDRANT_URL on the desktop host) to point the
 * engine at a Qdrant server; without it the SQLite vector store keeps
 * semantic search fully operational offline.
 */
function qdrantUrl(): string | null {
  const env = import.meta.env as Record<string, string | undefined>;
  const url = env.VITE_QDRANT_URL ?? env.QDRANT_URL;
  return typeof url === 'string' && url.length > 0 ? url : null;
}

/** Storage boundary adapter over the Phase 8 MemoryRepository (SQLite). */
class SqliteMemoryPort implements MemoryDataPort {
  constructor(private readonly repository: MemoryRepository) {}

  async list(includeArchived = false): Promise<readonly Memory[]> {
    return this.repository.listMemories({ includeArchived });
  }

  async get(id: string): Promise<Memory | null> {
    return this.repository.getMemory(id);
  }

  async findBySource(source: string): Promise<readonly Memory[]> {
    return this.repository.findBySource(source);
  }

  async create(input: CreateMemoryInput): Promise<Memory> {
    return this.repository.createMemory(input);
  }

  async update(id: string, patch: UpdateMemoryInput): Promise<Memory | null> {
    return this.repository.updateMemory(id, patch);
  }

  async remove(id: string): Promise<void> {
    return this.repository.archiveMemory(id);
  }

  async restore(id: string): Promise<Memory | null> {
    return this.repository.restoreMemory(id);
  }

  async recordAccess(id: string): Promise<void> {
    return this.repository.recordAccess(id);
  }

  async searchKeyword(query: string, limit: number): Promise<readonly Memory[]> {
    return this.repository.searchKeyword(query, limit);
  }

  async listLinks(): Promise<readonly MemoryLink[]> {
    return this.repository.listLinks();
  }

  async addLink(link: MemoryLink): Promise<MemoryLink> {
    return this.repository.addLink(link);
  }

  async removeLink(id: string): Promise<void> {
    return this.repository.removeLink(id);
  }
}

export interface MemoryServiceRuntime {
  readonly engine: MemoryEngine;
  readonly data: MemoryDataPort;
  readonly vectors: MemoryVectorStore;
  readonly persisted: boolean;
  listMemories(): Promise<readonly Memory[]>;
  getMemory(id: string): Promise<Memory | null>;
  createMemory(input: {
    title: string;
    content: string;
    type?: CreateMemoryInput['type'];
    retention?: CreateMemoryInput['retention'];
    importance?: number;
    confidence?: number;
    stability?: number;
    tags?: readonly string[];
    pinned?: boolean;
  }): Promise<Memory>;
  saveMemory(id: string, patch: UpdateMemoryInput): Promise<Memory | null>;
  archiveMemory(id: string): Promise<void>;
  restoreMemory(id: string): Promise<Memory | null>;
  searchMemories(query: string, mode?: MemorySearchMode, limit?: number): Promise<readonly MemorySearchHit[]>;
  linkMemories(sourceId: string, targetId: string, type: MemoryRelationshipType, strength?: number): Promise<MemoryLink | null>;
  removeLink(id: string): Promise<void>;
  graphSnapshot(): Promise<{ nodes: readonly MemoryGraphNode[]; links: readonly MemoryGraphEdge[] }>;
  runReflection(): Promise<readonly Insight[]>;
  runDecayPass(): Promise<DecayResult>;
  stats(): Promise<MemoryEngineStats>;
}

let service: MemoryServiceRuntime | null = null;
let servicePromise: Promise<MemoryServiceRuntime> | null = null;
let captureBusSubscription: (() => void) | null = null;
let insightsSeen = 0;
let lastDecayAt: number | null = null;

/**
 * Initialize the memory platform (boot stage, 008 section 3). Resolves
 * the swap points over the Phase 8 repository, prepares the vector
 * store, restores the memory list into the store and wires note
 * capture (010 sections 9-11: Notepad is a capture source). Idempotent.
 */
export async function initMemoryService(): Promise<MemoryServiceRuntime> {
  if (service) return service;
  if (servicePromise) return servicePromise;
  servicePromise = (async () => {
    const database = await getShellDatabase();
    const embedder = new FeatureHashEmbedder();
    const data: MemoryDataPort = database ? new SqliteMemoryPort(database.memories) : new InMemoryMemoryDataPort();
    let vectors: MemoryVectorStore;
    if (database) {
      const url = qdrantUrl();
      vectors = url ? new QdrantVectorStore({ url }) : database.memoryVectors;
    } else {
      vectors = new InMemoryVectorStore();
    }
    if (!database) {
      log.warn('memories will not persist (no database)');
    }

    const engine = new MemoryEngine({ data, vectors, embedder });
    try {
      await engine.init();
    } catch (error) {
      // A failed collection handshake (Qdrant down, mismatched
      // dimensions) degrades to the SQLite vector store instead of
      // bricking the engine.
      log.warn('vector store handshake failed; falling back to sqlite vectors', {
        error: String(error),
        backend: vectors.backend,
      });
      vectors = database ? database.memoryVectors : new InMemoryVectorStore();
      await engine.swapVectorStore(vectors);
    }

    const runtime: MemoryServiceRuntime = {
      engine,
      data,
      vectors,
      persisted: database !== null,
      listMemories: () => data.list(false),
      getMemory: (id) => data.get(id),
      createMemory: async (input) => {
        const result = await engine.capture({
          id: createTitanId('memory'),
          title: input.title,
          content: input.content,
          ...(input.type !== undefined ? { type: input.type } : {}),
          ...(input.retention !== undefined ? { retention: input.retention } : {}),
          ...(input.importance !== undefined ? { importance: input.importance } : {}),
          ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
          ...(input.stability !== undefined ? { stability: input.stability } : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
          ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
        });
        publishMemoryEvent('MEMORY_CREATED', {
          memoryId: result.memory.id,
          title: result.memory.title,
          type: result.memory.type,
          corroborated: result.corroboratedWith !== null,
        });
        return result.memory;
      },
      saveMemory: async (id, patch) => {
        const current = await data.get(id);
        const saved = await data.update(id, patch);
        if (!saved) return null;
        const contentChanged =
          current !== null && (patch.content !== undefined || patch.title !== undefined);
        if (contentChanged) {
          await engine.reindex(saved);
        }
        publishMemoryEvent('MEMORY_UPDATED', {
          memoryId: saved.id,
          title: saved.title,
          type: saved.type,
        });
        return saved;
      },
      archiveMemory: async (id) => {
        await data.remove(id);
        await vectors.removeMemory(id);
        publishMemoryEvent('MEMORY_ARCHIVED', { memoryId: id, reason: 'manual' });
      },
      restoreMemory: async (id) => {
        const restored = await data.restore(id);
        if (!restored) return null;
        await engine.reindex(restored);
        publishMemoryEvent('MEMORY_UPDATED', {
          memoryId: restored.id,
          title: restored.title,
          type: restored.type,
        });
        return restored;
      },
      searchMemories: (query, mode = 'SEMANTIC', limit = 10) => engine.search(query, mode, limit),
      linkMemories: async (sourceId, targetId, type, strength = 60) => {
        try {
          const link = await data.addLink({
            id: createTitanId('memory-link'),
            sourceId,
            targetId,
            type,
            strength,
            createdAt: Date.now(),
          });
          publishMemoryEvent('MEMORY_LINKED', {
            sourceId,
            targetId,
            relationship: type,
            strength,
          });
          return link;
        } catch (error) {
          log.warn('memory link rejected', { error: String(error) });
          return null;
        }
      },
      removeLink: async (id) => {
        await data.removeLink(id);
      },
      graphSnapshot: async () => {
        const [memories, links] = await Promise.all([data.list(true), data.listLinks()]);
        const nodes: MemoryGraphNode[] = memories.map((memory) => ({
          id: memory.id,
          title: memory.title,
          type: memory.type,
          importance: memory.importance,
          pinned: memory.pinned,
          archived: memory.deletedAt !== null,
        }));
        const linkNodes = new Set(nodes.map((node) => node.id));
        return {
          nodes,
          links: links
            .filter((link) => linkNodes.has(link.sourceId) && linkNodes.has(link.targetId))
            .map((link) => ({
              id: link.id,
              sourceId: link.sourceId,
              targetId: link.targetId,
              type: link.type,
              strength: link.strength,
            })),
        };
      },
      runReflection: async () => {
        const started = Date.now();
        const drafts = await engine.reflect();
        const insights: Insight[] = drafts.map((draft) => ({
          id: createTitanId('insight'),
          kind: draft.kind,
          title: draft.title,
          detail: draft.detail,
          memoryIds: draft.memoryIds,
          createdAt: Date.now(),
        }));
        insightsSeen = insights.length;
        for (const insight of insights) {
          getEventBus().publish(
            'INSIGHT_CREATED',
            { insightId: insight.id, kind: insight.kind, title: insight.title },
            { source: 'memory-service' },
          );
        }
        getEventBus().publish(
          'REFLECTION_COMPLETED',
          { insightCount: insights.length, durationMs: Date.now() - started },
          { source: 'memory-service' },
        );
        return insights;
      },
      runDecayPass: async () => {
        const result = await engine.decay();
        lastDecayAt = Date.now();
        for (const memory of result.archived) {
          publishMemoryEvent('MEMORY_ARCHIVED', {
            memoryId: memory.id,
            reason: 'decay',
          });
        }
        return result;
      },
      stats: async () => {
        const [live, all, links] = await Promise.all([
          data.list(false),
          data.list(true),
          data.listLinks(),
        ]);
        return {
          total: live.length,
          archived: all.length - live.length,
          links: links.length,
          insights: insightsSeen,
          vectorBackend: vectors.backend,
          embeddingModel: embedder.model,
          embeddingDimensions: embedder.dimensions,
          lastDecayAt,
        };
      },
    };

    // Capture wiring (010 sections 9-11): Notepad saves upsert a
    // source-keyed memory so the engine remembers what was written.
    captureBusSubscription?.();
    captureBusSubscription = getEventBus().subscribe('NOTE_UPDATED', (event) => {
      void captureFromNote(String((event.payload as { noteId?: unknown }).noteId ?? ''));
    });

    service = runtime;
    await useMemoryStore.getState().refresh(runtime);
    log.info('memory platform started', {
      persisted: database !== null,
      vectorBackend: vectors.backend,
      embeddingModel: embedder.model,
    });
    return service;
  })();
  return servicePromise;
}

/** Upsert the memory captured from a saved note (010 section 9: Notepad source). */
async function captureFromNote(noteId: string): Promise<void> {
  const runtime = service;
  if (!runtime || noteId.length === 0) return;
  try {
    const note = await getNotesService()?.getNote(noteId);
    if (!note) return;
    const result = await runtime.engine.upsertFromSource({
      id: createTitanId('memory'),
      title: note.title,
      content: note.content,
      source: `notepad:${note.id}`,
      type: 'DOCUMENT',
      retention: 'SHORT_TERM',
    });
    publishMemoryEvent(result.created ? 'MEMORY_CREATED' : 'MEMORY_UPDATED', {
      memoryId: result.memory.id,
      title: result.memory.title,
      type: result.memory.type,
      source: result.memory.source,
    });
  } catch (error) {
    log.warn('note capture failed', { noteId, error: String(error) });
  }
}

function publishMemoryEvent(type: string, payload: Record<string, unknown>): void {
  getEventBus().publish(type, payload, { source: 'memory-service' });
}

/** The running memory service (null before initMemoryService resolves). */
export function getMemoryService(): MemoryServiceRuntime | null {
  return service;
}

/** Test seam: drop the service and the store state. */
export function resetMemoryServiceForTests(): void {
  captureBusSubscription?.();
  captureBusSubscription = null;
  service = null;
  servicePromise = null;
  insightsSeen = 0;
  lastDecayAt = null;
  useMemoryStore.getState().reset();
}
