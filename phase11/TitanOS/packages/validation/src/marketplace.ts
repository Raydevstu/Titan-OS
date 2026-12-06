import { z } from 'zod';

/**
 * Marketplace package validation (014-Plugin-Marketplace-and-Extension-
 * Ecosystem-Spec sections 7-16: package format, manifest, metadata,
 * compatibility window, dependency system; 016 Phase 11).
 *
 * Raw .titanpkg JSON is untrusted input: it goes through these strict
 * schemas before anything touches the install workflow, exactly like
 * plugin manifests (003 section 22).
 */

const PERMISSIONS = [
  'filesystem.read',
  'filesystem.write',
  'memory.read',
  'memory.write',
  'projects.read',
  'projects.write',
  'notes.read',
  'notes.write',
  'tasks.read',
  'tasks.write',
  'sprints.manage',
  'roadmaps.manage',
  'monitoring.read',
  'monitoring.write',
  'agents.read',
  'agents.delegate',
  'network.http',
  'network.websocket',
  'dashboard.create',
] as const;

const CATEGORIES = ['application', 'widget', 'agent', 'theme', 'connector', 'template'] as const;

const TRUSTS = ['official', 'verified', 'community', 'unverified'] as const;

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const STRICT_SEMVER = /^\d+\.\d+\.\d+$/;

/** Package manifest inside every .titanpkg (014 section 8 + 15 + 16). */
export const titanPackageManifestSchema = z
  .object({
    id: z
      .string()
      .min(3)
      .max(120)
      .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/, 'id must be lowercase dot/dash separated'),
    name: z.string().min(1).max(100),
    version: z.string().regex(SEMVER, 'version must be semver'),
    author: z.string().min(1).max(100),
    description: z.string().min(1).max(500),
    category: z.enum(CATEGORIES),
    entry: z.string().max(300),
    icon: z.string().min(1).max(300),
    permissions: z.array(z.enum(PERMISSIONS)).max(32),
    dependencies: z.array(z.string().min(3).max(120)).max(32),
    minTitanVersion: z.string().regex(STRICT_SEMVER, 'minTitanVersion must be strict semver'),
    maxTitanVersion: z.string().regex(STRICT_SEMVER, 'maxTitanVersion must be strict semver'),
    tags: z.array(z.string().min(1).max(40)).max(16),
    publisher: z.string().min(1).max(100),
  })
  .strict();

/** Theme asset payload (014 section 27). */
export const titanThemeAssetSchema = z
  .object({
    tokens: z.record(z.string().min(1).max(80), z.string().min(3).max(64)).refine(
      (tokens) => Object.keys(tokens).length > 0 && Object.keys(tokens).length <= 24,
      'a theme must override between 1 and 24 tokens',
    ),
  })
  .strict();

/** Agent asset payload (014 section 28). */
export const titanAgentAssetSchema = z
  .object({
    name: z.string().min(1).max(100),
    description: z.string().min(1).max(500),
    capabilities: z.array(z.enum(['RESEARCH', 'BUILD', 'MEMORY', 'MONITORING'])).min(1).max(4),
    model: z.string().min(1).max(120),
    systemPrompt: z.string().min(1).max(4000),
    maxConcurrentRuns: z.number().int().min(1).max(16),
    execution: z.enum(['research', 'builder', 'memory', 'monitoring']),
  })
  .strict();

/** Widget asset payload. */
export const titanWidgetAssetSchema = z
  .object({
    type: z
      .string()
      .min(3)
      .max(120)
      .regex(/^[a-z0-9][a-z0-9.-]*$/, 'widget type must be lowercase dot/dash separated'),
    title: z.string().min(1).max(100),
    description: z.string().min(1).max(500),
    icon: z.string().min(1).max(60),
    metric: z.enum(['cpu', 'ram', 'disk']),
    chart: z.enum(['gauge', 'line']),
    unit: z.string().min(1).max(20),
    refreshPolicy: z.enum(['realtime', '1s', '5s', '30s', 'manual']),
  })
  .strict();

