/**
 * project-service - the Project Engine's persistence and event
 * surface (Phase 9, 012-Project-and-Work-Management-Engine-Spec /
 * 016 Phase 9: Projects, Tasks, Milestones, Kanban, Roadmap,
 * Dependencies; acceptance: Project Lifecycle Operational).
 *
 * App -> Service -> Repository -> Database (007 section 2): the
 * Projects view and store never touch storage directly; this service
 * owns the ProjectDataPort swap point - SqliteProjectPort over the
 * Phase 9 repositories when the database is available,
 * InMemoryProjectDataPort otherwise, so a persistence failure
 * degrades the engine to in-session work without bricking it.
 * Mutations publish the 012 section 34 event catalog on the shared
 * bus, and the Project Intelligence wiring (012 sections 25-26)
 * captures PROJECT / TASK / DECISION memories into the Phase 8
 * memory engine.
 */
import type {
  AgentAssignment,
  BoardColumn,
  CreateMilestoneInput,
  CreateProjectInput,
  CreateSprintInput,
  CreateTaskInput,
  ListProjectsFilter,
  ListTasksFilter,
  Memory,
  Milestone,
  Project,
  ProjectDataPort,
  ProjectDecision,
  ProjectEngineStats,
  ProjectHealthReport,
  ProjectProgress,
  RiskReport,
  Roadmap,
  RoadmapGranularity,
  Sprint,
  SprintAnalytics,
  Task,
  TaskDependency,
  TaskDependencyType,
  TaskStatus,
  UpdateMilestoneInput,
  UpdateProjectInput,
  UpdateSprintInput,
  UpdateTaskInput,
} from '@titan/types';
import { getEventBus } from '@titan/core-event-bus';
import { InMemoryProjectDataPort, ProjectEngine } from '@titan/core-project-engine';
import { createTitanId } from '@titan/state';
import { getLogger } from '@titan/logging';
import type {
  MilestoneRepository,
  ProjectRepository,
  SprintRepository,
  TaskRepository,
} from '@titan/infrastructure-database';
import { getShellDatabase } from './database-service';
import { getMemoryService } from './memory-service';
import { useProjectStore } from '../stores/project-store';

const log = getLogger('project-service');

/**
 * Storage boundary adapter over the Phase 9 repositories (SQLite):
 * FTS5 search, soft delete/restore, dependency cycle rejection and
 * Kanban positions live in the repositories; the port maps them onto
 * the ProjectDataPort the engine consumes.
 */
