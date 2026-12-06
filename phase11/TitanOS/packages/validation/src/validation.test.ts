import { describe, expect, it } from 'vitest';
import {
  agentAssignmentSchema,
  boundsSchema,
  createMemoryInputSchema,
  createProjectInputSchema,
  createSprintInputSchema,
  createTaskInputSchema,
  memoryLinkSchema,
  memorySchema,
  milestoneSchema,
  notificationInputSchema,
  pluginManifestSchema,
  projectSchema,
  shellSettingsSchema,
  sprintSchema,
  taskDependencySchema,
  taskSchema,
  titanEventSchema,
  validateOrThrow,
  workspaceSessionSchema,
} from './index';

const validManifest = {
  id: 'titan.notepad',
  name: 'Titan Notepad',
  version: '1.0.0',
  author: 'Titan Team',
  description: 'Multi-format editor',
  category: 'application',
  entry: 'dist/main.js',
  icon: 'icon.png',
  permissions: ['notes.read', 'notes.write'],
  dependencies: [],
  minTitanVersion: '0.2.0',
};

describe('@titan/validation', () => {
  it('accepts a valid plugin manifest', () => {
    expect(pluginManifestSchema.safeParse(validManifest).success).toBe(true);
  });

  it('rejects a manifest with an invalid version or unknown permission', () => {
    expect(pluginManifestSchema.safeParse({ ...validManifest, version: '1.0' }).success).toBe(false);
    expect(
      pluginManifestSchema.safeParse({ ...validManifest, permissions: ['kernel.root'] }).success,
    ).toBe(false);
    expect(pluginManifestSchema.safeParse({ ...validManifest, extra: true }).success).toBe(false);
  });

  it('validates the TitanEvent envelope', () => {
    const event = {
      id: 'evt_1',
      type: 'NOTE_CREATED',
      source: 'notepad',
      timestamp: Date.now(),
      version: 1,
      priority: 'normal' as const,
      payload: { noteId: 'n1' },
    };
    expect(titanEventSchema.safeParse(event).success).toBe(true);
    expect(titanEventSchema.safeParse({ ...event, priority: 'ultra' }).success).toBe(false);
    expect(titanEventSchema.safeParse({ ...event, timestamp: -1 }).success).toBe(false);
  });

  it('validates nested workspace sessions (recursive panel tree)', () => {
    const session = {
      workspaceId: 'w-1',
      root: {
        id: 'split-1',
        type: 'split',
        direction: 'row',
        sizes: [50, 50],
        children: [
          {
            id: 'pane-1',
            type: 'pane',
            tabs: [
              {
                id: 'tab-1',
                windowId: 'win-1',
                appId: 'titan.welcome',
                title: 'Welcome',
                openedAt: Date.now(),
              },
            ],
            activeTabId: 'tab-1',
          },
          {
            id: 'pane-2',
            type: 'pane',
            tabs: [],
            activeTabId: null,
          },
        ],
      },
      floatingWindows: [],
      focusedPaneId: 'pane-1',
      savedAt: Date.now(),
    };
    expect(workspaceSessionSchema.safeParse(session).success).toBe(true);
    expect(
      workspaceSessionSchema.safeParse({ ...session, root: { ...session.root, children: [] } })
        .success,
    ).toBe(false);
    expect(workspaceSessionSchema.safeParse({ ...session, root: null }).success).toBe(true);
  });

  it('enforces window bounds sanity', () => {
    const base = { x: 10, y: 10, width: 640, height: 480 };
    expect(boundsSchema.safeParse(base).success).toBe(true);
    expect(boundsSchema.safeParse({ ...base, width: 10 }).success).toBe(false);
    expect(boundsSchema.safeParse({ ...base, height: Number.NaN }).success).toBe(false);
  });

  it('validates notification input', () => {
    const input = { title: 'Saved', description: 'Note stored', type: 'success', source: 'notepad' };
    expect(notificationInputSchema.safeParse(input).success).toBe(true);
    expect(notificationInputSchema.safeParse({ ...input, type: 'loud' }).success).toBe(false);
  });

  it('applies settings defaults for partial data and rejects bad values', () => {
    const parsed = shellSettingsSchema.parse({});
    expect(parsed.dockVisible).toBe(true);
    expect(parsed.autosaveIntervalMs).toBe(500);
    expect(
      shellSettingsSchema.safeParse({ ...parsed, autosaveIntervalMs: 1 }).success,
    ).toBe(false);
  });

  it('validates memory entities and inputs (010 sections 7-8, 15, 17)', () => {
    const entity = {
      id: 'mem_1',
      title: 'Aurora launch',
      content: 'The Aurora project launches in March.',
      summary: 'The Aurora project launches in March.',
      type: 'PROJECT',
      retention: 'LONG_TERM',
      source: 'memory-app',
      tags: ['aurora'],
      importance: 60,
      confidence: 40,
      stability: 50,
      pinned: false,
      accessCount: 0,
      lastAccessedAt: null,
      createdAt: 1_000,
      updatedAt: 1_000,
      deletedAt: null,
    };
    expect(memorySchema.safeParse(entity).success).toBe(true);
    expect(createMemoryInputSchema.safeParse({ id: 'mem_2', title: 'T', content: 'C' }).success).toBe(true);

    // Unknown categories, out-of-range scores and unknown relationships reject.
    expect(memorySchema.safeParse({ ...entity, type: 'RUMOUR' }).success).toBe(false);
    expect(memorySchema.safeParse({ ...entity, importance: 101 }).success).toBe(false);
    expect(
      memoryLinkSchema.safeParse({
        id: 'link_1',
        sourceId: 'mem_1',
        targetId: 'mem_2',
        type: 'BLOCKS',
        strength: 50,
        createdAt: 1_000,
      }).success,
    ).toBe(false);
    expect(
      memoryLinkSchema.safeParse({
        id: 'link_1',
        sourceId: 'mem_1',
        targetId: 'mem_2',
        type: 'SUPPORTS',
        strength: 50,
        createdAt: 1_000,
      }).success,
    ).toBe(true);
  });

  it('validates project engine entities and inputs (012 sections 6-23)', () => {
    const now = Date.now();
    const project = {
      id: 'prj_1',
      name: 'Aurora launch',
      description: 'The agentic desktop platform',
      status: 'ACTIVE',
      priority: 'HIGH',
      category: 'SOFTWARE',
      owner: 'titan-lead',
      workspaceId: '',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    expect(projectSchema.safeParse(project).success).toBe(true);
    expect(createProjectInputSchema.safeParse({ id: 'prj_2', name: 'New' }).success).toBe(true);
    expect(projectSchema.safeParse({ ...project, status: 'SUPER' }).success).toBe(false);
    expect(projectSchema.safeParse({ ...project, priority: 'URGENT' }).success).toBe(false);
    expect(createProjectInputSchema.safeParse({ id: 'prj_2', name: '' }).success).toBe(false);

    const task = {
      id: 'tsk_1',
      projectId: 'prj_1',
      title: 'Ship the API',
      description: '',
      status: 'IN_PROGRESS',
      priority: 'CRITICAL',
      type: 'FEATURE',
      assignee: 'ada',
      estimate: 4.5,
      dueDate: now + 86_400_000,
      sprintId: null,
      milestoneId: null,
      position: 2,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    expect(taskSchema.safeParse(task).success).toBe(true);
    expect(createTaskInputSchema.safeParse({ id: 'tsk_2', projectId: 'prj_1', title: 'T' }).success).toBe(true);
    expect(taskSchema.safeParse({ ...task, status: 'LATER' }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, position: -1 }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, estimate: -2 }).success).toBe(false);

    // Dependencies: self edges reject, typed edges pass (012 section 14).
    expect(
      taskDependencySchema.safeParse({
        id: 'dep_1',
        sourceTaskId: 'tsk_1',
        targetTaskId: 'tsk_1',
        type: 'BLOCKS',
        createdAt: now,
      }).success,
    ).toBe(false);
    expect(
      taskDependencySchema.safeParse({
        id: 'dep_1',
        sourceTaskId: 'tsk_1',
        targetTaskId: 'tsk_2',
        type: 'SUBTASK_OF',
        createdAt: now,
      }).success,
    ).toBe(true);

    expect(
      milestoneSchema.safeParse({
        id: 'ms_1',
        projectId: 'prj_1',
        title: 'MVP',
        description: '',
        targetDate: now,
        status: 'REACHED',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }).success,
    ).toBe(true);

    const sprint = { id: 'sp_1', projectId: 'prj_1', name: 'Sprint 1', startDate: now, endDate: now + 86_400_000, status: 'PLANNED', createdAt: now, updatedAt: now, deletedAt: null };
    expect(sprintSchema.safeParse(sprint).success).toBe(true);
    expect(createSprintInputSchema.safeParse({ id: 'sp_2', projectId: 'prj_1', name: 'Broken', startDate: now + 1000, endDate: now }).success).toBe(false);

    expect(
      agentAssignmentSchema.safeParse({
        id: 'asg_1',
        taskId: 'tsk_1',
        agentId: 'research-agent',
        instructions: 'Survey the options',
        createdAt: now,
      }).success,
    ).toBe(true);
  });

  it('validateOrThrow surfaces the failing path', () => {
    expect(() => validateOrThrow(boundsSchema, { x: 0, y: 0, width: 1, height: 1 }, 'Bounds')).toThrow(
      /Bounds validation failed/,
    );
  });
});
