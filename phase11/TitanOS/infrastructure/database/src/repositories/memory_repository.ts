/**
 * MemoryRepository - memories, knowledge-graph links, tags, FTS5 keyword
 * search and vector persistence (007 section 22 / 010 sections 7-8,
 * 14-17, 25-26 / 004-Database-Spec memories schema).
 *
 * Memories are soft-deleted (004 section 9): deleted_at doubles as the
 * archive state behind MEMORY_ARCHIVED (010 section 35). Embeddings are
 * persisted on the row (embedding / embedding_model) for the SQLite
 * vector store; Qdrant owns vectors when it is the configured backend.
 * The FTS5 memories_fts index is kept in sync through the migration's
 * triggers, exactly like notes_fts.
 */
import type {
  CreateMemoryInput,
  Memory,
  MemoryLink,
  MemoryRetention,
  MemoryType,
  UpdateMemoryInput,
} from '@titan/types';
import { createMemoryInputSchema, memoryLinkSchema, memorySchema, updateMemoryInputSchema } from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { BaseRepository } from './base_repository';
import type { SqlRow } from '../provider/driver';
import { flag, integer, integerOrNull, text } from './rows';

const MEMORY_COLUMNS =
  'id, title, content, summary, memory_type, retention, importance, confidence, ' +
  'stability, source, pinned, access_count, last_accessed_at, created_at, updated_at, deleted_at';

/** Same columns, qualified for queries joining memories_fts. */
const MEMORY_COLUMNS_QUALIFIED = MEMORY_COLUMNS.split(', ')
  .map((column) => `m.${column}`)
  .join(', ');

/** Defaults applied when a create input omits the optional fields (010 sections 8, 17-19, 5). */
export const MEMORY_DEFAULTS = {
  type: 'OBSERVATION' as MemoryType,
  retention: 'LONG_TERM' as MemoryRetention,
  importance: 50,
  confidence: 40,
  stability: 50,
  source: 'memory-app',
};

export interface ListMemoriesFilter {
  /** Include soft-deleted (archived) memories. */
  readonly includeArchived?: boolean;
  /** Filter by memory category (010 section 8). */
  readonly type?: MemoryType;
  /** Filter by capture source (010 section 9). */
  readonly source?: string;
  readonly limit?: number;
}

export class MemoryRepository extends BaseRepository<Memory> {
  constructor(client: DatabaseClient, audit: AuditSink) {
    super(client, audit, {
      table: 'memories',
      // Embedding columns are deliberately excluded: vectors are written
      // only through saveEmbedding so entity updates never wipe them.
      columns: [
        'id', 'title', 'content', 'summary', 'memory_type', 'retention', 'importance',
        'confidence', 'stability', 'source', 'pinned', 'access_count', 'last_accessed_at',
        'created_at', 'updated_at', 'deleted_at',
      ],
      entityName: 'memory',
      softDelete: true,
      schema: memorySchema,
      mapRow: mapMemoryRow,
      mapEntity: (memory) => [
        memory.id,
        memory.title,
        memory.content,
        memory.summary,
        memory.type,
        memory.retention,
        memory.importance,
        memory.confidence,
        memory.stability,
        memory.source,
        memory.pinned ? 1 : 0,
        memory.accessCount,
        memory.lastAccessedAt,
        memory.createdAt,
        memory.updatedAt,
        memory.deletedAt,
      ],
    });
  }

  /**
   * Create a memory. Tags are written to memory_tags (004 schema) in
   * the same transaction; tags hydrate on every read.
   */
  async createMemory(input: CreateMemoryInput): Promise<Memory> {
    const payload = createMemoryInputSchema.parse(input);
    const now = Date.now();
    const memory: Memory = {
      id: payload.id,
      title: payload.title,
      content: payload.content,
      summary: payload.summary ?? deriveSummary(payload.content),
      type: payload.type ?? MEMORY_DEFAULTS.type,
      retention: payload.retention ?? MEMORY_DEFAULTS.retention,
      source: payload.source ?? MEMORY_DEFAULTS.source,
      tags: sortTags(payload.tags),
      importance: payload.importance ?? MEMORY_DEFAULTS.importance,
      confidence: payload.confidence ?? MEMORY_DEFAULTS.confidence,
      stability: payload.stability ?? MEMORY_DEFAULTS.stability,
      pinned: payload.pinned ?? false,
      accessCount: 0,
      lastAccessedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    return this.client.withTransaction(['memories', 'memory_tags'], () => {
      // this.create executes its SQL synchronously inside the nested
      // savepoint and resolves to the same validated entity; the tag
      // rows join the same transaction (007 section 29), exactly like
      // createNote appends its version snapshot.
      const created = this.create(memory);
      this.writeTags(memory.id, memory.tags);
      return created;
    });
  }

  /** Update a memory; tags are replaced when the patch carries them. */
  async updateMemory(id: string, patch: UpdateMemoryInput): Promise<Memory | null> {
    const payload = updateMemoryInputSchema.parse(patch);
    const current = await this.getMemory(id);
    if (!current) return null;
    const next: Memory = {
      ...current,
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.content !== undefined ? { content: payload.content } : {}),
      ...(payload.summary !== undefined ? { summary: payload.summary } : {}),
      ...(payload.type !== undefined ? { type: payload.type } : {}),
      ...(payload.retention !== undefined ? { retention: payload.retention } : {}),
      ...(payload.importance !== undefined ? { importance: payload.importance } : {}),
      ...(payload.confidence !== undefined ? { confidence: payload.confidence } : {}),
      ...(payload.stability !== undefined ? { stability: payload.stability } : {}),
      ...(payload.pinned !== undefined ? { pinned: payload.pinned } : {}),
      ...(payload.deletedAt !== undefined ? { deletedAt: payload.deletedAt } : {}),
      // A content edit refreshes the summary when the caller did not
      // provide one (010 section 22: generate summaries).
      ...(payload.content !== undefined && payload.summary === undefined
        ? { summary: deriveSummary(payload.content) }
        : {}),
      tags: payload.tags !== undefined ? sortTags(payload.tags) : current.tags,
      updatedAt: Date.now(),
    };
    const updated = await this.update(id, next);
    if (!updated) return null;
    if (payload.tags !== undefined) {
      this.client.withTransaction(['memory_tags'], () => {
        this.writeTags(id, next.tags);
      });
    }
    return { ...next, tags: [...next.tags] };
  }

