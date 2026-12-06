import { z } from 'zod';

/** Bounds validation for floating windows. */
export const boundsSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().int().min(240).max(7680),
    height: z.number().int().min(160).max(4320),
  })
  .strict();

export const titanWindowSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(200),
  icon: z.string().min(1),
  appId: z.string().min(1),
  state: z.enum(['normal', 'minimized', 'maximized']),
  bounds: boundsSchema,
  isPinned: z.boolean(),
  isFloating: z.boolean(),
  isMaximized: z.boolean(),
  workspaceId: z.string().min(1),
  createdAt: z.number().int().positive(),
});

export const openTabSchema = z.object({
  id: z.string().min(1),
  windowId: z.string().min(1),
  appId: z.string().min(1),
  title: z.string().min(1).max(200),
  openedAt: z.number().int().positive(),
});
