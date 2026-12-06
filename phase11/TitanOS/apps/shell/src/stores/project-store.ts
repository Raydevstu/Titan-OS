import { create } from 'zustand';
import type {
  AgentAssignment,
  BoardColumn,
  Memory,
  Milestone,
  Project,
  ProjectEngineStats,
  ProjectHealthReport,
  ProjectProgress,
  RiskReport,
  Roadmap,
  RoadmapGranularity,
  Sprint,
  Task,
  TaskDependency,
  TaskDependencyType,
  TaskStatus,
  UpdateTaskInput,
} from '@titan/types';
import type { ProjectServiceRuntime } from '../services/project-service';

/**
 * projectStore - the reactive surface for the Project Engine app (016
 * Phase 9: Projects, Tasks, Milestones, Kanban, Roadmap,
 * Dependencies; acceptance: Project Lifecycle Operational). Every
 * mutation goes through the project service (engine + Phase 9
 * repositories); the store mirrors the workspace, the board, the
 * roadmap, the intelligence reports and the engine stats.
 */
export interface ProjectState {
  readonly projects: readonly Project[];
  readonly loaded: boolean;
  readonly error: string | null;
  /** Wired by refresh(); drives the mutations. */
  readonly service: ProjectServiceRuntime | null;
  readonly activeProjectId: string | null;
  readonly activeTaskId: string | null;
  readonly tasks: readonly Task[];
  readonly milestones: readonly Milestone[];
  readonly sprints: readonly Sprint[];
  readonly dependencies: readonly TaskDependency[];
  readonly assignments: readonly AgentAssignment[];
  readonly board: readonly BoardColumn[];
  readonly roadmap: Roadmap | null;
  readonly granularity: RoadmapGranularity;
  readonly progress: ProjectProgress | null;
  readonly health: ProjectHealthReport | null;
  readonly risk: RiskReport | null;
  readonly projectMemories: readonly Memory[];
  readonly stats: ProjectEngineStats | null;
  refresh(service: ProjectServiceRuntime): Promise<void>;
  selectProject(id: string | null): Promise<void>;
  selectTask(id: string | null): void;
  createProject(input: { name: string; description?: string; status?: Project['status']; priority?: Project['priority']; category?: Project['category']; owner?: string }): Promise<void>;
  saveProject(id: string, patch: { name?: string; description?: string; status?: Project['status']; priority?: Project['priority']; category?: Project['category']; owner?: string }): Promise<void>;
  archiveProject(id: string): Promise<void>;
  createTask(input: { title: string; description?: string; status?: TaskStatus; priority?: Task['priority']; type?: Task['type']; assignee?: string; estimate?: number | null; dueDate?: number | null }): Promise<void>;
  saveTask(id: string, patch: UpdateTaskInput): Promise<void>;
  moveTask(id: string, status: TaskStatus): Promise<void>;
  archiveTask(id: string): Promise<void>;
  addDependency(sourceTaskId: string, targetTaskId: string, type: TaskDependencyType): Promise<void>;
  removeDependency(id: string): Promise<void>;
  createMilestone(input: { title: string; description?: string; targetDate?: number | null }): Promise<void>;
  reachMilestone(id: string): Promise<void>;
  removeMilestone(id: string): Promise<void>;
  createSprint(input: { name: string; startDate: number; endDate: number }): Promise<void>;
  startSprint(id: string): Promise<void>;
  completeSprint(id: string): Promise<void>;
  assignAgent(taskId: string, agentId: string, instructions: string): Promise<void>;
  removeAssignment(id: string): Promise<void>;
  setGranularity(granularity: RoadmapGranularity): Promise<void>;
  recordDecision(decision: string, rationale: string): Promise<void>;
  reloadBoard(): Promise<void>;
  reloadRoadmap(): Promise<void>;
  reloadIntelligence(): Promise<void>;
  /** Internal: refresh engine stats without disturbing the workspace. */
  reloadStats(): Promise<void>;
  reset(): void;
}

