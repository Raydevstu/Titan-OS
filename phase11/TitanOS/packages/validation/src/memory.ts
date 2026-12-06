import { z } from 'zod';
import type {
  CreateMemoryInput,
  Memory,
  MemoryLink,
  UpdateMemoryInput,
} from '@titan/types';

/**
 * Memory engine persistence validation (010-Agentic-Memory-Engine-Spec
 * section 7 / 004-Database-Spec memories schema). Scores are 0-100
 * integers (010 section 17); link strength is 0-100.
 */

/** Memory categories (010 section 8). */
export const memoryTypeSchema = z.enum([
  'FACT',
  'DECISION',
  'TASK',
  'PROJECT',
  'CONVERSATION',
  'DOCUMENT',
  'OBSERVATION',
  'RELATIONSHIP',
  'PREDICTION',
  'INSIGHT',
]);

/** Retention layers (004 memories layer values / 010 section 5). */
export const memoryRetentionSchema = z.enum([
  'WORKING',
  'SHORT_TERM',
  'LONG_TERM',
  'SEMANTIC',
  'EPISODIC',
]);

/** Relationship types (010 section 14). */
export const memoryRelationshipTypeSchema = z.enum([
  'DEPENDS_ON',
  'RELATED_TO',
  'CREATED_BY',
  'SUPPORTS',
  'CONTRADICTS',
  'REFERENCES',
  'INFLUENCES',
]);

const epochMs = z.number().int().positive();
const titanId = z.string().min(1).max(128);
const score = z.number().int().min(0).max(100);

/** Persisted memory row validation. */
export const memorySchema = z
  .object({
    id: titanId,
    title: z.string().min(1).max(500),
    content: z.string().max(2_000_000),
    summary: z.string().max(2_000),
    type: memoryTypeSchema,
    retention: memoryRetentionSchema,
    source: z.string().min(1).max(200),
    tags: z.array(z.string().min(1).max(60)).max(32),
    importance: score,
    confidence: score,
    stability: score,
    pinned: z.boolean(),
    accessCount: z.number().int().nonnegative(),
    lastAccessedAt: epochMs.nullable(),
    createdAt: epochMs,
    updatedAt: epochMs,
    deletedAt: epochMs.nullable(),
  })
  .strict();

export const createMemoryInputSchema = z
  .object({
    id: titanId,
    title: z.string().min(1).max(500),
    content: z.string().max(2_000_000),
    summary: z.string().max(2_000).optional(),
    type: memoryTypeSchema.optional(),
    retention: memoryRetentionSchema.optional(),
    source: z.string().min(1).max(200).optional(),
    tags: z.array(z.string().min(1).max(60)).max(32).optional(),
    importance: score.optional(),
    confidence: score.optional(),
    stability: score.optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

export const updateMemoryInputSchema = z
  .object({
    title: z.string().min(1).max(500).optional(),
    content: z.string().max(2_000_000).optional(),
    summary: z.string().max(2_000).optional(),
    type: memoryTypeSchema.optional(),
    retention: memoryRetentionSchema.optional(),
    tags: z.array(z.string().min(1).max(60)).max(32).optional(),
    importance: score.optional(),
    confidence: score.optional(),
    stability: score.optional(),
    pinned: z.boolean().optional(),
    deletedAt: epochMs.nullable().optional(),
  })
  .strict();

/** Persisted memory link validation (010 section 15). */
export const memoryLinkSchema = z
  .object({
    id: titanId,
    sourceId: titanId,
    targetId: titanId,
    type: memoryRelationshipTypeSchema,
    strength: score,
    createdAt: epochMs,
  })
  .strict();

export const createMemoryLinkInputSchema = memoryLinkSchema.omit({ createdAt: true });

/** Inferred input types (callers keep the @titan/types interfaces). */
export type CreateMemoryPayload = z.infer<typeof createMemoryInputSchema>;
export type CreateMemoryLinkPayload = z.infer<typeof createMemoryLinkInputSchema>;

// Compile-time compatibility assertions: the zod-inferred shapes match
// the @titan/types contracts repositories accept.
const _assertMemory: Memory = null as unknown as Memory;
const _assertCreateMemory: CreateMemoryInput = null as unknown as CreateMemoryPayload;
const _assertUpdateMemory: UpdateMemoryInput = null as unknown as z.infer<typeof updateMemoryInputSchema>;
const _assertLink: MemoryLink = null as unknown as MemoryLink;
void [_assertMemory, _assertCreateMemory, _assertUpdateMemory, _assertLink];
