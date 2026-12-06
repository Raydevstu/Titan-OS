/**
 * @titan/validation - Zod schemas guarding every contract boundary
 * (006 section 24: Zod Validation required at DTO boundaries).
 */
export {
  publishOptionsSchema,
  knownEventTypeSchema,
  titanEventSchema,
} from './event';
export {
  installedPluginSchema,
  pluginManifestSchema,
  pluginResourceLimitsSchema,
} from './plugin';
export { boundsSchema, openTabSchema, titanWindowSchema } from './window';
export {
  panelNodeSchema,
  workspaceSchema,
  workspaceSessionSchema,
} from './workspace';
export { notificationInputSchema, titanNotificationSchema } from './notification';
export { commandRegistrationSchema } from './command';
export { shellSettingsSchema } from './settings';
export {
  createDashboardInputSchema,
  createNoteInputSchema,
  createStickyNoteInputSchema,
  createWidgetInputSchema,
  dashboardSchema,
  dashboardWidgetSchema,
  noteAttachmentSchema,
  noteFormatSchema,
  noteSchema,
  noteVersionSchema,
  stickyColorSchema,
  stickyNoteSchema,
  updateDashboardInputSchema,
  updateNoteInputSchema,
  updateStickyNoteInputSchema,
  updateWidgetInputSchema,
} from './database';
export {
  cpuMetricsSchema,
  diskSampleSchema,
  healthThresholdsSchema,
  memoryMetricsSchema,
  monitoringSampleSchema,
  networkMetricsSchema,
  runtimeProcessSchema,
  systemMetricsRowSchema,
} from './monitoring';
export {
  dashboardTemplateSchema,
  dashboardTemplateWidgetSchema,
  layoutDocumentSchema,
  layoutWidgetSchema,
  refreshPolicySchema,
  widgetConfigSchema,
  widgetDescriptorSchema,
  widgetPositionSchema,
  widgetSizeSchema,
  widgetTypeSchema,
} from './dashboard';
export {
  createMemoryInputSchema,
  createMemoryLinkInputSchema,
  memoryLinkSchema,
  memoryRelationshipTypeSchema,
  memoryRetentionSchema,
  memorySchema,
  memoryTypeSchema,
  updateMemoryInputSchema,
} from './memory';
export {
  agentAssignmentSchema,
  createMilestoneInputSchema,
  createProjectInputSchema,
  createSprintInputSchema,
  createTaskInputSchema,
  milestoneSchema,
  milestoneStatusSchema,
  projectCategorySchema,
  projectPrioritySchema,
  projectSchema,
  projectStatusSchema,
  sprintSchema,
  sprintStatusSchema,
  taskDependencySchema,
  taskDependencyTypeSchema,
  taskPrioritySchema,
  taskSchema,
  taskStatusSchema,
  taskTypeSchema,
  updateMilestoneInputSchema,
  updateProjectInputSchema,
  updateSprintInputSchema,
  updateTaskInputSchema,
} from './project';
export {
  agentArtifactKindSchema,
  agentArtifactSchema,
  agentCapabilitySchema,
  agentDefinitionSchema,
  agentGoalSchema,
  agentPrioritySchema,
  agentRunSchema,
  agentRunStatusSchema,
  agentStatusSchema,
  agentStepKindSchema,
  agentStepSchema,
  agentStepStatusSchema,
  createAgentRunInputSchema,
  updateAgentRunInputSchema,
} from './agent';
export {
  createMarketplaceInstallInputSchema,
  marketplaceEventRowSchema,
  marketplaceInstallRowSchema,
  marketplaceQuerySchema,
  marketplaceRatingInputSchema,
  marketplaceRatingRowSchema,
  publishedMarketplaceRowSchema,
  titanAgentAssetSchema,
  titanConnectorAssetSchema,
  titanPackageSchema,
  titanPackageManifestSchema,
  titanTemplateAssetSchema,
  titanThemeAssetSchema,
  titanWidgetAssetSchema,
  updateMarketplaceInstallInputSchema,
} from './marketplace';

import type { ZodType } from 'zod';

/** Parse helper that throws a descriptive error on invalid input. */
export function validateOrThrow<T>(schema: ZodType<T>, data: unknown, label: string): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`${label} validation failed - ${issues}`);
  }
  return result.data;
}