export const useProjectStore = create<ProjectState>()((set, get) => ({
  projects: [],
  loaded: false,
  error: null,
  service: null,
  activeProjectId: null,
  activeTaskId: null,
  tasks: [],
  milestones: [],
  sprints: [],
  dependencies: [],
  assignments: [],
  board: [],
  roadmap: null,
  granularity: 'MONTHLY',
  progress: null,
  health: null,
  risk: null,
  projectMemories: [],
  stats: null,

  refresh: async (service) => {
    try {
      const [projects, stats] = await Promise.all([service.listProjects(), service.stats()]);
      const activeProjectId = projects[0]?.id ?? null;
      set({ projects, loaded: true, service, stats, activeProjectId, error: null });
      if (activeProjectId !== null) {
        await get().selectProject(activeProjectId);
      }
    } catch (error) {
      set({ loaded: true, service, error: error instanceof Error ? error.message : String(error) });
    }
  },

  selectProject: async (id) => {
    const service = get().service;
    if (!service) return;
    set({ activeProjectId: id, activeTaskId: null });
    if (id === null) {
      set({ tasks: [], milestones: [], sprints: [], dependencies: [], assignments: [], board: [], roadmap: null, progress: null, health: null, risk: null, projectMemories: [] });
      return;
    }
    try {
      const [tasks, milestones, sprints, dependencies, board, roadmap, progress, health, risk, memories] = await Promise.all([
        service.listTasks(id),
        service.listMilestones(id),
        service.listSprints(id),
        service.listDependencies(id),
        service.board(id),
        service.roadmap(id, get().granularity),
        service.progress(id),
        service.health(id),
        service.risk(id),
        service.projectMemories(id),
      ]);
      set({ tasks, milestones, sprints, dependencies, board, roadmap, progress, health, risk, projectMemories: memories, error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  selectTask: (id) => {
    const service = get().service;
    set({ activeTaskId: id });
    if (service && id !== null) {
      void service.listAssignments(id).then((assignments) => {
        // Only apply when the selection did not move on.
        if (get().activeTaskId === id) {
          set({ assignments });
        }
      });
    } else {
      set({ assignments: [] });
    }
  },

  createProject: async (input) => {
    const service = get().service;
    if (!service) return;
    try {
      const created = await service.createProject(input);
      set({ projects: [created, ...get().projects], activeProjectId: created.id, error: null });
      await get().selectProject(created.id);
      void get().reloadStats();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  saveProject: async (id, patch) => {
    const service = get().service;
    if (!service) return;
    try {
      const saved = await service.saveProject(id, patch);
      if (saved) {
        set({ projects: get().projects.map((project) => (project.id === saved.id ? saved : project)), error: null });
        await get().reloadBoard();
        void get().reloadStats();
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  archiveProject: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.archiveProject(id);
      const remaining = get().projects.filter((project) => project.id !== id);
      set({
        projects: remaining,
        activeProjectId: get().activeProjectId === id ? remaining[0]?.id ?? null : get().activeProjectId,
        error: null,
      });
      await get().selectProject(get().activeProjectId);
      void get().reloadStats();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  createTask: async (input) => {
    const service = get().service;
    const projectId = get().activeProjectId;
    if (!service || projectId === null) return;
    try {
      const created = await service.createTask({ ...input, projectId });
      set({ tasks: [...get().tasks, created], activeTaskId: created.id, error: null });
      await get().reloadBoard();
      await get().reloadRoadmap();
      void get().reloadIntelligence();
      void get().reloadStats();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  saveTask: async (id, patch) => {
    const service = get().service;
    if (!service) return;
    try {
      const saved = await service.saveTask(id, patch);
      if (saved) {
        set({ tasks: get().tasks.map((task) => (task.id === saved.id ? saved : task)), error: null });
        await get().reloadBoard();
        await get().reloadRoadmap();
        void get().reloadIntelligence();
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  moveTask: async (id, status) => {
    const service = get().service;
    if (!service) return;
    try {
      const saved = await service.moveTask(id, status);
      if (saved) {
        set({ tasks: get().tasks.map((task) => (task.id === saved.id ? saved : task)), error: null });
        await get().reloadBoard();
        await get().reloadRoadmap();
        void get().reloadIntelligence();
        void get().reloadStats();
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  archiveTask: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.archiveTask(id);
      set({
        tasks: get().tasks.filter((task) => task.id !== id),
        activeTaskId: get().activeTaskId === id ? null : get().activeTaskId,
        error: null,
      });
      await get().reloadBoard();
      void get().reloadIntelligence();
      void get().reloadStats();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  addDependency: async (sourceTaskId, targetTaskId, type) => {
    const service = get().service;
    const projectId = get().activeProjectId;
    if (!service || projectId === null) return;
    try {
      const edge = await service.addDependency(sourceTaskId, targetTaskId, type);
      if (edge) {
        set({ dependencies: [...get().dependencies, edge], error: null });
        void get().reloadIntelligence();
      } else {
        set({ error: 'Dependency rejected (cycle, duplicate or unknown task)' });
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  removeDependency: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.removeDependency(id);
      set({ dependencies: get().dependencies.filter((edge) => edge.id !== id) });
      void get().reloadIntelligence();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  createMilestone: async (input) => {
    const service = get().service;
    const projectId = get().activeProjectId;
    if (!service || projectId === null) return;
    try {
      const created = await service.createMilestone({ ...input, projectId });
      set({ milestones: [...get().milestones, created], error: null });
      await get().reloadRoadmap();
      void get().reloadIntelligence();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  reachMilestone: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      const reached = await service.reachMilestone(id);
      if (reached) {
        set({ milestones: get().milestones.map((milestone) => (milestone.id === reached.id ? reached : milestone)), error: null });
        await get().reloadRoadmap();
        void get().reloadIntelligence();
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  removeMilestone: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.removeMilestone(id);
      set({ milestones: get().milestones.filter((milestone) => milestone.id !== id) });
      await get().reloadRoadmap();
      void get().reloadIntelligence();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  createSprint: async (input) => {
    const service = get().service;
    const projectId = get().activeProjectId;
    if (!service || projectId === null) return;
    try {
      const created = await service.createSprint({ ...input, projectId });
      set({ sprints: [...get().sprints, created], error: null });
      await get().reloadRoadmap();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  startSprint: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      const started = await service.startSprint(id);
      if (started) {
        set({ sprints: get().sprints.map((sprint) => (sprint.id === started.id ? started : sprint)), error: null });
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  completeSprint: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      const completed = await service.completeSprint(id);
      if (completed) {
        set({ sprints: get().sprints.map((sprint) => (sprint.id === completed.id ? completed : sprint)), error: null });
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  assignAgent: async (taskId, agentId, instructions) => {
    const service = get().service;
    if (!service) return;
    try {
      const assignment = await service.assignAgent(taskId, agentId, instructions);
      if (assignment) {
        set({ assignments: [...get().assignments, assignment], error: null });
      } else {
        set({ error: 'Assignment rejected (unknown task or duplicate agent)' });
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  removeAssignment: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.removeAssignment(id);
      set({ assignments: get().assignments.filter((assignment) => assignment.id !== id) });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  setGranularity: async (granularity) => {
    set({ granularity });
    await get().reloadRoadmap();
  },

  recordDecision: async (decision, rationale) => {
    const service = get().service;
    const projectId = get().activeProjectId;
    if (!service || projectId === null) return;
    try {
      await service.recordDecision(projectId, decision, rationale);
      const memories = await service.projectMemories(projectId);
      set({ projectMemories: memories, error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  reloadBoard: async () => {
    const service = get().service;
    const projectId = get().activeProjectId;
    if (!service || projectId === null) return;
    try {
      const board = await service.board(projectId);
      set({ board });
    } catch {
      // Board reloads are derivable from the list; failures never surface.
    }
  },

  reloadRoadmap: async () => {
    const service = get().service;
    const projectId = get().activeProjectId;
    if (!service || projectId === null) return;
    try {
      const roadmap = await service.roadmap(projectId, get().granularity);
      set({ roadmap });
    } catch {
      // Roadmap reloads are derivable; failures never surface.
    }
  },

  reloadIntelligence: async () => {
    const service = get().service;
    const projectId = get().activeProjectId;
    if (!service || projectId === null) return;
    try {
      const [progress, health, risk] = await Promise.all([
        service.progress(projectId),
        service.health(projectId),
        service.risk(projectId),
      ]);
      set({ progress, health, risk });
    } catch {
      // Intelligence is telemetry; failures never surface.
    }
  },

  reset: () =>
    set({
      projects: [],
      loaded: false,
      error: null,
      service: null,
      activeProjectId: null,
      activeTaskId: null,
      tasks: [],
      milestones: [],
      sprints: [],
      dependencies: [],
      assignments: [],
      board: [],
      roadmap: null,
      granularity: 'MONTHLY',
      progress: null,
      health: null,
      risk: null,
      projectMemories: [],
      stats: null,
    }),

  /** Internal: refresh engine stats without disturbing the workspace. */
  reloadStats: async () => {
    const service = get().service;
    if (!service) return;
    try {
      set({ stats: await service.stats() });
    } catch {
      // Stats are telemetry; failures never surface.
    }
  },
}));
