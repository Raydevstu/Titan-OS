import { z } from 'zod';

/**
 * Project engine persistence validation (012-Project-and-Work-
 * Management-Engine-Spec sections 6-23). Estimates are positive hours;
 * sprint windows must end after they start; kanban positions are
 * non-negative integers. Import the entity shapes from @titan/types.
 */

/** Project lifecycle / priority / category (012 sections 7-9). */
export const projectStatusSchema = z.enum([
  'DRAFT',
  'PLANNED',
  'ACTIVE',
  'BLOCKED',
  'PAUSED',
  'COMPLETED',
  'ARCHIVED',
]);
export const projectPrioritySchema = z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
export const projectCategorySchema = z.enum([
  'SOFTWARE',
  'RESEARCH',
  'BUSINESS',
  'PERSONAL',
  'KNOWLEDGE',
  'OPERATIONS',
  'INFRASTRUCTURE',
]);

/** Task workflow / priority / type (012 sections 11-13). */
export const taskStatusSchema = z.enum([
  'BACKLOG',
  'READY',
  'IN_PROGRESS',
  'BLOCKED',
  'REVIEW',
  'TESTING',
  'DONE',
  'ARCHIVED',
]);
export const taskPrioritySchema = z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'TRIVIAL']);
export const taskTypeSchema = z.enum([
  'FEATURE',
  'BUG',
  'RESEARCH',
  'IMPROVEMENT',
  'DOCUMENTATION',
  'REFACTOR',
  'TESTING',
  'INFRASTRUCTURE',
]);

/** Dependency types (012 section 14). */
export const taskDependencyTypeSchema = z.enum([
  'BLOCKS',
  'REQUIRES',
  'RELATED',
  'DUPLICATES',
  'SUBTASK_OF',
]);

/** Milestone / sprint statuses (012 sections 16, 18). */
export const milestoneStatusSchema = z.enum(['PLANNED', 'IN_PROGRESS', 'REACHED']);
export const sprintStatusSchema = z.enum(['PLANNED', 'ACTIVE', 'COMPLETED']);

const epochMs = z.number().int().positive();
const epochMsOrNull = z.number().int().positive().nullable();
const titanId = z.string().min(1).max(128);
const estimate = z.number().positive().max(10_000).nullable();

/** Persisted project row validation. */
export const projectSchema = z
  .object({
    id: titanId,
    name: z.string().min(1).max(200),
    description: z.string().max(20_000),
    status: projectStatusSchema,
    priority: projectPrioritySchema,
    category: projectCategorySchema,
    owner: z.string().max(200),
    workspaceId: z.string().max(128),
    createdAt: epochMs,
    updatedAt: epochMs,
    deletedAt: epochMsOrNull,
  })
  .strict();

export const createProjectInputSchema = z
  .object({
    id: titanId,
    name: z.string().min(1).max(200),
    description: z.string().max(20_000).optional(),
    status: projectStatusSchema.optional(),
    priority: projectPrioritySchema.optional(),
    category: projectCategorySchema.optional(),
    owner: z.string().max(200).optional(),
    workspaceId: z.string().max(128).optional(),
  })
  .strict();

export const updateProjectInputSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(20_000).optional(),
    status: projectStatusSchema.optional(),
    priority: projectPrioritySchema.optional(),
    category: projectCategorySchema.optional(),
    owner: z.string().max(200).optional(),
    workspaceId: z.string().max(128).optional(),
    deletedAt: epochMsOrNull.optional(),
  })
  .strict();

/** Persisted task row validation. */
export const taskSchema = z
  .object({
    id: titanId,
    projectId: titanId,
    title: z.string().min(1).max(500),
    description: z.string().max(20_000),
    status: taskStatusSchema,
    priority: taskPrioritySchema,
    type: taskTypeSchema,
    assignee: z.string().max(200),
    estimate: estimate,
    dueDate: epochMsOrNull,
    sprintId: titanId.nullable(),
    milestoneId: titanId.nullable(),
    position: z.number().int().nonnegative(),
    createdAt: epochMs,
    updatedAt: epochMs,
    deletedAt: epochMsOrNull,
  })
  .strict();

