import { z } from 'zod';
import { LAYOUT_COLUMNS } from '@titan/types';

/**
 * Dashboard & Widget Engine validation (011-Dashboard-and-Widget-Engine-Spec).
 * Layout documents arrive from persistence (untrusted JSON columns) and
 * widget descriptors from registration - every boundary parses through
 * these schemas before reaching the runtime (006 section 24 spirit).
 */

/** Dotted widget type id, e.g. "metrics.cpu" (011 section 8). */
export const widgetTypeSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/, 'widget type must be dotted, e.g. "metrics.cpu"');

/** Refresh policies (011 section 27). */
export const refreshPolicySchema = z.enum(['realtime', '1s', '5s', '30s', 'manual']);

/** Grid position inside the 12-column grid (011 section 20). */
export const widgetPositionSchema = z
  .object({ x: z.number().int().min(0), y: z.number().int().min(0) })
  .strict();

/** Grid span; width capped by the 12-column grid (011 section 20). */
export const widgetSizeSchema = z
  .object({
    w: z.number().int().min(1).max(LAYOUT_COLUMNS),
    h: z.number().int().min(1).max(6),
  })
  .strict();

/** Widget configuration: a small JSON object (title overrides, limits). */
export const widgetConfigSchema = z.record(z.string(), z.unknown());

/** One placed widget inside a layout document. */
export const layoutWidgetSchema = z
  .object({
    id: z.string().min(1).max(128),
    widgetType: widgetTypeSchema,
    config: z.unknown().optional(),
    position: widgetPositionSchema,
    size: widgetSizeSchema,
    refreshPolicy: refreshPolicySchema,
  })
  .strict();

/** The persisted dashboard layout document (011 section 22). */
export const layoutDocumentSchema = z
  .object({
    version: z.literal(1),
    columns: z.literal(LAYOUT_COLUMNS),
    widgets: z.array(layoutWidgetSchema),
  })
  .strict();

/** Registry entry describing an installable widget type (011 section 8). */
export const widgetDescriptorSchema = z
  .object({
    type: widgetTypeSchema,
    title: z.string().min(1).max(100),
    description: z.string().max(500),
    category: z.enum([
      'metrics',
      'charts',
      'tables',
      'logs',
      'alerts',
      'memory',
      'projects',
      'tasks',
      'agents',
      'benchmarks',
      'ai',
      'custom',
    ]),
    icon: z.string().min(1).max(60),
    dataSources: z.array(z.string().min(1).max(60)).max(10),
    defaultSize: widgetSizeSchema,
    defaultRefresh: refreshPolicySchema,
  })
  .strict();

/** One widget a template places (011 section 23). */
export const dashboardTemplateWidgetSchema = z
  .object({
    widgetType: widgetTypeSchema,
    size: widgetSizeSchema,
    refreshPolicy: refreshPolicySchema,
  })
  .strict();

/** A built-in dashboard template (011 section 23). */
export const dashboardTemplateSchema = z
  .object({
    id: z.string().min(1).max(60),
    name: z.string().min(1).max(100),
    description: z.string().max(500),
    category: z.string().min(1).max(60),
    widgets: z.array(dashboardTemplateWidgetSchema).min(1).max(24),
  })
  .strict();
