import { z } from 'zod';
import { KNOWN_EVENT_TYPES } from '@titan/types';

/** TitanEvent envelope validation (005 section 5). */
export const titanEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  source: z.string().min(1),
  timestamp: z.number().int().positive(),
  version: z.number().int().positive(),
  priority: z.enum(['low', 'normal', 'high', 'critical']),
  payload: z.unknown(),
});

/** Publish options accepted at the API boundary. */
export const publishOptionsSchema = z
  .object({
    source: z.string().min(1).max(100).optional(),
    priority: z.enum(['low', 'normal', 'high', 'critical']).optional(),
    version: z.number().int().positive().optional(),
  })
  .strict();

export const knownEventTypeSchema = z.enum(KNOWN_EVENT_TYPES);
