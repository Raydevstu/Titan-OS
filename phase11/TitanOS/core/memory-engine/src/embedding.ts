import type { EmbeddingProvider, EmbeddingVector } from '@titan/types';

/**
 * FeatureHashEmbedder - the deterministic local embedding engine
 * (010 section 16 / 017 required stack: embeddings). Texts are
 * tokenized into unicode words plus adjacent bigrams, each feature is
 * hashed into a fixed-width vector with the hashing trick (signed
 * FNV-1a buckets, sublinear tf weighting) and the result is
 * L2-normalized, so cosine similarity over two embeddings behaves like
 * an overlap measure of the two texts' word and bigram distributions.
 *
 * Deterministic and dependency-free: identical input always produces
 * the identical vector, in the browser, Node and the desktop host -
 * which is what the persisted vectors and the tests rely on. The
 * EmbeddingProvider port stays the swap point for a hosted model
 * embedding engine.
 */
export const FEATURE_HASH_MODEL = 'feature-hash-256:v1';
export const FEATURE_HASH_DIMENSIONS = 256;

/** Embedding input is truncated beyond this many characters (large documents). */
export const EMBED_INPUT_LIMIT = 20_000;

export class FeatureHashEmbedder implements EmbeddingProvider {
  readonly model = FEATURE_HASH_MODEL;
  readonly dimensions = FEATURE_HASH_DIMENSIONS;

  async embed(text: string): Promise<EmbeddingVector> {
    const input = text.length > EMBED_INPUT_LIMIT ? text.slice(0, EMBED_INPUT_LIMIT) : text;
    const tokens = tokenize(input);
    const counts = new Map<string, number>();
    const bump = (feature: string): void => {
      counts.set(feature, (counts.get(feature) ?? 0) + 1);
    };
    for (let index = 0; index < tokens.length; index += 1) {
      bump(tokens[index] ?? '');
      if (index > 0) bump(`${tokens[index - 1] ?? ''}|${tokens[index] ?? ''}`);
    }

    const vector = new Array<number>(this.dimensions).fill(0);
    for (const [feature, count] of counts) {
      const hash = fnv1a32(feature);
      const bucket = hash % this.dimensions;
      const sign = (hash & 0x8000_0000) === 0 ? 1 : -1;
      vector[bucket] = (vector[bucket] ?? 0) + sign * (1 + Math.log(count));
    }

    let norm = 0;
    for (const value of vector) norm += value * value;
    if (norm === 0) return vector;
    const scale = Math.sqrt(norm);
    return vector.map((value) => value / scale);
  }
}

/** Unicode word tokenizer: letter and number runs, lowercased. */
export function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  return matches ?? [];
}

/** 32-bit FNV-1a (same family as the migration checksums, string domain here). */
export function fnv1a32(value: string): number {
  let hash = 0x811c_9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x0100_0193);
  }
  // Force the result into unsigned 32-bit range.
  return hash >>> 0;
}
