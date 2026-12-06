/**
 * InMemoryProjectDataPort - the no-database fallback of the Project
 * Engine (the swap point's in-memory side, mirroring InMemoryNotesPort
 * and InMemoryMemoryDataPort). Projects live for the session when
 * persistence is unavailable; the engine never bricks.
 */
import type {
  AgentAssignment,
  CreateMilestoneInput,
  CreateProjectInput,
  CreateSprintInput,
  CreateTaskInput,
  ListProjectsFilter,
  ListTasksFilter,
  Milestone,
  Project,
  ProjectDataPort,
  Sprint,
  Task,
  TaskDependency,
  UpdateMilestoneInput,
  UpdateProjectInput,
  UpdateSprintInput,
  UpdateTaskInput,
} from '@titan/types';

export class InMemoryProjectDataPort implements ProjectDataPort {
  private readonly projects = new Map<string, Project>();
  private readonly tasks = new Map<string, Task>();
  private readonly dependencies = new Map<string, TaskDependency>();
  private readonly milestones = new Map<string, Milestone>();
  private readonly sprints = new Map<string, Sprint>();
  private readonly assignments = new Map<string, AgentAssignment>();

  // ---------------- projects ----------------

  async listProjects(filter: ListProjectsFilter = {}): Promise<readonly Project[]> {
    return [...this.projects.values()]
      .filter((project) => (filter.includeArchived ? true : project.deletedAt === null))
      .filter((project) => (filter.status ? project.status === filter.status : true))
      .filter((project) => (filter.category ? project.category === filter.category : true))
      .filter((project) => (filter.workspaceId ? project.workspaceId === filter.workspaceId : true))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, filter.limit ?? 500);
  }

  async getProject(id: string): Promise<Project | null> {
    return this.projects.get(id) ?? null;
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    const now = Date.now();
    const project: Project = {
      id: input.id,
      name: input.name,
      description: input.description ?? '',
      status: input.status ?? 'DRAFT',
      priority: input.priority ?? 'MEDIUM',
      category: input.category ?? 'SOFTWARE',
      owner: input.owner ?? '',
      workspaceId: input.workspaceId ?? '',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.projects.set(project.id, project);
    return project;
  }

  async updateProject(id: string, patch: UpdateProjectInput): Promise<Project | null> {
    const current = this.projects.get(id);
    if (!current) return null;
    const next: Project = { ...current, ...patch, updatedAt: Date.now() };
    this.projects.set(id, next);
    return next;
  }

  async removeProject(id: string): Promise<void> {
    const current = this.projects.get(id);
    if (current) {
      this.projects.set(id, { ...current, deletedAt: Date.now(), updatedAt: Date.now() });
    }
  }

  async restoreProject(id: string): Promise<Project | null> {
    const current = this.projects.get(id);
    if (!current) return null;
    const restored: Project = { ...current, deletedAt: null, updatedAt: Date.now() };
    this.projects.set(id, restored);
    return restored;
  }

  async searchProjects(query: string, limit = 50): Promise<readonly Project[]> {
    const needle = query.trim().toLowerCase();
    const live = await this.listProjects();
    if (needle.length === 0) return [];
    return live
      .filter(
        (project) =>
          project.name.toLowerCase().includes(needle) ||
          project.description.toLowerCase().includes(needle),
      )
      .slice(0, limit);
  }

  // ---------------- tasks ----------------

  async listTasks(filter: ListTasksFilter = {}): Promise<readonly Task[]> {
    return [...this.tasks.values()]
      .filter((task) => (filter.includeArchived ? true : task.deletedAt === null))
      .filter((task) => (filter.projectId ? task.projectId === filter.projectId : true))
      .filter((task) => (filter.status ? task.status === filter.status : true))
      .filter((task) => (filter.assignee ? task.assignee === filter.assignee : true))
      .filter((task) => (filter.sprintId ? task.sprintId === filter.sprintId : true))
      .filter((task) => (filter.milestoneId ? task.milestoneId === filter.milestoneId : true))
      .sort((a, b) => a.status.localeCompare(b.status) || a.position - b.position)
      .slice(0, filter.limit ?? 2000);
  }

  async getTask(id: string): Promise<Task | null> {
    return this.tasks.get(id) ?? null;
  }

  async createTask(input: CreateTaskInput): Promise<Task> {
    const now = Date.now();
    const column = await this.listTasks({ projectId: input.projectId, status: input.status ?? 'BACKLOG' });
    const position = column.reduce((max, task) => Math.max(max, task.position), 0) + 1;
    const task: Task = {
      id: input.id,
      projectId: input.projectId,
      title: input.title,
      description: input.description ?? '',
      status: input.status ?? 'BACKLOG',
      priority: input.priority ?? 'MEDIUM',
      type: input.type ?? 'FEATURE',
      assignee: input.assignee ?? '',
      estimate: input.estimate ?? null,
      dueDate: input.dueDate ?? null,
      sprintId: input.sprintId ?? null,
      milestoneId: input.milestoneId ?? null,
      position,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.tasks.set(task.id, task);
    return task;
  }

  async updateTask(id: string, patch: UpdateTaskInput): Promise<Task | null> {
    const current = this.tasks.get(id);
    if (!current) return null;
    let position = current.position;
    if (patch.status !== undefined && patch.status !== current.status) {
      const column = await this.listTasks({ projectId: current.projectId, status: patch.status });
      position =
        patch.position ?? column.reduce((max, task) => Math.max(max, task.position), 0) + 1;
    } else if (patch.position !== undefined) {
      position = patch.position;
    }
    const next: Task = { ...current, ...patch, position, updatedAt: Date.now() };
    this.tasks.set(id, next);
    return next;
  }

  async removeTask(id: string): Promise<void> {
    const current = this.tasks.get(id);
    if (current) {
      this.tasks.set(id, { ...current, deletedAt: Date.now(), updatedAt: Date.now() });
    }
  }

  async restoreTask(id: string): Promise<Task | null> {
    const current = this.tasks.get(id);
    if (!current) return null;
    const restored: Task = { ...current, deletedAt: null, updatedAt: Date.now() };
    this.tasks.set(id, restored);
    return restored;
  }

  async searchTasks(query: string, limit = 50): Promise<readonly Task[]> {
    const needle = query.trim().toLowerCase();
    const live = await this.listTasks();
    if (needle.length === 0) return [];
    return live
      .filter(
        (task) =>
          task.title.toLowerCase().includes(needle) ||
          task.description.toLowerCase().includes(needle),
      )
      .slice(0, limit);
  }

  // ---------------- dependencies ----------------

  async listDependencies(projectId: string): Promise<readonly TaskDependency[]> {
    const projectTasks = new Set(
      [...this.tasks.values()].filter((task) => task.projectId === projectId).map((task) => task.id),
    );
    return [...this.dependencies.values()]
      .filter((edge) => projectTasks.has(edge.sourceTaskId) || projectTasks.has(edge.targetTaskId))
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async addDependency(dependency: TaskDependency): Promise<TaskDependency> {
    if (dependency.sourceTaskId === dependency.targetTaskId) {
      throw new Error('a task cannot depend on itself');
    }
    const duplicate = [...this.dependencies.values()].some(
      (edge) =>
        edge.sourceTaskId === dependency.sourceTaskId &&
        edge.targetTaskId === dependency.targetTaskId &&
        edge.type === dependency.type,
    );
    if (duplicate) {
      throw new Error('dependency already exists');
    }
    this.dependencies.set(dependency.id, dependency);
    return dependency;
  }

  async removeDependency(id: string): Promise<void> {
    this.dependencies.delete(id);
  }

  // ---------------- milestones ----------------

  async listMilestones(projectId: string): Promise<readonly Milestone[]> {
    return [...this.milestones.values()]
      .filter((milestone) => milestone.projectId === projectId && milestone.deletedAt === null)
      .sort(
        (a, b) =>
          (a.targetDate ?? Number.MAX_SAFE_INTEGER) - (b.targetDate ?? Number.MAX_SAFE_INTEGER),
      );
  }

  async getMilestone(id: string): Promise<Milestone | null> {
    return this.milestones.get(id) ?? null;
  }

  async createMilestone(input: CreateMilestoneInput): Promise<Milestone> {
    const now = Date.now();
    const milestone: Milestone = {
      id: input.id,
      projectId: input.projectId,
      title: input.title,
      description: input.description ?? '',
      targetDate: input.targetDate ?? null,
      status: input.status ?? 'PLANNED',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.milestones.set(milestone.id, milestone);
    return milestone;
  }

  async updateMilestone(id: string, patch: UpdateMilestoneInput): Promise<Milestone | null> {
    const current = this.milestones.get(id);
    if (!current) return null;
    const next: Milestone = { ...current, ...patch, updatedAt: Date.now() };
    this.milestones.set(id, next);
    return next;
  }

  async removeMilestone(id: string): Promise<void> {
    const current = this.milestones.get(id);
    if (current) {
      this.milestones.set(id, { ...current, deletedAt: Date.now(), updatedAt: Date.now() });
    }
  }

  // ---------------- sprints ----------------

  async listSprints(projectId: string): Promise<readonly Sprint[]> {
    return [...this.sprints.values()]
      .filter((sprint) => sprint.projectId === projectId && sprint.deletedAt === null)
      .sort((a, b) => a.startDate - b.startDate);
  }

  async getSprint(id: string): Promise<Sprint | null> {
    return this.sprints.get(id) ?? null;
  }

  async createSprint(input: CreateSprintInput): Promise<Sprint> {
    if (input.endDate <= input.startDate) {
      throw new Error('sprint must end after it starts');
    }
    const now = Date.now();
    const sprint: Sprint = {
      id: input.id,
      projectId: input.projectId,
      name: input.name,
      startDate: input.startDate,
      endDate: input.endDate,
      status: input.status ?? 'PLANNED',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.sprints.set(sprint.id, sprint);
    return sprint;
  }

  async updateSprint(id: string, patch: UpdateSprintInput): Promise<Sprint | null> {
    const current = this.sprints.get(id);
    if (!current) return null;
    const next: Sprint = {
      ...current,
      ...patch,
      updatedAt: Date.now(),
    };
    if (next.endDate <= next.startDate) {
      throw new Error('sprint must end after it starts');
    }
    this.sprints.set(id, next);
    return next;
  }

  async removeSprint(id: string): Promise<void> {
    const current = this.sprints.get(id);
    if (current) {
      this.sprints.set(id, { ...current, deletedAt: Date.now(), updatedAt: Date.now() });
    }
  }

  // ---------------- agent assignments ----------------

  async listAssignments(taskId: string): Promise<readonly AgentAssignment[]> {
    return [...this.assignments.values()]
      .filter((assignment) => assignment.taskId === taskId)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async addAssignment(assignment: AgentAssignment): Promise<AgentAssignment> {
    const duplicate = [...this.assignments.values()].some(
      (entry) => entry.taskId === assignment.taskId && entry.agentId === assignment.agentId,
    );
    if (duplicate) {
      throw new Error('agent already assigned to this task');
    }
    this.assignments.set(assignment.id, assignment);
    return assignment;
  }

  async removeAssignment(id: string): Promise<void> {
    this.assignments.delete(id);
  }
}
