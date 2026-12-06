import type { EpochMs, TitanId } from './common';

/**
 * Project & Work Management Engine contracts (012-Project-and-Work-
 * Management-Engine-Spec; 016 Phase 9: Projects, Tasks, Milestones,
 * Kanban, Roadmap, Dependencies). The ProjectDataPort at the bottom is
 * the storage swap point the shell service resolves over the Phase 9
 * repositories (SQLite) or the in-memory port.
 */

/** Project lifecycle states (012 section 7). */
export type ProjectStatus =
  | 'DRAFT'
  | 'PLANNED'
  | 'ACTIVE'
  | 'BLOCKED'
  | 'PAUSED'
  | 'COMPLETED'
  | 'ARCHIVED';

/** Project priority levels (012 section 8). */
export type ProjectPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

/** Project categories (012 section 9). */
export type ProjectCategory =
  | 'SOFTWARE'
  | 'RESEARCH'
  | 'BUSINESS'
  | 'PERSONAL'
  | 'KNOWLEDGE'
  | 'OPERATIONS'
  | 'INFRASTRUCTURE';

/** Task workflow states (012 section 11); Kanban renders them as columns. */
export type TaskStatus =
  | 'BACKLOG'
  | 'READY'
  | 'IN_PROGRESS'
  | 'BLOCKED'
  | 'REVIEW'
  | 'TESTING'
  | 'DONE'
  | 'ARCHIVED';

/** Task priorities (012 section 12). */
export type TaskPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'TRIVIAL';

/** Task types (012 section 13). */
export type TaskType =
  | 'FEATURE'
  | 'BUG'
  | 'RESEARCH'
  | 'IMPROVEMENT'
  | 'DOCUMENTATION'
  | 'REFACTOR'
  | 'TESTING'
  | 'INFRASTRUCTURE';

/** Dependency relationship types (012 section 14). */
export type TaskDependencyType =
  | 'BLOCKS'
  | 'REQUIRES'
  | 'RELATED'
  | 'DUPLICATES'
  | 'SUBTASK_OF';

/** Milestone states. */
export type MilestoneStatus = 'PLANNED' | 'IN_PROGRESS' | 'REACHED';

/** Sprint states (012 section 18). */
export type SprintStatus = 'PLANNED' | 'ACTIVE' | 'COMPLETED';

/** Project object (012 section 6 + sections 7-9 enums). */
export interface Project {
  readonly id: TitanId;
  readonly name: string;
  readonly description: string;
  readonly status: ProjectStatus;
  readonly priority: ProjectPriority;
  readonly category: ProjectCategory;
  readonly owner: string;
  readonly workspaceId: string;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
  readonly deletedAt: EpochMs | null;
}

/** Task object (012 section 10 + sections 11-13 enums). */
export interface Task {
  readonly id: TitanId;
  readonly projectId: TitanId;
  readonly title: string;
  readonly description: string;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly type: TaskType;
  readonly assignee: string;
  /** Estimated effort in hours (012 section 10 estimate). */
  readonly estimate: number | null;
  readonly dueDate: EpochMs | null;
  readonly sprintId: TitanId | null;
  readonly milestoneId: TitanId | null;
  /** Kanban ordering inside the status column (012 section 19). */
  readonly position: number;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
  readonly deletedAt: EpochMs | null;
}

/** Dependency edge (012 section 15). */
export interface TaskDependency {
  readonly id: TitanId;
  readonly sourceTaskId: TitanId;
  readonly targetTaskId: TitanId;
  readonly type: TaskDependencyType;
  readonly createdAt: EpochMs;
}

/** Milestone object (012 section 16). */
export interface Milestone {
  readonly id: TitanId;
  readonly projectId: TitanId;
  readonly title: string;
  readonly description: string;
  readonly targetDate: EpochMs | null;
  readonly status: MilestoneStatus;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
  readonly deletedAt: EpochMs | null;
}

/** Sprint object (012 section 18). */
export interface Sprint {
  readonly id: TitanId;
  readonly projectId: TitanId;
  readonly name: string;
  readonly startDate: EpochMs;
  readonly endDate: EpochMs;
  readonly status: SprintStatus;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
  readonly deletedAt: EpochMs | null;
}

/** Agent assignment (012 sections 22-23). */
export interface AgentAssignment {
  readonly id: TitanId;
  readonly taskId: TitanId;
  readonly agentId: string;
  readonly instructions: string;
  readonly createdAt: EpochMs;
}

/** Decision record (012 section 26); persisted as a DECISION memory. */
export interface ProjectDecision {
  readonly id: TitanId;
  readonly projectId: TitanId;
  readonly decision: string;
  readonly rationale: string;
  readonly alternatives: readonly string[];
  readonly outcome: string;
  readonly createdAt: EpochMs;
}