/** Dashboard template asset payload (014 section 32). */
export const titanTemplateAssetSchema = z
  .object({
    dashboardName: z.string().min(1).max(100),
    description: z.string().min(1).max(500),
    widgets: z
      .array(
        z
          .object({
            type: z.string().min(3).max(120),
            title: z.string().min(1).max(100).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(16),
  })
  .strict();

/** Connector asset payload (014 section 30). */
export const titanConnectorAssetSchema = z
  .object({
    service: z.string().min(1).max(100),
    endpoints: z.array(z.string().url()).min(1).max(32),
    documentation: z.string().min(1).max(2000),
  })
  .strict();

/** The full .titanpkg envelope (014 section 7). */
export const titanPackageSchema = z
  .object({
    manifest: titanPackageManifestSchema,
    asset: z.union([
      titanThemeAssetSchema,
      titanAgentAssetSchema,
      titanWidgetAssetSchema,
      titanTemplateAssetSchema,
      titanConnectorAssetSchema,
      z.null(),
    ]),
    documentation: z.string().min(1).max(20_000),
    signature: z.string().regex(/^[a-f0-9]{64}$/, 'signature must be a sha-256 hex digest'),
  })
  .strict();

/** Rating write input (014 section 24: 1-5 stars). */
export const marketplaceRatingInputSchema = z
  .object({
    id: z.string().min(3).max(160),
    packageId: z.string().min(3).max(120),
    author: z.string().min(1).max(100),
    stars: z.number().int().min(1).max(5),
    comment: z.string().max(2000),
  })
  .strict();

/** Registry search query (014 sections 10-11). */
export const marketplaceQuerySchema = z
  .object({
    text: z.string().max(200),
    categories: z.array(z.enum(CATEGORIES)).max(6),
    trusts: z.array(z.enum(TRUSTS)).max(4),
  })
  .strict();

/** Persisted install row (database read boundary). */
export const marketplaceInstallRowSchema = z.object({
  id: z.string().min(3),
  packageId: z.string().min(3),
  version: z.string().regex(SEMVER),
  previousVersion: z.string().regex(SEMVER).nullable(),
  source: z.enum(['registry', 'external', 'developer-console']),
  category: z.enum(CATEGORIES),
  manifest: titanPackageManifestSchema,
  asset: z
    .union([
      titanThemeAssetSchema,
      titanAgentAssetSchema,
      titanWidgetAssetSchema,
      titanTemplateAssetSchema,
      titanConnectorAssetSchema,
      z.null(),
    ])
    .nullable(),
  permissions: z.array(z.enum(PERMISSIONS)),
  installedAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
});

/** Persisted rating row (database read boundary). */
export const marketplaceRatingRowSchema = z.object({
  id: z.string().min(3),
  packageId: z.string().min(3),
  author: z.string().min(1),
  stars: z.number().int().min(1).max(5),
  comment: z.string(),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
});

/** Persisted analytics event row (database read boundary). */
export const marketplaceEventRowSchema = z.object({
  id: z.string().min(3),
  packageId: z.string().min(1),
  event: z.enum([
    'searched',
    'installed',
    'updated',
    'removed',
    'rolled-back',
    'rated',
    'published',
  ]),
  version: z.string().nullable(),
  detail: z.record(z.string(), z.unknown()),
  createdAt: z.number().int().positive(),
});

/** Persisted developer console publication row (database read boundary). */
export const publishedMarketplaceRowSchema = z.object({
  id: z.string().min(3),
  packageId: z.string().min(3),
  manifest: titanPackageManifestSchema,
  asset: z
    .union([
      titanThemeAssetSchema,
      titanAgentAssetSchema,
      titanWidgetAssetSchema,
      titanTemplateAssetSchema,
      titanConnectorAssetSchema,
      z.null(),
    ])
    .nullable(),
  signature: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.number().int().positive(),
});

/** Marketplace install write input. */
export const createMarketplaceInstallInputSchema = z.object({
  id: z.string().min(3),
  packageId: z.string().min(3),
  version: z.string().regex(SEMVER),
  previousVersion: z.string().regex(SEMVER).nullable(),
  source: z.enum(['registry', 'external', 'developer-console']),
  category: z.enum(CATEGORIES),
  manifest: titanPackageManifestSchema,
  asset: z
    .union([
      titanThemeAssetSchema,
      titanAgentAssetSchema,
      titanWidgetAssetSchema,
      titanTemplateAssetSchema,
      titanConnectorAssetSchema,
      z.null(),
    ])
    .nullable(),
  permissions: z.array(z.enum(PERMISSIONS)),
});

/** Marketplace install patch input (update / rollback). */
export const updateMarketplaceInstallInputSchema = z.object({
  version: z.string().regex(SEMVER),
  previousVersion: z.string().regex(SEMVER).nullable(),
  manifest: titanPackageManifestSchema.optional(),
  asset: z
    .union([
      titanThemeAssetSchema,
      titanAgentAssetSchema,
      titanWidgetAssetSchema,
      titanTemplateAssetSchema,
      titanConnectorAssetSchema,
      z.null(),
    ])
    .nullable()
    .optional(),
  permissions: z.array(z.enum(PERMISSIONS)).optional(),
});