class SqliteProjectPort implements ProjectDataPort {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly tasks: TaskRepository,
    private readonly milestones: MilestoneRepository,
    private readonly sprints: SprintRepository,
  ) {}

  async listProjects(filter?: ListProjectsFilter): Promise<readonly Project[]> {
    return this.projects.listProjects(filter ?? {});
  }

  async getProject(id: string): Promise<Project | null> {
    return this.projects.getProject(id);
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    return this.projects.createProject(input);
  }

  async updateProject(id: string, patch: UpdateProjectInput): Promise<Project | null> {
    return this.projects.updateProject(id, patch);
  }

  async removeProject(id: string): Promise<void> {
    return this.projects.archiveProject(id);
  }

  async restoreProject(id: string): Promise<Project | null> {
    return this.projects.restoreProject(id);
  }

  async searchProjects(query: string, limit?: number): Promise<readonly Project[]> {
    return this.projects.searchProjects(query, limit);
  }

  async listTasks(filter?: ListTasksFilter): Promise<readonly Task[]> {
    return this.tasks.listTasks(filter ?? {});
  }

  async getTask(id: string): Promise<Task | null> {
    return this.tasks.getTask(id);
  }

  async createTask(input: CreateTaskInput): Promise<Task> {
    return this.tasks.createTask(input);
  }

  async updateTask(id: string, patch: UpdateTaskInput): Promise<Task | null> {
    return this.tasks.updateTask(id, patch);
  }

  async removeTask(id: string): Promise<void> {
    return this.tasks.archiveTask(id);
  }

  async restoreTask(id: string): Promise<Task | null> {
    return this.tasks.restoreTask(id);
  }

  async searchTasks(query: string, limit?: number): Promise<readonly Task[]> {
    return this.tasks.searchTasks(query, limit);
  }

  async listDependencies(projectId: string): Promise<readonly TaskDependency[]> {
    return this.tasks.listDependencies(projectId);
  }

  async addDependency(dependency: TaskDependency): Promise<TaskDependency> {
    return this.tasks.addDependency(dependency);
  }

  async removeDependency(id: string): Promise<void> {
    return this.tasks.removeDependency(id);
  }

  async listMilestones(projectId: string): Promise<readonly Milestone[]> {
    return this.milestones.listMilestones(projectId);
  }

  async getMilestone(id: string): Promise<Milestone | null> {
    return this.milestones.getMilestone(id);
  }

  async createMilestone(input: CreateMilestoneInput): Promise<Milestone> {
    return this.milestones.createMilestone(input);
  }

  async updateMilestone(id: string, patch: UpdateMilestoneInput): Promise<Milestone | null> {
    return this.milestones.updateMilestone(id, patch);
  }

  async removeMilestone(id: string): Promise<void> {
    return this.milestones.removeMilestone(id);
  }

  async listSprints(projectId: string): Promise<readonly Sprint[]> {
    return this.sprints.listSprints(projectId);
  }

  async getSprint(id: string): Promise<Sprint | null> {
    return this.sprints.getSprint(id);
  }

  async createSprint(input: CreateSprintInput): Promise<Sprint> {
    return this.sprints.createSprint(input);
  }

  async updateSprint(id: string, patch: UpdateSprintInput): Promise<Sprint | null> {
    return this.sprints.updateSprint(id, patch);
  }

  async removeSprint(id: string): Promise<void> {
    return this.sprints.removeSprint(id);
  }

  async listAssignments(taskId: string): Promise<readonly AgentAssignment[]> {
    return this.tasks.listAssignments(taskId);
  }

  async addAssignment(assignment: AgentAssignment): Promise<AgentAssignment> {
    return this.tasks.addAssignment(assignment);
  }

  async removeAssignment(id: string): Promise<void> {
    return this.tasks.removeAssignment(id);
  }
}

export interface ProjectServiceRuntime {
  readonly engine: ProjectEngine;
  readonly data: ProjectDataPort;
  readonly persisted: boolean;
  listProjects(): Promise<readonly Project[]>;
  getProject(id: string): Promise<Project | null>;
  createProject(input: { name: string; description?: string; status?: CreateProjectInput['status']; priority?: CreateProjectInput['priority']; category?: CreateProjectInput['category']; owner?: string }): Promise<Project>;
  saveProject(id: string, patch: UpdateProjectInput): Promise<Project | null>;
  archiveProject(id: string): Promise<void>;
  searchProjects(query: string): Promise<readonly Project[]>;
  listTasks(projectId: string): Promise<readonly Task[]>;
  listAllTasks(): Promise<readonly Task[]>;
  getTask(id: string): Promise<Task | null>;
  createTask(input: { projectId: string; title: string; description?: string; status?: TaskStatus; priority?: CreateTaskInput['priority']; type?: CreateTaskInput['type']; assignee?: string; estimate?: number | null; dueDate?: number | null; sprintId?: string | null; milestoneId?: string | null }): Promise<Task>;
  saveTask(id: string, patch: UpdateTaskInput): Promise<Task | null>;
  moveTask(id: string, status: TaskStatus): Promise<Task | null>;
  archiveTask(id: string): Promise<void>;
  restoreTask(id: string): Promise<Task | null>;
  searchTasks(query: string): Promise<readonly Task[]>;
  addDependency(sourceTaskId: string, targetTaskId: string, type: TaskDependencyType): Promise<TaskDependency | null>;
  removeDependency(id: string): Promise<void>;
  listDependencies(projectId: string): Promise<readonly TaskDependency[]>;
  listMilestones(projectId: string): Promise<readonly Milestone[]>;
  createMilestone(input: { projectId: string; title: string; description?: string; targetDate?: number | null }): Promise<Milestone>;
  saveMilestone(id: string, patch: UpdateMilestoneInput): Promise<Milestone | null>;
  reachMilestone(id: string): Promise<Milestone | null>;
  removeMilestone(id: string): Promise<void>;
  listSprints(projectId: string): Promise<readonly Sprint[]>;
  createSprint(input: { projectId: string; name: string; startDate: number; endDate: number }): Promise<Sprint>;
  saveSprint(id: string, patch: UpdateSprintInput): Promise<Sprint | null>;
  startSprint(id: string): Promise<Sprint | null>;
  completeSprint(id: string): Promise<Sprint | null>;
  listAssignments(taskId: string): Promise<readonly AgentAssignment[]>;
  assignAgent(taskId: string, agentId: string, instructions: string): Promise<AgentAssignment | null>;
  removeAssignment(id: string): Promise<void>;
  board(projectId: string): Promise<readonly BoardColumn[]>;
  roadmap(projectId: string, granularity?: RoadmapGranularity): Promise<Roadmap>;
  progress(projectId: string): Promise<ProjectProgress>;
  health(projectId: string): Promise<ProjectHealthReport>;
  risk(projectId: string): Promise<RiskReport>;
  sprintAnalytics(sprintId: string): Promise<SprintAnalytics | null>;
  stats(): Promise<ProjectEngineStats>;
  recordDecision(projectId: string, decision: string, rationale: string, alternatives?: readonly string[]): Promise<ProjectDecision>;
  projectMemories(projectId: string): Promise<readonly Memory[]>;
}