/** Progress computation inputs/outputs (012 section 27). */
export interface ProjectProgress {
  readonly projectId: TitanId;
  readonly totalTasks: number;
  readonly doneTasks: number;
  readonly taskCompletion: number;
  readonly totalMilestones: number;
  readonly reachedMilestones: number;
  readonly milestoneCompletion: number;
  /** Overall 0-100 blend: tasks 70%, milestones 30% (012 section 27). */
  readonly completion: number;
}

/** One risk engine finding (012 section 28). */
export interface RiskFinding {
  readonly kind:
    | 'MISSED_DEADLINE'
    | 'BLOCKED_TASK'
    | 'STALLED_PROJECT'
    | 'DEPENDENCY_BOTTLENECK';
  readonly detail: string;
  /** Task / milestone ids the finding refers to. */
  readonly refs: readonly TitanId[];
}

/** Risk report (012 section 28): score 0-100 plus findings. */
export interface RiskReport {
  readonly projectId: TitanId;
  readonly score: number;
  readonly findings: readonly RiskFinding[];
}

/** Project health (012 section 37): 0-100 score with a category. */
export interface ProjectHealthReport {
  readonly projectId: TitanId;
  readonly score: number;
  readonly category: 'HEALTHY' | 'WATCH' | 'AT_RISK' | 'CRITICAL';
  /** Factor contributions feeding the score (012 section 37). */
  readonly factors: {
    readonly completionRate: number;
    readonly blockedWork: number;
    readonly riskScore: number;
    readonly missedDeadlines: number;
  };
}

/** Kanban board column (012 section 19: drag/drop capable columns). */
export interface BoardColumn {
  readonly status: TaskStatus;
  readonly title: string;
  readonly tasks: readonly Task[];
}

/** Roadmap granularity views (012 section 17). */
export type RoadmapGranularity = 'QUARTERLY' | 'MONTHLY' | 'WEEKLY';

/** One roadmap swimlane bucket (a quarter, month or week). */
export interface RoadmapGroup {
  readonly key: string;
  readonly label: string;
  readonly startDate: EpochMs;
  readonly endDate: EpochMs;
  readonly milestones: readonly Milestone[];
  readonly sprints: readonly Sprint[];
  readonly tasks: readonly Task[];
}

/** Roadmap timeline (012 section 17): ordered groups spanning the data. */
export interface Roadmap {
  readonly projectId: TitanId;
  readonly granularity: RoadmapGranularity;
  readonly groups: readonly RoadmapGroup[];
}

/** Sprint analytics (012 section 18): velocity, burndown, throughput. */
export interface SprintAnalytics {
  readonly sprintId: TitanId;
  readonly totalTasks: number;
  readonly doneTasks: number;
  readonly completionRate: number;
  /** Completed tasks per day of the sprint window (velocity). */
  readonly velocity: number;
  /** Remaining-work series, one point per sprint day (burndown). */
  readonly burndown: readonly number[];
  readonly throughput: number;
}

/** Project engine stats surfaced to observability (012 section 30). */
export interface ProjectEngineStats {
  readonly totalProjects: number;
  readonly activeProjects: number;
  readonly totalTasks: number;
  readonly doneTasks: number;
  readonly blockedTasks: number;
  readonly totalMilestones: number;
  readonly reachedMilestones: number;
  readonly totalSprints: number;
  readonly activeSprints: number;
  readonly dependencies: number;
  readonly agentAssignments: number;
}

/** Project create input (id + timestamps generated by the shell). */
export interface CreateProjectInput {
  readonly id: TitanId;
  readonly name: string;
  readonly description?: string;
  readonly status?: ProjectStatus;
  readonly priority?: ProjectPriority;
  readonly category?: ProjectCategory;
  readonly owner?: string;
  readonly workspaceId?: string;
}

/** Project patch (012 section: Project CRUD operational). */
export interface UpdateProjectInput {
  readonly name?: string;
  readonly description?: string;
  readonly status?: ProjectStatus;
  readonly priority?: ProjectPriority;
  readonly category?: ProjectCategory;
  readonly owner?: string;
  readonly workspaceId?: string;
  readonly deletedAt?: EpochMs | null;
}

/** Task create input. */
export interface CreateTaskInput {
  readonly id: TitanId;
  readonly projectId: TitanId;
  readonly title: string;
  readonly description?: string;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly type?: TaskType;
  readonly assignee?: string;
  readonly estimate?: number | null;
  readonly dueDate?: EpochMs | null;
  readonly sprintId?: TitanId | null;
  readonly milestoneId?: TitanId | null;
}