export const createTaskInputSchema = z
  .object({
    id: titanId,
    projectId: titanId,
    title: z.string().min(1).max(500),
    description: z.string().max(20_000).optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    type: taskTypeSchema.optional(),
    assignee: z.string().max(200).optional(),
    estimate: z.number().positive().max(10_000).nullable().optional(),
    dueDate: epochMsOrNull.optional(),
    sprintId: titanId.nullable().optional(),
    milestoneId: titanId.nullable().optional(),
  })
  .strict();

export const updateTaskInputSchema = z
  .object({
    title: z.string().min(1).max(500).optional(),
    description: z.string().max(20_000).optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    type: taskTypeSchema.optional(),
    assignee: z.string().max(200).optional(),
    estimate: z.number().positive().max(10_000).nullable().optional(),
    dueDate: epochMsOrNull.optional(),
    sprintId: titanId.nullable().optional(),
    milestoneId: titanId.nullable().optional(),
    position: z.number().int().nonnegative().optional(),
    deletedAt: epochMsOrNull.optional(),
  })
  .strict();

/** Dependency edge validation (012 section 15); self edges are rejected. */
export const taskDependencySchema = z
  .object({
    id: titanId,
    sourceTaskId: titanId,
    targetTaskId: titanId,
    type: taskDependencyTypeSchema,
    createdAt: epochMs,
  })
  .strict()
  .refine((edge) => edge.sourceTaskId !== edge.targetTaskId, {
    message: 'a task cannot depend on itself',
    path: ['targetTaskId'],
  });

/** Persisted milestone row validation. */
export const milestoneSchema = z
  .object({
    id: titanId,
    projectId: titanId,
    title: z.string().min(1).max(500),
    description: z.string().max(20_000),
    targetDate: epochMsOrNull,
    status: milestoneStatusSchema,
    createdAt: epochMs,
    updatedAt: epochMs,
    deletedAt: epochMsOrNull,
  })
  .strict();

export const createMilestoneInputSchema = z
  .object({
    id: titanId,
    projectId: titanId,
    title: z.string().min(1).max(500),
    description: z.string().max(20_000).optional(),
    targetDate: epochMsOrNull.optional(),
    status: milestoneStatusSchema.optional(),
  })
  .strict();

export const updateMilestoneInputSchema = z
  .object({
    title: z.string().min(1).max(500).optional(),
    description: z.string().max(20_000).optional(),
    targetDate: epochMsOrNull.optional(),
    status: milestoneStatusSchema.optional(),
    deletedAt: epochMsOrNull.optional(),
  })
  .strict();

/** Persisted sprint row validation (012 section 18). */
export const sprintSchema = z
  .object({
    id: titanId,
    projectId: titanId,
    name: z.string().min(1).max(200),
    startDate: epochMs,
    endDate: epochMs,
    status: sprintStatusSchema,
    createdAt: epochMs,
    updatedAt: epochMs,
    deletedAt: epochMsOrNull,
  })
  .strict()
  .refine((sprint) => sprint.endDate > sprint.startDate, {
    message: 'sprint must end after it starts',
    path: ['endDate'],
  });

export const createSprintInputSchema = z
  .object({
    id: titanId,
    projectId: titanId,
    name: z.string().min(1).max(200),
    startDate: epochMs,
    endDate: epochMs,
    status: sprintStatusSchema.optional(),
  })
  .strict()
  .refine((input) => input.endDate > input.startDate, {
    message: 'sprint must end after it starts',
    path: ['endDate'],
  });

export const updateSprintInputSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    startDate: epochMs.optional(),
    endDate: epochMs.optional(),
    status: sprintStatusSchema.optional(),
    deletedAt: epochMsOrNull.optional(),
  })
  .strict();

/** Agent assignment validation (012 section 23). */
export const agentAssignmentSchema = z
  .object({
    id: titanId,
    taskId: titanId,
    agentId: z.string().min(1).max(200),
    instructions: z.string().max(10_000),
    createdAt: epochMs,
  })
  .strict();