let service: ProjectServiceRuntime | null = null;
let servicePromise: Promise<ProjectServiceRuntime> | null = null;

/**
 * Initialize the project platform (boot stage, 008 section 3).
 * Resolves the ProjectDataPort swap point over the Phase 9
 * repositories, restores the workspace into the store and wires the
 * Project Intelligence memory capture (012 sections 25-26).
 * Idempotent.
 */
export async function initProjectService(): Promise<ProjectServiceRuntime> {
  if (service) return service;
  if (servicePromise) return servicePromise;
  servicePromise = (async () => {
    const database = await getShellDatabase();
    const data: ProjectDataPort = database
      ? new SqliteProjectPort(database.projects, database.tasks, database.milestones, database.sprints)
      : new InMemoryProjectDataPort();
    if (!database) {
      log.warn('projects will not persist (no database)');
    }
    const engine = new ProjectEngine({ data });

    const runtime: ProjectServiceRuntime = {
      engine,
      data,
      persisted: database !== null,
      listProjects: () => data.listProjects({}),
      getProject: (id) => data.getProject(id),
      createProject: async (input) => {
        const project = await data.createProject({
          id: createTitanId('project'),
          name: input.name,
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.owner !== undefined ? { owner: input.owner } : {}),
        });
        publish('PROJECT_CREATED', { projectId: project.id, name: project.name, status: project.status });
        // Project Memory Integration (012 section 25): every project
        // automatically creates its project memory.
        void captureMemory({
          title: `Project: ${project.name}`,
          content: `Project "${project.name}" created (${project.category}, ${project.priority} priority). ${project.description}`,
          type: 'PROJECT',
          tags: [`project:${project.id}`],
        });
        return project;
      },
      saveProject: async (id, patch) => {
        const saved = await data.updateProject(id, patch);
        if (!saved) return null;
        publish('PROJECT_UPDATED', { projectId: saved.id, name: saved.name, status: saved.status });
        return saved;
      },
      archiveProject: async (id) => {
        await data.removeProject(id);
        publish('PROJECT_UPDATED', { projectId: id, status: 'ARCHIVED' });
      },
      searchProjects: (query) => data.searchProjects(query, 20),
      listTasks: (projectId) => data.listTasks({ projectId }),
      listAllTasks: () => data.listTasks({}),
      getTask: (id) => data.getTask(id),
      createTask: async (input) => {
        const task = await data.createTask({
          id: createTitanId('task'),
          projectId: input.projectId,
          title: input.title,
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.type !== undefined ? { type: input.type } : {}),
          ...(input.assignee !== undefined ? { assignee: input.assignee } : {}),
          ...(input.estimate !== undefined ? { estimate: input.estimate } : {}),
          ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
          ...(input.sprintId !== undefined ? { sprintId: input.sprintId } : {}),
          ...(input.milestoneId !== undefined ? { milestoneId: input.milestoneId } : {}),
        });
        publish('TASK_CREATED', { taskId: task.id, projectId: task.projectId, title: task.title, status: task.status });
        return task;
      },
      saveTask: async (id, patch) => {
        const saved = await data.updateTask(id, patch);
        if (!saved) return null;
        publish('TASK_UPDATED', { taskId: saved.id, projectId: saved.projectId, title: saved.title, status: saved.status });
        return saved;
      },
      moveTask: async (id, status) => {
        const saved = await data.updateTask(id, { status });
        if (!saved) return null;
        publish('TASK_UPDATED', { taskId: saved.id, projectId: saved.projectId, title: saved.title, status: saved.status });
        if (saved.status === 'DONE') {
          publish('TASK_COMPLETED', { taskId: saved.id, projectId: saved.projectId, title: saved.title });
          // Task Memory (012 section 25): completed work is remembered.
          void captureMemory({
            title: `Task done: ${saved.title}`,
            content: `Task "${saved.title}" completed (${saved.type}, ${saved.priority} priority).`,
            type: 'TASK',
            tags: [`project:${saved.projectId}`, 'task'],
          });
        }
        return saved;
      },
      archiveTask: async (id) => {
        const current = await data.getTask(id);
        await data.removeTask(id);
        if (current) {
          publish('TASK_ARCHIVED', { taskId: id, projectId: current.projectId, title: current.title });
        }
      },
      restoreTask: async (id) => {
        const restored = await data.restoreTask(id);
        if (restored) {
          publish('TASK_UPDATED', { taskId: id, projectId: restored.projectId, title: restored.title, status: restored.status });
        }
        return restored;
      },
      searchTasks: (query) => data.searchTasks(query, 20),
      addDependency: async (sourceTaskId, targetTaskId, type) => {
        try {
          const edge = await data.addDependency({
            id: createTitanId('task-dep'),
            sourceTaskId,
            targetTaskId,
            type,
            createdAt: Date.now(),
          });
          return edge;
        } catch (error) {
          // Cycle and duplicate rejections surface as null (the view
          // shows the honest failure detail).
          log.warn('dependency rejected', { sourceTaskId, targetTaskId, error: String(error) });
          return null;
        }
      },
      removeDependency: (id) => data.removeDependency(id),
      listDependencies: (projectId) => data.listDependencies(projectId),
      listMilestones: (projectId) => data.listMilestones(projectId),
      createMilestone: async (input) => {
        const milestone = await data.createMilestone({
          id: createTitanId('milestone'),
          projectId: input.projectId,
          title: input.title,
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.targetDate !== undefined ? { targetDate: input.targetDate } : {}),
        });
        publish('MILESTONE_CREATED', { milestoneId: milestone.id, projectId: milestone.projectId, title: milestone.title });
        return milestone;
      },
      saveMilestone: async (id, patch) => {
        const saved = await data.updateMilestone(id, patch);
        if (!saved) return null;
        if (patch.status === 'REACHED' && saved.status === 'REACHED') {
          publish('MILESTONE_REACHED', { milestoneId: saved.id, projectId: saved.projectId, title: saved.title });
        }
        return saved;
      },
      reachMilestone: async (id) => {
        const current = await data.getMilestone(id);
        if (!current) return null;
        const saved = await data.updateMilestone(id, { status: 'REACHED' });
        if (!saved) return null;
        publish('MILESTONE_REACHED', { milestoneId: saved.id, projectId: saved.projectId, title: saved.title });
        void captureMemory({
          title: `Milestone reached: ${saved.title}`,
          content: `Milestone "${saved.title}" of the project was reached.`,
          type: 'DECISION',
          tags: [`project:${saved.projectId}`, 'milestone'],
        });
        return saved;
      },
      removeMilestone: (id) => data.removeMilestone(id),
      listSprints: (projectId) => data.listSprints(projectId),
      createSprint: async (input) => {
        const sprint = await data.createSprint({
          id: createTitanId('sprint'),
          projectId: input.projectId,
          name: input.name,
          startDate: input.startDate,
          endDate: input.endDate,
        });
        return sprint;
      },
      saveSprint: (id, patch) => data.updateSprint(id, patch),
      startSprint: async (id) => {
        const saved = await data.updateSprint(id, { status: 'ACTIVE' });
        if (!saved) return null;
        publish('SPRINT_STARTED', { sprintId: saved.id, projectId: saved.projectId, name: saved.name });
        return saved;
      },
      completeSprint: async (id) => {
        const saved = await data.updateSprint(id, { status: 'COMPLETED' });
        if (!saved) return null;
        publish('SPRINT_COMPLETED', { sprintId: saved.id, projectId: saved.projectId, name: saved.name });
        return saved;
      },
      listAssignments: (taskId) => data.listAssignments(taskId),
      assignAgent: async (taskId, agentId, instructions) => {
        try {
          return await data.addAssignment({
            id: createTitanId('task-assign'),
            taskId,
            agentId,
            instructions,
            createdAt: Date.now(),
          });
        } catch (error) {
          log.warn('agent assignment rejected', { taskId, agentId, error: String(error) });
          return null;
        }
      },
      removeAssignment: (id) => data.removeAssignment(id),
      board: (projectId) => engine.buildBoard(projectId),
      roadmap: (projectId, granularity = 'MONTHLY') => engine.buildRoadmap(projectId, granularity),
      progress: (projectId) => engine.computeProgress(projectId),
      health: (projectId) => engine.computeHealth(projectId),
      risk: (projectId) => engine.assessRisk(projectId),
      sprintAnalytics: async (sprintId) => {
        const sprint = await data.getSprint(sprintId);
        return sprint ? engine.sprintAnalytics(sprint) : null;
      },
      stats: async () => {
        const [engineStats, projects, tasks] = await Promise.all([
          engine.stats(),
          data.listProjects({}),
          data.listTasks({}),
        ]);
        const dependencies = await Promise.all(
          projects.map((project) => data.listDependencies(project.id)),
        );
        const assignments = await Promise.all(
          tasks.map((task) => data.listAssignments(task.id)),
        );
        return {
          totalProjects: engineStats.totalProjects,
          activeProjects: projects.filter((project) => project.status === 'ACTIVE').length,
          totalTasks: engineStats.totalTasks,
          doneTasks: engineStats.doneTasks,
          blockedTasks: engineStats.blockedTasks,
          totalMilestones: engineStats.totalMilestones,
          reachedMilestones: engineStats.reachedMilestones,
          totalSprints: engineStats.totalSprints,
          activeSprints: engineStats.activeSprints,
          dependencies: dependencies.reduce((sum, list) => sum + list.length, 0),
          agentAssignments: assignments.reduce((sum, list) => sum + list.length, 0),
        };
      },
      recordDecision: async (projectId, decision, rationale, alternatives = []) => {
        const record: ProjectDecision = {
          id: createTitanId('decision'),
          projectId,
          decision,
          rationale,
          alternatives,
          outcome: '',
          createdAt: Date.now(),
        };
        // Decision Memory (012 sections 25-26): decisions live in the
        // memory engine, tagged to the project.
        await captureMemory({
          title: `Decision: ${decision}`,
          content: `Decision: ${decision}. Rationale: ${rationale}${alternatives.length > 0 ? `. Alternatives considered: ${alternatives.join('; ')}` : ''}.`,
          type: 'DECISION',
          tags: [`project:${projectId}`, 'decision'],
          importance: 70,
        });
        return record;
      },
      projectMemories: async (projectId) => {
        const memories = (await getMemoryService()?.listMemories()) ?? [];
        const tag = `project:${projectId}`;
        return memories.filter((memory) => memory.tags.includes(tag));
      },
    };

    service = runtime;
    await useProjectStore.getState().refresh(runtime);
    log.info('project platform started', { persisted: database !== null });
    return service;
  })();
  return servicePromise;
}

/** Capture a project-scoped memory into the Phase 8 engine (best effort). */
async function captureMemory(input: {
  title: string;
  content: string;
  type: Memory['type'];
  tags: readonly string[];
  importance?: number;
}): Promise<void> {
  try {
    const memoryService = getMemoryService();
    if (!memoryService) return;
    await memoryService.createMemory({
      title: input.title,
      content: input.content,
      type: input.type,
      retention: 'LONG_TERM',
      tags: input.tags,
      ...(input.importance !== undefined ? { importance: input.importance } : {}),
    });
  } catch (error) {
    log.warn('project memory capture failed', { error: String(error) });
  }
}

function publish(type: string, payload: Record<string, unknown>): void {
  getEventBus().publish(type, payload, { source: 'project-service' });
}

/** The running project service (null before initProjectService resolves). */
export function getProjectService(): ProjectServiceRuntime | null {
  return service;
}

/** Test seam: drop the service and the store state. */
export function resetProjectServiceForTests(): void {
  service = null;
  servicePromise = null;
  useProjectStore.getState().reset();
}
