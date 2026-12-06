import type { EpochMs, TitanId } from './common';
import type {
  Insight,
  MemoryLink,
  MemoryRelationshipType,
  MemorySearchHit,
  MemoryType,
} from './memory';
import type { MonitoringSample, SystemHealth } from './monitoring';
import type { Project, ProjectStatus, Task, TaskPriority, TaskStatus } from './project';

/**
 * Agent System contracts (016-MVP-Implementation-Roadmap Phase 10:
 * Agent Registry, Supervisor, Task Router, Context Builder, Agent
 * Runtime; initial agents Research / Builder / Memory / Monitoring;
 * acceptance gate: Agent Delegation Works).
 *
 * The runtime is deterministic: every agent performs REAL actions
 * against TitanOS subsystems (memory engine, project engine, notes,
 * monitoring) through the AgentToolkitPort swap point - no simulated
 * or fabricated results. The AgentDataPort is the persistence boundary;
 * the shell service resolves it over the Phase 10 AgentRepository
 * (SQLite) or the in-memory port.
 */

/** Agent capability domains - one per initial agent (016 Phase 10). */
export type AgentCapability = 'RESEARCH' | 'BUILD' | 'MEMORY' | 'MONITORING';

/** Agent availability states surfaced by the registry. */
export type AgentStatus = 'AVAILABLE' | 'BUSY' | 'DISABLED';

/** Run lifecycle states. */
export type AgentRunStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED';

/** Delegation priority - mirrors the project priority ladder. */
export type AgentPriority = 'CRITICAL' | 'HIGH' | 'NORMAL' | 'LOW';

/** Runtime phases of a run (PLAN -> ACT -> OBSERVE -> REPORT). */
export type AgentStepKind = 'PLAN' | 'ACT' | 'OBSERVE' | 'REPORT';

/** Step outcomes. */
export type AgentStepStatus = 'COMPLETED' | 'FAILED';

/** Artifact kinds - one per initial agent domain. */
export type AgentArtifactKind =
  | 'RESEARCH_SUMMARY'
  | 'TASK_OUTCOME'
  | 'MEMORY_SNAPSHOT'
  | 'HEALTH_REPORT';

/** One registered agent definition (the Agent Registry record). */
export interface AgentDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly capabilities: readonly AgentCapability[];
  /** Deterministic planner identity (the model slot of the registry). */
  readonly model: string;
  readonly systemPrompt: string;
  readonly maxConcurrentRuns: number;
  readonly enabled: boolean;
  readonly version: string;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/**
 * A delegation goal: what the user asked an agent to achieve. The
 * objective string is the only required input; refs narrow the context.
 */
export interface AgentGoal {
  readonly id: TitanId;
  readonly objective: string;
  readonly priority: AgentPriority;
  /** Explicit agent id; when absent the Task Router decides. */
  readonly agentId?: string;
  readonly projectId?: TitanId | null;
  readonly taskId?: TitanId | null;
  readonly createdAt: EpochMs;
}

/** One recorded runtime phase of a run. */
export interface AgentStep {
  readonly id: TitanId;
  readonly runId: TitanId;
  readonly seq: number;
  readonly kind: AgentStepKind;
  readonly title: string;
  readonly detail: string;
  readonly status: AgentStepStatus;
  readonly startedAt: EpochMs;
  readonly completedAt: EpochMs;
}

/** A durable output produced by a run, persisted with it. */
export interface AgentArtifact {
  readonly id: TitanId;
  readonly runId: TitanId;
  readonly kind: AgentArtifactKind;
  readonly title: string;
  /** JSON payload typed by kind; the app renders it per kind. */
  readonly content: string;
  readonly createdAt: EpochMs;
}

