import { describe, expect, it, vi } from 'vitest';
import { QdrantVectorStore, qdrantPointId } from './qdrant';

/** Minimal fake fetch: canned status/body pairs, request recorder. */
function fakeFetch(
  responses: { status: number; body: unknown }[],
): { fetchImpl: typeof fetch; calls: { method: string; path: string; body?: unknown }[] } {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  let index = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body !== undefined ? (JSON.parse(String(init.body)) as unknown) : undefined;
    calls.push({ method: init?.method ?? 'GET', path: url.replace('http://qdrant.test', ''), body });
    const response = responses[Math.min(index, responses.length - 1)];
    if (!response) throw new Error('fake fetch exhausted its canned responses');
    index += 1;
    return new Response(JSON.stringify(response.body), {
      status: response.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe('qdrantPointId', () => {
  it('derives a stable RFC-4122-shaped UUID from a TitanId', () => {
    const first = qdrantPointId('mem_aurora-1');
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(qdrantPointId('mem_aurora-1')).toBe(first);
    expect(qdrantPointId('mem_other')).not.toBe(first);
  });
});

describe('QdrantVectorStore', () => {
  it('creates the collection on first use and accepts it after', async () => {
    const { fetchImpl, calls } = fakeFetch([
      { status: 404, body: { result: null } },
      { status: 200, body: { result: true } },
      {
        status: 200,
        body: { result: { config: { params: { vectors: { size: 256, distance: 'Cosine' } } } } },
      },
    ]);
    const store = new QdrantVectorStore({ url: 'http://qdrant.test', fetchImpl });
    await store.ensureReady(256);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.path).toBe('/collections/titanos-memories');
    expect(calls[1]?.method).toBe('PUT');
    expect(calls[1]?.body).toEqual({ vectors: { size: 256, distance: 'Cosine' } });
    // Second call: the collection exists with matching dimensions.
    await store.ensureReady(256);
    expect(calls).toHaveLength(3);
  });

  it('rejects a collection with mismatched dimensions', async () => {
    const { fetchImpl } = fakeFetch([
      {
        status: 200,
        body: { result: { config: { params: { vectors: { size: 768, distance: 'Cosine' } } } } },
      },
    ]);
    const store = new QdrantVectorStore({ url: 'http://qdrant.test', fetchImpl });
    await expect(store.ensureReady(256)).rejects.toThrow(/dimension/);
  });

  it('upserts with the deterministic point id and titanId payload', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: { result: { operation_id: 1 } } }]);
    const store = new QdrantVectorStore({ url: 'http://qdrant.test', fetchImpl });
    await store.upsertMemory('mem_1', [0.1, 0.2], 'feature-hash-256:v1');
    const call = calls[0];
    expect(call?.method).toBe('PUT');
    expect(call?.path).toBe('/collections/titanos-memories/points?wait=true');
    const body = call?.body as { points: { id: string; vector: number[]; payload: { titanId: string }[] }[] } | undefined;
    expect(body?.points).toHaveLength(1);
    expect(body?.points[0]?.id).toBe(qdrantPointId('mem_1'));
    expect(body?.points[0]?.vector).toEqual([0.1, 0.2]);
    expect((body?.points[0] as unknown as { payload: { titanId: string } }).payload.titanId).toBe('mem_1');
  });

  it('maps search results back to TitanIds', async () => {
    const { fetchImpl, calls } = fakeFetch([
      {
        status: 200,
        body: {
          result: [
            { id: qdrantPointId('mem_a'), score: 0.94, payload: { titanId: 'mem_a' } },
            { id: qdrantPointId('mem_b'), score: 0.71, payload: { titanId: 'mem_b' } },
          ],
        },
      },
    ]);
    const store = new QdrantVectorStore({ url: 'http://qdrant.test', fetchImpl });
    const hits = await store.search([0.5, 0.5], 10);
    expect(hits.map((hit) => hit.titanId)).toEqual(['mem_a', 'mem_b']);
    expect(hits[0]?.score).toBeCloseTo(0.94, 5);
    expect(calls[0]?.path).toBe('/collections/titanos-memories/points/search');
  });

  it('deletes points by the derived id', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: { result: true } }]);
    const store = new QdrantVectorStore({ url: 'http://qdrant.test', fetchImpl });
    await store.removeMemory('mem_gone');
    const call = calls[0];
    expect(call?.method).toBe('POST');
    expect(call?.path).toBe('/collections/titanos-memories/points/delete?wait=true');
    expect(call?.body).toEqual({ points: [qdrantPointId('mem_gone')] });
  });

  it('surfaces HTTP failures as VectorStoreError', async () => {
    const { fetchImpl } = fakeFetch([{ status: 500, body: { detail: 'boom' } }]);
    const store = new QdrantVectorStore({ url: 'http://qdrant.test', fetchImpl });
    await expect(store.search([1], 5)).rejects.toThrow(/HTTP 500/);
  });

  it('sends the API key as a bearer token when configured', async () => {
    const spy = vi.fn(async () => new Response('{"result": true}', { status: 200 }));
    const store = new QdrantVectorStore({
      url: 'http://qdrant.test/',
      apiKey: 'secret',
      fetchImpl: spy as unknown as typeof fetch,
    });
    await store.removeMemory('mem_x');
    const init = (spy.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret');
  });
});
