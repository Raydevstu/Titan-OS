import { z } from 'zod';

/** Notification input validation (002 section 15). */
export const notificationInputSchema = z
  .object({
    title: z.string().min(1).max(200),
    description: z.string().min(1).max(1000),
    type: z.enum(['info', 'warning', 'error', 'success', 'system']),
    source: z.string().min(1).max(100),
  })
  .strict();

export const titanNotificationSchema = notificationInputSchema.extend({
  id: z.string().min(1),
  timestamp: z.number().int().positive(),
  read: z.boolean(),
});
