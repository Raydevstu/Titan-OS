import { z } from 'zod';
import { openTabSchema, titanWindowSchema } from './window';

/** Workspace definition validation (002 section 7). */
export const workspaceSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(100),
    description: z.string().max(500),
    theme: z.string().min(1).max(60),
    createdAt: z.number().int().positive(),
    updatedAt: z.number().int().positive(),
  })
  .strict();

/** Recursive workspace panel tree (008 section 14). */
export type PanelLayoutInput = z.infer<typeof paneNodeSchema> | z.infer<typeof splitNodeSchema>;

const paneNodeSchema: z.ZodTypeAny = z.lazy(() =>
  z
    .object({
      id: z.string().min(1),
      type: z.literal('pane'),
      tabs: z.array(openTabSchema).max(64),
      activeTabId: z.string().min(1).nullable(),
    })
    .strict(),
);

const splitNodeSchema: z.ZodTypeAny = z.lazy(() =>
  z
    .object({
      id: z.string().min(1),
      type: z.literal('split'),
      direction: z.enum(['row', 'column']),
      children: z.array(z.union([paneNodeSchema, splitNodeSchema])).min(2).max(10),
      sizes: z.array(z.number().min(1).max(100)).max(10),
    })
    .strict(),
);

export const panelNodeSchema = z.union([paneNodeSchema, splitNodeSchema]);

/** Persisted workspace session validation (crash recovery, 008 section 26). */
export const workspaceSessionSchema = z
  .object({
    workspaceId: z.string().min(1),
    root: panelNodeSchema.nullable(),
    floatingWindows: z.array(titanWindowSchema).max(32),
    focusedPaneId: z.string().min(1).nullable(),
    savedAt: z.number().int().positive(),
  })
  .strict();
