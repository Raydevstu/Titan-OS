import { z } from 'zod';
import { DEFAULT_PLUGIN_RESOURCE_LIMITS } from '@titan/types';

const PERMISSIONS = [
  'filesystem.read',
  'filesystem.write',
  'memory.read',
  'memory.write',
  'projects.read',
  'projects.write',
  'notes.read',
  'notes.write',
  'monitoring.read',
  'monitoring.write',
  'network.http',
  'network.websocket',
  'dashboard.create',
] as const;

const CATEGORIES = ['application', 'widget', 'ai', 'theme', 'connector', 'agent'] as const;

/**
 * Plugin manifest validation (003-Plugin-SDK-Spec section 7 + section 22).
 * SemVer check covers MAJOR.MINOR.PATCH with optional pre-release tag.
 */
export const pluginManifestSchema = z
  .object({
    id: z
      .string()
      .min(3)
      .max(120)
      .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/, 'id must be lowercase dot/dash separated'),
    name: z.string().min(1).max(100),
    version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'version must be semver'),
    author: z.string().min(1).max(100),
    description: z.string().min(1).max(500),
    category: z.enum(CATEGORIES),
    entry: z.string().min(1).max(300),
    icon: z.string().min(1).max(300),
    permissions: z.array(z.enum(PERMISSIONS)).max(32),
    dependencies: z.array(z.string().min(3).max(120)).max(32),
    minTitanVersion: z.string().regex(/^\d+\.\d+\.\d+$/, 'minTitanVersion must be semver'),
  })
  .strict();

/** Installed plugin record validation. */
export const installedPluginSchema = z.object({
  id: z.string().min(3),
  manifest: pluginManifestSchema,
  state: z.enum(['installed', 'loaded', 'active', 'disabled', 'failed', 'unloaded']),
  enabled: z.boolean(),
  installedAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
});

/** Resource limits with the documented defaults (003 section 25). */
export const pluginResourceLimitsSchema = z
  .object({
    maxMemoryMb: z.number().int().min(16).max(4096),
    maxCpuPercent: z.number().min(1).max(100),
    maxStorageMb: z.number().int().min(16).max(10240),
    maxConnections: z.number().int().min(1).max(1024),
  })
  .default(DEFAULT_PLUGIN_RESOURCE_LIMITS);