  /** Archive a memory (soft delete, 004 section 9 / 010 section 35). */
  async archiveMemory(id: string): Promise<void> {
    await this.delete(id);
  }

  /** Restore an archived memory. */
  async restoreMemory(id: string): Promise<Memory | null> {
    return this.restore(id);
  }

  /** One memory with hydrated tags (any state; check deletedAt). */
  async getMemory(id: string): Promise<Memory | null> {
    const row = this.client.get(
      `SELECT ${MEMORY_COLUMNS} FROM memories WHERE id = ?`,
      [id],
    );
    if (!row) return null;
    return this.hydrateTags([mapMemoryRow(row)])[0] ?? null;
  }

  /** List memories, pinned first then most recently updated (010 section 37 surfaces). */
  async listMemories(filter: ListMemoriesFilter = {}): Promise<readonly Memory[]> {
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (!filter.includeArchived) conditions.push('deleted_at IS NULL');
    if (filter.type) {
      conditions.push('memory_type = ?');
      params.push(filter.type);
    }
    if (filter.source) {
      conditions.push('source = ?');
      params.push(filter.source);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(filter.limit ?? 500, 2000));
    const rows = this.client.all(
      `SELECT ${MEMORY_COLUMNS} FROM memories ${where}
       ORDER BY pinned DESC, updated_at DESC, id ASC LIMIT ?`,
      [...params, limit],
    );
    return this.hydrateTags(rows.map((row) => mapMemoryRow(row)));
  }

  /** Memories captured from one source, live only (capture dedupe, 010 section 9). */
  async findBySource(source: string): Promise<readonly Memory[]> {
    return this.listMemories({ source, includeArchived: false });
  }

