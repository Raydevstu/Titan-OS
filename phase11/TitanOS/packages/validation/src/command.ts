import { z } from 'zod';

/** Command registration validation (002 section 13). */
export const commandRegistrationSchema = z
  .object({
    id: z
      .string()
      .min(3)
      .max(120)
      .regex(/^[a-z0-9][a-z0-9.-]*:[a-z0-9][a-z0-9.-]*$/, 'id must be namespaced, e.g. shell:toggle-sidebar'),
    title: z.string().min(1).max(200),
    category: z.enum(['app', 'workspace', 'shell', 'layout', 'view', 'plugin', 'system']),
    icon: z.string().min(1).max(100),
    keywords: z.array(z.string().min(1).max(60)).max(16),
  })
  .strict();
