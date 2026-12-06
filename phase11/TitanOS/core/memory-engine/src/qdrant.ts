import type { EmbeddingVector, MemoryVectorStore, TitanId, VectorHit } from '@titan/types';

/**
 * QdrantVectorStore - the embedding store of record (010 section 16 /
 * 017 required stack: Memory = Qdrant). Speaks the Qdrant REST API
 * directly over fetch: collections are created on demand with a Cosine
 * distance metric, points carry the TitanId as payload (Qdrant point
 * ids must be UUIDs or unsigned integers, so each TitanId maps to a
 * deterministic UUID derived from four seeded FNV-1a hashes).
 *
 * Activate by pointing QDRANT_URL at a Qdrant server (sidecar in the
 * desktop host, container for server deployments). Without it the
 * engine runs on the SQLite vector store - the port is the swap point.
 */

export interface QdrantVectorStoreOptions {
  /** Base URL, e.g. http://localhost:6333. */
  readonly url: string;
  /** Optional API key, sent as Bearer. */
  readonly apiKey?: string;
  /** Collection name (default: titanos-memories). */
  readonly collection?: string;
  /** Request timeout in milliseconds (default: 10_000). */
  readonly timeoutMs?: number;
  /** fetch injection point for tests. */
  readonly fetchImpl?: typeof fetch;
}

export class VectorStoreError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(`qdrant: ${message} (HTTP ${status}) - ${body.slice(0, 300)}`);
    this.name = 'VectorStoreError';
  }
}

/** Default collection for TitanOS memory vectors. */
export const QDRANT_COLLECTION = 'titanos-memories';

export class QdrantVectorStore implements MemoryVectorStore {
  readonly backend = 'qdrant' as const;

  private readonly baseUrl: string;
  private readonly collection: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly headers: Readonly<Record<string, string>>;

  constructor(options: QdrantVectorStoreOptions) {
    this.baseUrl = options.url.replace(/\/+$/, '');
    this.collection = options.collection ?? QDRANT_COLLECTION;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.headers = {
      'content-type': 'application/json',
      ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
    };
  }

  /**
   * Create the collection on first use with the engine's vector
   * dimensionality and cosine distance; verify it when it exists.
   */
  async ensureReady(dimensions: number): Promise<void> {
    const existing = await this.request('GET', `/collections/${this.collection}`);
    if (existing === null) {
      await this.request('PUT', `/collections/${this.collection}`, {
        vectors: { size: dimensions, distance: 'Cosine' },
      });
      return;
    }
    const size = readVectorSize(existing);
    if (size !== null && size !== dimensions) {
      throw new Error(
        `qdrant: collection "${this.collection}" holds ${size}-dimensional vectors, ` +
          `engine embeds ${dimensions}; archive the collection or switch QDRANT_URL`,
      );
    }
  }

  async upsertMemory(id: TitanId, vector: EmbeddingVector, _model: string): Promise<void> {
    void _model;
    await this.request('PUT', `/collections/${this.collection}/points?wait=true`, {
      points: [
        {
          id: qdrantPointId(id),
          vector: [...vector],
          payload: { titanId: id },
        },
      ],
    });
  }

  async removeMemory(id: TitanId): Promise<void> {
    await this.request('POST', `/collections/${this.collection}/points/delete?wait=true`, {
      points: [qdrantPointId(id)],
    });
  }

  async search(vector: EmbeddingVector, limit: number): Promise<readonly VectorHit[]> {
    const response = await this.request(
      'POST',
      `/collections/${this.collection}/points/search`,
      { vector: [...vector], limit: Math.max(1, limit), with_payload: true },
    );
    const results = readArrayField(response, 'result');
    const hits: VectorHit[] = [];
    for (const entry of results) {
      const record = asRecord(entry);
      const score = record ? Number(record.score) : Number.NaN;
      const payload = asRecord(record?.payload);
      const titanId = payload ? String(payload.titanId ?? '') : '';
      if (Number.isFinite(score) && titanId.length > 0) {
        hits.push({ titanId, score: Math.max(0, Math.min(1, score)) });
      }
    }
    return hits;
  }

  /** One JSON request; null response means a handled 404. */
  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: this.headers,
        signal: controller.signal,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (response.status === 404 && method === 'GET' && !body) {
        return null;
      }
      const text = await response.text();
      if (!response.ok) {
        throw new VectorStoreError(`${method} ${path} failed`, response.status, text);
      }
      return text.length === 0 ? {} : (JSON.parse(text) as unknown);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Deterministic RFC-4122-shaped UUID for a TitanId: four seeded FNV-1a
 * runs give 128 bits; version and variant nibbles are forced to look
 * like a v4 UUID without randomness. Qdrant accepts any such UUID.
 */
export function qdrantPointId(titanId: TitanId): string {
  const a = fnv1aSeed(titanId, 0x0100_0193);
  const b = fnv1aSeed(titanId, 0x811c_9dc5);
  const c = fnv1aSeed(titanId, 0x9e37_79b9);
  const d = fnv1aSeed(titanId, 0x85eb_ca6b);
  const hex = (value: number): string => (value >>> 0).toString(16).padStart(8, '0');
  const raw = `${hex(a)}${hex(b)}${hex(c)}${hex(d)}`;
  const timeHi = `4${raw.slice(13, 16)}`;
  const variant = `${((parseInt(raw.slice(16, 17), 16) & 0x3) | 0x8).toString(16)}${raw.slice(17, 20)}`;
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${timeHi}-${variant}-${raw.slice(20, 32)}`;
}

/** FNV-1a with an alternative offset basis (seed). */
function fnv1aSeed(value: string, seed: number): number {
  let hash = seed >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x0100_0193);
  }
  return hash >>> 0;
}

function readVectorSize(collectionResponse: unknown): number | null {
  const root = asRecord(collectionResponse);
  const result = asRecord(root?.result);
  const config = asRecord(result?.config);
  const params = asRecord(config?.params);
  const vectors = asRecord(params?.vectors);
  const size = vectors ? Number(vectors.size) : Number.NaN;
  return Number.isFinite(size) ? size : null;
}

function readArrayField(value: unknown, key: string): unknown[] {
  const record = asRecord(value);
  const field = record?.[key];
  return Array.isArray(field) ? field : [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}