  /**
   * Keyword search over the FTS5 index (010 section 26). The query is
   * quoted so user input cannot break MATCH syntax.
   */
  async searchKeyword(query: string, limit: number): Promise<readonly Memory[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) return [];
    const match = `"${trimmed.replace(/"/g, '""')}"`;
    const rows = this.client.all(
      `SELECT ${MEMORY_COLUMNS_QUALIFIED}
       FROM memories_fts f JOIN memories m ON m.rowid = f.rowid
       WHERE memories_fts MATCH ? AND m.deleted_at IS NULL
       ORDER BY rank LIMIT ?`,
      [match, Math.max(1, Math.min(limit, 200))],
    );
    return this.hydrateTags(rows.map((row) => mapMemoryRow(row)));
  }

  /** Bump access frequency + recency without touching updated_at (010 section 17). */
  async recordAccess(id: string): Promise<void> {
    this.client.withTransaction(['memories'], () => {
      this.client.run(
        'UPDATE memories SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?',
        [Date.now(), id],
      );
    });
    this.audit.record({
      entity: 'memory',
      entityId: id,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
  }

  // ------------------------------------------------------------------
  // Knowledge graph (010 sections 14-15)
  // ------------------------------------------------------------------

  /** Every link, oldest first (graph snapshots + analysis). */
  async listLinks(): Promise<readonly MemoryLink[]> {
    const rows = this.client.all(
      `SELECT id, source_memory_id, target_memory_id, relationship_type, strength, created_at
       FROM memory_links ORDER BY created_at ASC`,
    );
    return rows.map((row) => ({
      id: text(row, 'id'),
      sourceId: text(row, 'source_memory_id'),
      targetId: text(row, 'target_memory_id'),
      type: text(row, 'relationship_type') as MemoryLink['type'],
      strength: integer(row, 'strength'),
      createdAt: integer(row, 'created_at'),
    }));
  }

  /** Add a graph edge (validated; duplicate edges throw). */
  async addLink(link: MemoryLink): Promise<MemoryLink> {
    const validated = memoryLinkSchema.parse(link);
    this.client.withTransaction(['memory_links'], () => {
      this.client.run(
        `INSERT INTO memory_links (id, source_memory_id, target_memory_id, relationship_type, strength, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          validated.id,
          validated.sourceId,
          validated.targetId,
          validated.type,
          validated.strength,
          validated.createdAt,
        ],
      );
    });
    this.audit.record({
      entity: 'memory_link',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  /** Remove a graph edge. */
  async removeLink(id: string): Promise<void> {
    this.client.withTransaction(['memory_links'], () => {
      this.client.run('DELETE FROM memory_links WHERE id = ?', [id]);
    });
    this.audit.record({
      entity: 'memory_link',
      entityId: id,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  // ------------------------------------------------------------------
  // Vector persistence (010 section 16 - the SQLite vector store path)
  // ------------------------------------------------------------------

  /** Live memories with a stored embedding, for brute-force cosine search. */
  async listVectorRows(): Promise<readonly { id: string; vector: readonly number[] }[]> {
    const rows = this.client.all(
      'SELECT id, embedding FROM memories WHERE deleted_at IS NULL AND embedding IS NOT NULL',
    );
    const result: { id: string; vector: readonly number[] }[] = [];
    for (const row of rows) {
      try {
        const parsed: unknown = JSON.parse(text(row, 'embedding'));
        if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'number')) {
          result.push({ id: text(row, 'id'), vector: parsed as readonly number[] });
        }
      } catch {
        // Corrupt embedding rows are skipped; saveEmbedding rewrites them.
      }
    }
    return result;
  }

  /** Persist the embedding + model label for a memory (never touches updated_at). */
  async saveEmbedding(id: string, vector: readonly number[], model: string): Promise<void> {
    this.client.withTransaction(['memories'], () => {
      this.client.run(
        'UPDATE memories SET embedding = ?, embedding_model = ? WHERE id = ?',
        [JSON.stringify([...vector]), model, id],
      );
    });
  }

  /** Drop the stored embedding (archive path; restore re-embeds through the vector store). */
  async clearEmbedding(id: string): Promise<void> {
    this.client.withTransaction(['memories'], () => {
      this.client.run(
        'UPDATE memories SET embedding = NULL, embedding_model = NULL WHERE id = ?',
        [id],
      );
    });
  }

  // ------------------------------------------------------------------
  // Tags (004 memory_tags schema)
  // ------------------------------------------------------------------

  /** Replace the tag set of a memory inside the caller's transaction. */
  private writeTags(memoryId: string, tags: readonly string[]): void {
    this.client.run('DELETE FROM memory_tags WHERE memory_id = ?', [memoryId]);
    const now = Date.now();
    for (const tag of tags) {
      this.client.run(
        'INSERT INTO memory_tags (id, memory_id, tag) VALUES (?, ?, ?)',
        [`${memoryId}:tag:${tag}`, memoryId, tag],
      );
      this.audit.record({
        entity: 'memory_tag',
        entityId: `${memoryId}:tag:${tag}`,
        action: 'CREATE',
        timestamp: now,
      });
    }
  }

  /** Hydrate tags for a batch of memories (one query). */
  private hydrateTags(memories: readonly Memory[]): Memory[] {
    if (memories.length === 0) return [...memories];
    const ids = memories.map((memory) => memory.id);
    const placeholders = ids.map(() => '?').join(', ');
    const tagRows = this.client.all(
      `SELECT memory_id, tag FROM memory_tags WHERE memory_id IN (${placeholders})`,
      ids,
    );
    const tags = new Map<string, string[]>();
    for (const row of tagRows) {
      const memoryId = text(row, 'memory_id');
      const tag = text(row, 'tag');
      const list = tags.get(memoryId) ?? [];
      list.push(tag);
      tags.set(memoryId, list);
    }
    return memories.map((memory) => ({ ...memory, tags: tags.get(memory.id) ?? [] }));
  }
}

function mapMemoryRow(row: SqlRow): Memory {
  return {
    id: text(row, 'id'),
    title: text(row, 'title'),
    content: text(row, 'content'),
    summary: text(row, 'summary'),
    type: text(row, 'memory_type') as MemoryType,
    retention: text(row, 'retention') as MemoryRetention,
    source: text(row, 'source'),
    tags: [],
    importance: integer(row, 'importance'),
    confidence: integer(row, 'confidence'),
    stability: integer(row, 'stability'),
    pinned: flag(row, 'pinned'),
    accessCount: integer(row, 'access_count'),
    lastAccessedAt: integerOrNull(row, 'last_accessed_at'),
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
    deletedAt: integerOrNull(row, 'deleted_at'),
  };
}

/** First-sentence summary heuristic (010 section 22: generate summaries). */
export function deriveSummary(content: string): string {
  const condensed = content.replace(/\s+/g, ' ').trim();
  if (condensed.length === 0) return '';
  const firstSentence = condensed.split(/(?<=[.!?])\s/)[0] ?? condensed;
  return firstSentence.length <= 200 ? firstSentence : `${firstSentence.slice(0, 197)}...`;
}

/** Tags persist and hydrate in canonical (sorted) order. */
function sortTags(tags: readonly string[] | undefined): string[] {
  return [...(tags ?? [])].sort();
}