/** One agent run (goal + assignment + lifecycle + outcome). */
export interface AgentRun {
  readonly id: TitanId;
  readonly agentId: string;
  readonly goalId: TitanId;
  readonly objective: string;
  readonly status: AgentRunStatus;
  readonly priority: AgentPriority;
  /** Human-readable digest of the assembled context bundle. */
  readonly contextSummary: string;
  readonly resultSummary: string;
  readonly error: string | null;
  readonly startedAt: EpochMs | null;
  readonly completedAt: EpochMs | null;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** Live registry + queue snapshot for one agent. */
export interface AgentSnapshot {
  readonly agent: AgentDefinition;
  readonly status: AgentStatus;
  readonly activeRuns: number;
  readonly queuedRuns: number;
  readonly completedRuns: number;
  readonly failedRuns: number;
}

/** Context Builder output: what the agent sees when it starts. */
export interface AgentContextBundle {
  readonly goalId: TitanId;
  readonly objective: string;
  readonly memories: readonly {
    readonly id: TitanId;
    readonly title: string;
    readonly type: MemoryType;
    readonly score: number;
  }[];
  readonly notes: readonly { readonly id: TitanId; readonly title: string }[];
  readonly tasks: readonly {
    readonly id: TitanId;
    readonly projectId: TitanId;
    readonly title: string;
    readonly status: TaskStatus;
  }[];
  readonly projects: readonly { readonly id: TitanId; readonly name: string; readonly status: ProjectStatus }[];
  /** Health digest line (e.g. "score 86 GOOD"), or null without the platform. */
  readonly health: string | null;
  readonly builtAt: EpochMs;
}

/** Router decision returned to the supervisor. */
export interface RoutingDecision {
  readonly agentId: string;
  readonly reason: string;
}

/** Filters over the run collection. */
export interface ListAgentRunsFilter {
  readonly agentId?: string;
  readonly status?: AgentRunStatus;
  readonly limit?: number;
}

/** Supervisor stats surfaced to observability. */
export interface AgentSystemStats {
  readonly agents: number;
  readonly enabledAgents: number;
  readonly activeRuns: number;
  readonly queuedRuns: number;
  readonly totalRuns: number;
  readonly succeededRuns: number;
  readonly failedRuns: number;
  readonly cancelledRuns: number;
  readonly artifacts: number;
}

/**
 * AgentToolkitPort - the actions an agent may perform (the runtime's
 * only way to touch the platform). The shell service implements it
 * over the live services: memory, projects, notes, monitoring. This
 * keeps core free of service imports and makes every delegated action
 * a real, inspectable platform mutation.
 */
export interface AgentToolkitPort {
  // Research actions
  searchMemories(query: string, limit?: number): Promise<readonly MemorySearchHit[]>;
  searchNotes(query: string, limit?: number): Promise<readonly { id: TitanId; title: string }[]>;
  searchTasks(query: string, limit?: number): Promise<readonly Task[]>;
  listProjects(limit?: number): Promise<readonly Project[]>;
  // Build actions
  createProject(input: { name: string; description?: string }): Promise<Project | null>;
  createTask(input: {
    projectId: TitanId;
    title: string;
    description?: string;
    priority?: TaskPriority;
  }): Promise<Task | null>;
  getTask(taskId: TitanId): Promise<Task | null>;
  moveTask(taskId: TitanId, status: TaskStatus): Promise<Task | null>;
  // Memory actions
  captureMemory(input: {
    title: string;
    content: string;
    type?: MemoryType;
    tags?: readonly string[];
  }): Promise<{ id: TitanId } | null>;
  linkMemories(
    sourceId: TitanId,
    targetId: TitanId,
    type: MemoryRelationshipType,
  ): Promise<MemoryLink | null>;
  reflect(): Promise<readonly Insight[]>;
  // Monitoring actions
  healthSnapshot(): Promise<SystemHealth | null>;
  monitoringHistory(limit?: number): Promise<readonly MonitoringSample[]>;
}

/** Inputs generated by the shell (ids + timestamps). */
export interface CreateAgentRunInput {
  readonly id: TitanId;
  readonly agentId: string;
  readonly goalId: TitanId;
  readonly objective: string;
  readonly priority: AgentPriority;
  readonly contextSummary: string;
}

/** Run patch (supervisor lifecycle updates). */
export interface UpdateAgentRunInput {
  readonly status?: AgentRunStatus;
  readonly resultSummary?: string;
  readonly error?: string | null;
  readonly startedAt?: EpochMs | null;
  readonly completedAt?: EpochMs | null;
}

/**
 * AgentDataPort - the storage boundary of the Agent System (the swap
 * point, mirroring MemoryDataPort / ProjectDataPort). The shell
 * service resolves a SQLite adapter over the Phase 10 AgentRepository
 * when the database is available and the in-memory port otherwise.
 */
export interface AgentDataPort {
  listAgents(): Promise<readonly AgentDefinition[]>;
  getAgent(id: string): Promise<AgentDefinition | null>;
  saveAgent(agent: AgentDefinition): Promise<AgentDefinition>;
  removeAgent(id: string): Promise<void>;

  createRun(run: CreateAgentRunInput): Promise<AgentRun>;
  updateRun(id: TitanId, patch: UpdateAgentRunInput): Promise<AgentRun | null>;
  getRun(id: TitanId): Promise<AgentRun | null>;
  listRuns(filter?: ListAgentRunsFilter): Promise<readonly AgentRun[]>;

  addStep(step: AgentStep): Promise<AgentStep>;
  listSteps(runId: TitanId): Promise<readonly AgentStep[]>;

  addArtifact(artifact: AgentArtifact): Promise<AgentArtifact>;
  listArtifacts(runId: TitanId): Promise<readonly AgentArtifact[]>;
  countArtifacts(): Promise<number>;
}
