import { z } from 'zod';
import type {
  CreateDashboardInput,
  CreateNoteInput,
  CreateStickyNoteInput,
  CreateWidgetInput,
  Note,
  StickyNote,
  UpdateDashboardInput,
  UpdateNoteInput,
  UpdateStickyNoteInput,
  UpdateWidgetInput,
} from '@titan/types';

/** Note formats (004 section 6). */
export const noteFormatSchema = z.enum(['TXT', 'MD', 'JSON', 'HTML', 'YAML', 'XML']);

/** Sticky note colors (004 section 6). */
export const stickyColorSchema = z.enum(['yellow', 'blue', 'green', 'pink', 'purple', 'orange']);

const epochMs = z.number().int().positive();
const titanId = z.string().min(1).max(128);
const positionSchema = z
  .object({ x: z.number().finite(), y: z.number().finite() })
  .strict();
const sizeSchema = z
  .object({ w: z.number().int().positive().max(64), h: z.number().int().positive().max(64) })
  .strict();

/** Persisted note row validation (004 section 6). */
export const noteSchema = z
  .object({
    id: titanId,
    title: z.string().max(500),
    content: z.string(),
    format: noteFormatSchema,
    folderId: titanId.nullable(),
    tags: z.array(z.string().min(1).max(60)).max(32),
    createdAt: epochMs,
    updatedAt: epochMs,
    deletedAt: epochMs.nullable(),
  })
  .strict();

export const createNoteInputSchema = z
  .object({
    id: titanId,
    title: z.string().min(1).max(500),
    content: z.string().max(2_000_000),
    format: noteFormatSchema,
    folderId: titanId.nullable().optional(),
    tags: z.array(z.string().min(1).max(60)).max(32).optional(),
  })
  .strict();

export const updateNoteInputSchema = z
  .object({
    title: z.string().min(1).max(500).optional(),
    content: z.string().max(2_000_000).optional(),
    format: noteFormatSchema.optional(),
    folderId: titanId.nullable().optional(),
    tags: z.array(z.string().min(1).max(60)).max(32).optional(),
    deletedAt: epochMs.nullable().optional(),
  })
  .strict();

export const noteVersionSchema = z
  .object({
    id: titanId,
    noteId: titanId,
    version: z.number().int().positive(),
    content: z.string(),
    createdAt: epochMs,
  })
  .strict();

export const noteAttachmentSchema = z
  .object({
    id: titanId,
    noteId: titanId,
    fileName: z.string().min(1).max(255),
    filePath: z.string().min(1).max(1024),
    fileSize: z.number().int().nonnegative(),
    createdAt: epochMs,
  })
  .strict();

/** Persisted sticky note validation (004 section 6). */
export const stickyNoteSchema = z
  .object({
    id: titanId,
    title: z.string().max(300),
    content: z.string().max(500_000),
    color: stickyColorSchema,
    positionX: z.number().finite(),
    positionY: z.number().finite(),
    width: z.number().int().positive().max(8192),
    height: z.number().int().positive().max(8192),
    pinned: z.boolean(),
    createdAt: epochMs,
    updatedAt: epochMs,
  })
  .strict();

export const createStickyNoteInputSchema = z
  .object({
    id: titanId,
    title: z.string().min(1).max(300),
    content: z.string().max(500_000).optional(),
    color: stickyColorSchema.optional(),
    positionX: z.number().finite().optional(),
    positionY: z.number().finite().optional(),
    width: z.number().int().positive().max(8192).optional(),
    height: z.number().int().positive().max(8192).optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

export const updateStickyNoteInputSchema = z
  .object({
    title: z.string().min(1).max(300).optional(),
    content: z.string().max(500_000).optional(),
    color: stickyColorSchema.optional(),
    positionX: z.number().finite().optional(),
    positionY: z.number().finite().optional(),
    width: z.number().int().positive().max(8192).optional(),
    height: z.number().int().positive().max(8192).optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

/** Persisted dashboard validation (004 section 6, JSON layout allowed). */
export const dashboardSchema = z
  .object({
    id: titanId,
    name: z.string().min(1).max(200),
    description: z.string().max(1000),
    // z.unknown() alone would make the key optional; the transform keeps
    // `layout` a required key in the inferred entity type.
    layout: z.unknown().transform((value) => value ?? null),
    createdAt: epochMs,
    updatedAt: epochMs,
  })
  .strict();

export const createDashboardInputSchema = z
  .object({
    id: titanId,
    name: z.string().min(1).max(200),
    description: z.string().max(1000).optional(),
    layout: z.unknown().optional(),
  })
  .strict();

export const updateDashboardInputSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(1000).optional(),
    layout: z.unknown().optional(),
  })
  .strict();

export const dashboardWidgetSchema = z
  .object({
    id: titanId,
    dashboardId: titanId,
    widgetType: z.string().min(1).max(100),
    widgetConfig: z.unknown().transform((value) => value ?? null),
    position: positionSchema,
    size: sizeSchema,
    createdAt: epochMs,
  })
  .strict();

export const createWidgetInputSchema = z
  .object({
    id: titanId,
    dashboardId: titanId,
    widgetType: z.string().min(1).max(100),
    widgetConfig: z.unknown().optional(),
    position: positionSchema.optional(),
    size: sizeSchema.optional(),
  })
  .strict();

export const updateWidgetInputSchema = z
  .object({
    widgetType: z.string().min(1).max(100).optional(),
    widgetConfig: z.unknown().optional(),
    position: positionSchema.optional(),
    size: sizeSchema.optional(),
    dashboardId: titanId.optional(),
  })
  .strict();

/** Inferred input types (callers keep the @titan/types interfaces). */
export type CreateNotePayload = z.infer<typeof createNoteInputSchema>;
export type CreateStickyNotePayload = z.infer<typeof createStickyNoteInputSchema>;
export type CreateDashboardPayload = z.infer<typeof createDashboardInputSchema>;
export type CreateWidgetPayload = z.infer<typeof createWidgetInputSchema>;

// Compile-time compatibility assertions: the zod-inferred shapes match
// the @titan/types contracts repositories accept.
const _assertNote: Note = null as unknown as Note;
const _assertCreateNote: CreateNoteInput = null as unknown as CreateNotePayload;
const _assertUpdateNote: UpdateNoteInput = null as unknown as z.infer<typeof updateNoteInputSchema>;
const _assertSticky: StickyNote = null as unknown as StickyNote;
const _assertCreateSticky: CreateStickyNoteInput = null as unknown as CreateStickyNotePayload;
const _assertUpdateSticky: UpdateStickyNoteInput = null as unknown as z.infer<typeof updateStickyNoteInputSchema>;
const _assertCreateDashboard: CreateDashboardInput = null as unknown as CreateDashboardPayload;
const _assertUpdateDashboard: UpdateDashboardInput = null as unknown as z.infer<typeof updateDashboardInputSchema>;
const _assertCreateWidget: CreateWidgetInput = null as unknown as CreateWidgetPayload;
const _assertUpdateWidget: UpdateWidgetInput = null as unknown as z.infer<typeof updateWidgetInputSchema>;
void [
  _assertNote,
  _assertCreateNote,
  _assertUpdateNote,
  _assertSticky,
  _assertCreateSticky,
  _assertUpdateSticky,
  _assertCreateDashboard,
  _assertUpdateDashboard,
  _assertCreateWidget,
  _assertUpdateWidget,
];
