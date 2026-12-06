import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from '@titan/types';
import { FeatureHashEmbedder, FEATURE_HASH_DIMENSIONS, tokenize } from './embedding';

describe('FeatureHashEmbedder', () => {
  const embedder = new FeatureHashEmbedder();

  it('embeds deterministically with the fixed dimensionality', async () => {
    const a = await embedder.embed('Aurora project launch timeline');
    const b = await embedder.embed('Aurora project launch timeline');
    expect(a).toHaveLength(FEATURE_HASH_DIMENSIONS);
    expect(b).toEqual(a);
    expect(embedder.model).toBe('feature-hash-256:v1');
  });

  it('produces unit vectors so cosine matches the dot product', async () => {
    const vector = await embedder.embed('knowledge graph search engine');
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it('scores related text above unrelated text', async () => {
    const query = await embedder.embed('aurora project launch timeline');
    const related = await embedder.embed('The Aurora project: launch timeline and milestones');
    const unrelated = await embedder.embed('cooking pasta with tomato sauce tonight');
    const relatedScore = cosineSimilarity(query, related);
    const unrelatedScore = cosineSimilarity(query, unrelated);
    expect(relatedScore).toBeGreaterThan(0.2);
    expect(relatedScore).toBeGreaterThan(unrelatedScore + 0.1);
  });

  it('returns a zero vector for empty input (cosine 0, never NaN)', async () => {
    const empty = await embedder.embed('   ');
    expect(empty.every((value) => value === 0)).toBe(true);
    expect(cosineSimilarity(empty, await embedder.embed('text'))).toBe(0);
  });

  it('tokenizes unicode words and numbers', () => {
    expect(tokenize('Qdrant 2.0 — vector search!')).toEqual(['qdrant', '2', '0', 'vector', 'search']);
  });

  it('truncates oversized inputs instead of embedding megabytes', async () => {
    const huge = 'alpha '.repeat(10_000);
    const truncated = await embedder.embed(huge.slice(0, 20_000));
    const full = await embedder.embed(huge);
    expect(truncated).toEqual(full);
  });
});