/** Task patch; status changes flow through the Kanban workflow. */
export interface UpdateTaskInput {
  readonly title?: string;
  readonly description?: string;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly type?: TaskType;
  readonly assignee?: string;
  readonly estimate?: number | null;
  readonly dueDate?: EpochMs | null;
  readonly sprintId?: TitanId | null;
  readonly milestoneId?: TitanId | null;
  readonly position?: number;
  readonly deletedAt?: EpochMs | null;
}

/** Milestone create input. */
export interface CreateMilestoneInput {
  readonly id: TitanId;
  readonly projectId: TitanId;
  readonly title: string;
  readonly description?: string;
  readonly targetDate?: EpochMs | null;
  readonly status?: MilestoneStatus;
}

/** Milestone patch. */
export interface UpdateMilestoneInput {
  readonly title?: string;
  readonly description?: string;
  readonly targetDate?: EpochMs | null;
  readonly status?: MilestoneStatus;
  readonly deletedAt?: EpochMs | null;
}

/** Sprint create input. */
export interface CreateSprintInput {
  readonly id: TitanId;
  readonly projectId: TitanId;
  readonly name: string;
  readonly startDate: EpochMs;
  readonly endDate: EpochMs;
  readonly status?: SprintStatus;
}

/** Sprint patch. */
export interface UpdateSprintInput {
  readonly name?: string;
  readonly startDate?: EpochMs;
  readonly endDate?: EpochMs;
  readonly status?: SprintStatus;
  readonly deletedAt?: EpochMs | null;
}

/** List filters over the task collection. */
export interface ListTasksFilter {
  readonly projectId?: TitanId;
  readonly status?: TaskStatus;
  readonly assignee?: string;
  readonly sprintId?: TitanId;
  readonly milestoneId?: TitanId;
  readonly includeArchived?: boolean;
  readonly limit?: number;
}

/** List filters over the project collection. */
export interface ListProjectsFilter {
  readonly status?: ProjectStatus;
  readonly category?: ProjectCategory;
  readonly workspaceId?: string;
  readonly includeArchived?: boolean;
  readonly limit?: number;
}

/**
 * ProjectDataPort - the storage boundary of the Project Engine (the
 * swap point, mirroring NotesPort / MemoryDataPort). The shell service
 * resolves a SQLite adapter over the Phase 9 repositories when the
 * database is available and the in-memory port otherwise.
 */
export interface ProjectDataPort {
  listProjects(filter?: ListProjectsFilter): Promise<readonly Project[]>;
  getProject(id: TitanId): Promise<Project | null>;
  createProject(input: CreateProjectInput): Promise<Project>;
  updateProject(id: TitanId, patch: UpdateProjectInput): Promise<Project | null>;
  removeProject(id: TitanId): Promise<void>;
  restoreProject(id: TitanId): Promise<Project | null>;
  searchProjects(query: string, limit?: number): Promise<readonly Project[]>;

  listTasks(filter?: ListTasksFilter): Promise<readonly Task[]>;
  getTask(id: TitanId): Promise<Task | null>;
  createTask(input: CreateTaskInput): Promise<Task>;
  updateTask(id: TitanId, patch: UpdateTaskInput): Promise<Task | null>;
  removeTask(id: TitanId): Promise<void>;
  restoreTask(id: TitanId): Promise<Task | null>;
  searchTasks(query: string, limit?: number): Promise<readonly Task[]>;

  listDependencies(projectId: TitanId): Promise<readonly TaskDependency[]>;
  addDependency(dependency: TaskDependency): Promise<TaskDependency>;
  removeDependency(id: TitanId): Promise<void>;

  listMilestones(projectId: TitanId): Promise<readonly Milestone[]>;
  getMilestone(id: TitanId): Promise<Milestone | null>;
  createMilestone(input: CreateMilestoneInput): Promise<Milestone>;
  updateMilestone(id: TitanId, patch: UpdateMilestoneInput): Promise<Milestone | null>;
  removeMilestone(id: TitanId): Promise<void>;

  listSprints(projectId: TitanId): Promise<readonly Sprint[]>;
  getSprint(id: TitanId): Promise<Sprint | null>;
  createSprint(input: CreateSprintInput): Promise<Sprint>;
  updateSprint(id: TitanId, patch: UpdateSprintInput): Promise<Sprint | null>;
  removeSprint(id: TitanId): Promise<void>;

  listAssignments(taskId: TitanId): Promise<readonly AgentAssignment[]>;
  addAssignment(assignment: AgentAssignment): Promise<AgentAssignment>;
  removeAssignment(id: TitanId): Promise<void>;
}
