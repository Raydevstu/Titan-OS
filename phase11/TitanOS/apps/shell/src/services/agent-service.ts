/**
 * agent-service - the Agent System's persistence, delegation and event
 * surface (016-MVP-Implementation-Roadmap Phase 10: Agent Registry,
 * Supervisor, Task Router, Context Builder, Agent Runtime; initial
 * agents Research / Builder / Memory / Monitoring; gate: Agent
 * Delegation Works).
 *
 * App -> Service -> Repository -> Database (007 section 2): the Agents
 * view and store never touch storage directly; this service owns the
 * AgentDataPort swap point - SqliteAgentPort over the Phase 10
 * AgentRepository when the database is available, InMemoryAgentDataPort
 * otherwise, so a persistence failure degrades to in-session agents
 * without bricking the shell. The AgentToolkitPort wires every agent
 * action to the LIVE platform services (memory engine, project engine,
 * notes, monitoring) - delegated runs perform real work, never
 * simulated output. Supervisor transitions publish the Phase 10 event
 * catalog on the shared bus.
 */
import type {
  AgentArtifact,
  AgentDataPort,
  AgentDefinition,
  AgentGoal,
  AgentRun,
  AgentRunStatus,
  AgentSnapshot,
  AgentStep,
  AgentSystemStats,
  AgentToolkitPort,
  CreateAgentRunInput,
  Insight,
  ListAgentRunsFilter,
  MemoryLink,
  MemoryRelationshipType,
  MemorySearchHit,
  MemoryType,
  MonitoringSample,
  Project,
  SystemHealth,
  Task,
  TaskPriority,
  TaskStatus,
  TitanId,
  UpdateAgentRunInput,
} from '@titan/types';
import { getEventBus } from '@titan/core-event-bus';
import {
  AgentRegistry,
  AgentRuntime,
  AgentSupervisor,
  ContextBuilder,
  InMemoryAgentDataPort,
  TaskRouter,
  builtInAgents,
  builtInExecutions,
  type AgentExecution,
  type ContextSources,
  type DelegateOutcome,
  type SupervisorEvent,
} from '@titan/core-agent-system';
import type { AgentRepository } from '@titan/infrastructure-database';
import { createTitanId } from '@titan/state';
import { getLogger } from '@titan/logging';
import { getShellDatabase } from './database-service';
import { getMemoryService } from './memory-service';
import { getProjectService } from './project-service';
import { getNotesService } from './notes-service';
import { getMonitoringEngine } from './monitoring-service';
import { useAgentStore } from '../stores/agent-store';
import { useMemoryStore } from '../stores/memory-store';
import { useProjectStore } from '../stores/project-store';

const log = getLogger('agent-service');

/**
 * Storage boundary adapter over the Phase 10 AgentRepository
 * (SQLite): registry upserts, run lifecycle updates, append-only
 * steps and per-run artifacts.
 */
class SqliteAgentPort implements AgentDataPort {
  constructor(private readonly repository: AgentRepository) {}

  async listAgents(): Promise<readonly AgentDefinition[]> {
    return this.repository.listAgents();
  }

  async getAgent(id: string): Promise<AgentDefinition | null> {
    return this.repository.getAgent(id);
  }

  async saveAgent(agent: AgentDefinition): Promise<AgentDefinition> {
    return this.repository.saveAgent(agent);
  }

  async removeAgent(id: string): Promise<void> {
    return this.repository.removeAgent(id);
  }

  async createRun(run: CreateAgentRunInput): Promise<AgentRun> {
    return this.repository.createRun(run);
  }

  async updateRun(id: TitanId, patch: UpdateAgentRunInput): Promise<AgentRun | null> {
    return this.repository.updateRun(id, patch);
  }

  async getRun(id: TitanId): Promise<AgentRun | null> {
    return this.repository.getRun(id);
  }

  async listRuns(filter?: ListAgentRunsFilter): Promise<readonly AgentRun[]> {
    return this.repository.listRuns(filter);
  }

  async addStep(step: AgentStep): Promise<AgentStep> {
    return this.repository.addStep(step);
  }

  async listSteps(runId: TitanId): Promise<readonly AgentStep[]> {
    return this.repository.listSteps(runId);
  }

  async addArtifact(artifact: AgentArtifact): Promise<AgentArtifact> {
    return this.repository.addArtifact(artifact);
  }

  async listArtifacts(runId: TitanId): Promise<readonly AgentArtifact[]> {
    return this.repository.listArtifacts(runId);
  }

  async countArtifacts(): Promise<number> {
    return this.repository.countArtifacts();
  }
}

/** Keep the Projects app in sync after agent-created work lands. */
function refreshProjectStore(): void {
  const service = getProjectService();
  if (service) void useProjectStore.getState().refresh(service);
}

/** Keep the Memory app in sync after agent captures / links land. */
function refreshMemoryStore(): void {
  const service = getMemoryService();
  if (service) void useMemoryStore.getState().refresh(service);
}

/**
 * The toolkit: every agent action resolves against the LIVE platform
 * services. Actions that need a platform which has not booted resolve
 * to null / empty instead of throwing, so a delegation degrades
 * honestly (the agent records what it really found). Successful
 * mutations refresh the matching store so the apps reflect agent work
 * immediately.
 */
class LiveToolkit implements AgentToolkitPort, ContextSources {
  async searchMemories(query: string, limit = 5): Promise<readonly MemorySearchHit[]> {
    const service = getMemoryService();
    if (!service || query.length === 0) return [];
    try {
      return await service.searchMemories(query, 'SEMANTIC', limit);
    } catch {
      return [];
    }
  }

  async searchNotes(query: string, limit = 5): Promise<readonly { id: TitanId; title: string }[]> {
    const service = getNotesService();
    if (!service || query.length === 0) return [];
    try {
      const notes = await service.searchNotes(query);
      return notes.slice(0, limit).map((note) => ({ id: note.id, title: note.title }));
    } catch {
      return [];
    }
  }

  async searchTasks(query: string, limit = 5): Promise<readonly Task[]> {
    const service = getProjectService();
    if (!service || query.length === 0) return [];
    try {
      return (await service.searchTasks(query)).slice(0, limit);
    } catch {
      return [];
    }
  }

  async listProjects(limit = 5): Promise<readonly Project[]> {
    const service = getProjectService();
    if (!service) return [];
    try {
      return (await service.listProjects()).slice(0, limit);
    } catch {
      return [];
    }
  }

  async getProject(projectId: TitanId): Promise<{ id: TitanId; name: string; status: string } | null> {
    const service = getProjectService();
    if (!service) return null;
    try {
      const project = await service.getProject(projectId);
      return project ? { id: project.id, name: project.name, status: project.status } : null;
    } catch {
      return null;
    }
  }

  async createProject(input: { name: string; description?: string }): Promise<Project | null> {
    const service = getProjectService();
    if (!service) return null;
    try {
      const project = await service.createProject(input);
      refreshProjectStore();
      return project;
    } catch {
      return null;
    }
  }

  async createTask(input: {
    projectId: TitanId;
    title: string;
    description?: string;
    priority?: TaskPriority;
  }): Promise<Task | null> {
    const service = getProjectService();
    if (!service) return null;
    try {
      const task = await service.createTask(input);
      refreshProjectStore();
      return task;
    } catch {
      return null;
    }
  }

  async getTask(taskId: TitanId): Promise<Task | null> {
    const service = getProjectService();
    if (!service) return null;
    try {
      return await service.getTask(taskId);
    } catch {
      return null;
    }
  }

  async moveTask(taskId: TitanId, status: TaskStatus): Promise<Task | null> {
    const service = getProjectService();
    if (!service) return null;
    try {
      const moved = await service.moveTask(taskId, status);
      refreshProjectStore();
      return moved;
    } catch {
      return null;
    }
  }

  async captureMemory(input: {
    title: string;
    content: string;
    type?: MemoryType;
    tags?: readonly string[];
  }): Promise<{ id: TitanId } | null> {
    const service = getMemoryService();
    if (!service) return null;
    try {
      const memory = await service.createMemory(input);
      refreshMemoryStore();
      return { id: memory.id };
    } catch {
      return null;
    }
  }

  async linkMemories(
    sourceId: TitanId,
    targetId: TitanId,
    type: MemoryRelationshipType,
  ): Promise<MemoryLink | null> {
    const service = getMemoryService();
    if (!service) return null;
    try {
      const link = await service.linkMemories(sourceId, targetId, type);
      if (link) refreshMemoryStore();
      return link;
    } catch {
      return null;
    }
  }

  async reflect(): Promise<readonly Insight[]> {
    const service = getMemoryService();
    if (!service) return [];
    try {
      const insights = await service.runReflection();
      refreshMemoryStore();
      return insights;
    } catch {
      return [];
    }
  }

  async healthSnapshot(): Promise<SystemHealth | null> {
    const engine = getMonitoringEngine();
    return engine ? engine.currentHealth() : null;
  }

  async monitoringHistory(limit = 10): Promise<readonly MonitoringSample[]> {
    const engine = getMonitoringEngine();
    return engine ? engine.history(limit) : [];
  }
}

export interface AgentServiceRuntime {
  readonly registry: AgentRegistry;
  readonly supervisor: AgentSupervisor;
  readonly toolkit: AgentToolkitPort & ContextSources;
  readonly persisted: boolean;
  /** The seeded built-in agents (persisted at boot). */
  listAgents(): Promise<readonly AgentDefinition[]>;
  getAgent(id: string): Promise<AgentDefinition | null>;
  /** Toggle availability; persists through the AgentDataPort. */
  setEnabled(id: string, enabled: boolean): Promise<AgentDefinition | null>;
  /**
   * Register an agent package installed from the marketplace (016
   * Phase 11 / 014 section 28): registers the definition, binds its
   * execution script and persists it. Idempotent per id.
   */
  registerAgent(
    definition: AgentDefinition,
    execution: AgentExecution,
  ): Promise<AgentDefinition | null>;
  /** Unregister a marketplace agent package (uninstall path). */
  unregisterAgent(id: string): Promise<void>;
  /** Delegate a goal (the gate: Agent Delegation Works). */
  delegate(objective: string, options?: {
    priority?: AgentGoal['priority'];
    agentId?: string;
    projectId?: TitanId | null;
  }): Promise<DelegateOutcome>;
  cancel(runId: TitanId): Promise<boolean>;
  listRuns(filter?: { agentId?: string; status?: AgentRunStatus; limit?: number }): Promise<readonly AgentRun[]>;
  getRun(runId: TitanId): Promise<AgentRun | null>;
  listSteps(runId: TitanId): Promise<readonly AgentStep[]>;
  listArtifacts(runId: TitanId): Promise<readonly AgentArtifact[]>;
  snapshots(): Promise<readonly AgentSnapshot[]>;
  stats(): Promise<AgentSystemStats>;
  /** Subscribe to supervisor transitions (the store refreshes from them). */
  subscribe(listener: (event: SupervisorEvent) => void): () => void;
}

let service: AgentServiceRuntime | null = null;
let servicePromise: Promise<AgentServiceRuntime> | null = null;

/**
 * Initialize the agent platform (boot stage, 008 section 3). Resolves
 * the AgentDataPort over the Phase 10 repository, seeds the registry
 * with the four 016 initial agents (persisted; user toggles survive
 * restarts), wires the supervisor event catalog onto the shared bus
 * and restores the run history into the store. Idempotent.
 */
export async function initAgentService(): Promise<AgentServiceRuntime> {
  if (service) return service;
  if (servicePromise) return servicePromise;
  servicePromise = (async () => {
    const database = await getShellDatabase();
    const data: AgentDataPort = database
      ? new SqliteAgentPort(database.agents)
      : new InMemoryAgentDataPort();

    const registry = new AgentRegistry();
    const now = Date.now();
    for (const definition of builtInAgents(now)) {
      // A persisted row carries the user's enable/disable toggle.
      const persisted = await data.getAgent(definition.id).catch(() => null);
      registry.register(
        persisted ? { ...definition, enabled: persisted.enabled } : definition,
      );
      await data.saveAgent(registry.get(definition.id)!).catch(() => undefined);
    }

    const runtime = new AgentRuntime({
      stepDelayMs: 120,
      idFactory: { stepId: () => createTitanId('agent-step'), artifactId: () => createTitanId('agent-artifact') },
    });
    for (const [agentId, execution] of Object.entries(builtInExecutions())) {
      runtime.registerExecutor(agentId, execution);
    }

    const contextBuilder = new ContextBuilder();
    const supervisor = new AgentSupervisor({
      registry,
      router: new TaskRouter(registry),
      runtime,
      contextBuilder,
      data,
      idFactory: { goalId: () => createTitanId('agent-goal'), runId: () => createTitanId('agent-run') },
      maxConcurrentRuns: 4,
      runTimeoutMs: 120_000,
    });

    const toolkit = new LiveToolkit();

    // Supervisor transitions flow onto the shared bus (005 catalog).
    supervisor.subscribe((event) => {
      publishSupervisorEvent(event);
      useAgentStore.getState().handleSupervisorEvent(event);
    });

    const runtimeApi: AgentServiceRuntime = {
      registry,
      supervisor,
      toolkit,
      persisted: database !== null,
      listAgents: () => data.listAgents(),
      getAgent: (id) => data.getAgent(id),
      setEnabled: async (id, enabled) => {
        const toggled = registry.setEnabled(id, enabled);
        if (!toggled) return null;
        await data.saveAgent(toggled).catch(() => undefined);
        return toggled;
      },
      registerAgent: async (definition, execution) => {
        registry.register(definition);
        runtime.registerExecutor(definition.id, execution);
        await data.saveAgent(definition).catch(() => undefined);
        void useAgentStore.getState().refresh(runtimeApi);
        return registry.get(definition.id) ?? null;
      },
      unregisterAgent: async (id) => {
        registry.unregister(id);
        await data.removeAgent(id).catch(() => undefined);
        void useAgentStore.getState().refresh(runtimeApi);
      },
      delegate: (objective, options) =>
        supervisor.delegate(objective, {
          toolkit,
          ...(options?.priority !== undefined ? { priority: options.priority } : {}),
          ...(options?.agentId !== undefined ? { agentId: options.agentId } : {}),
          ...(options?.projectId !== undefined && options.projectId !== null
            ? { projectId: options.projectId }
            : {}),
        }),
      cancel: (runId) => supervisor.cancel(runId),
      listRuns: (filter) => data.listRuns(filter),
      getRun: (runId) => data.getRun(runId),
      listSteps: (runId) => data.listSteps(runId),
      listArtifacts: (runId) => data.listArtifacts(runId),
      snapshots: () => supervisor.snapshots(),
      stats: () => supervisor.stats(),
      subscribe: (listener) => supervisor.subscribe(listener),
    };

    service = runtimeApi;
    await useAgentStore.getState().refresh(runtimeApi);
    log.info('agent platform started', {
      persisted: database !== null,
      agents: registry.list().length,
    });
    return service;
  })();
  return servicePromise;
}

/** Map supervisor transitions onto the Phase 10 bus event catalog. */
function publishSupervisorEvent(event: SupervisorEvent): void {
  const bus = getEventBus();
  switch (event.type) {
    case 'delegated':
      bus.publish(
        'AGENT_DELEGATED',
        { runId: event.runId, agentId: event.agentId, objective: event.objective },
        { source: 'agent-service' },
      );
      break;
    case 'run-started':
      bus.publish(
        'AGENT_STARTED',
        { runId: event.runId, agentId: event.agentId },
        { source: 'agent-service' },
      );
      break;
    case 'step':
      bus.publish(
        'AGENT_STEP_RECORDED',
        { runId: event.runId, agentId: event.agentId, seq: event.seq, kind: event.kind, title: event.title },
        { source: 'agent-service' },
      );
      break;
    case 'artifact':
      bus.publish(
        'AGENT_ARTIFACT_CREATED',
        { runId: event.runId, agentId: event.agentId, kind: event.kind, title: event.title },
        { source: 'agent-service' },
      );
      break;
    case 'run-completed':
      bus.publish(
        'AGENT_RUN_COMPLETED',
        { runId: event.runId, agentId: event.agentId, summary: event.summary },
        { source: 'agent-service' },
      );
      bus.publish(
        'AGENT_STOPPED',
        { runId: event.runId, agentId: event.agentId, reason: 'completed' },
        { source: 'agent-service' },
      );
      break;
    case 'run-failed':
      bus.publish(
        'AGENT_RUN_FAILED',
        { runId: event.runId, agentId: event.agentId, error: event.error },
        { source: 'agent-service' },
      );
      bus.publish(
        'AGENT_STOPPED',
        { runId: event.runId, agentId: event.agentId, reason: 'failed' },
        { source: 'agent-service' },
      );
      break;
    case 'run-cancelled':
      bus.publish(
        'AGENT_RUN_CANCELLED',
        { runId: event.runId, agentId: event.agentId },
        { source: 'agent-service' },
      );
      bus.publish(
        'AGENT_STOPPED',
        { runId: event.runId, agentId: event.agentId, reason: 'cancelled' },
        { source: 'agent-service' },
      );
      break;
  }
}

/** The running agent service (null before initAgentService resolves). */
export function getAgentService(): AgentServiceRuntime | null {
  return service;
}

/** Test seam: drop the service and the store state. */
export function resetAgentServiceForTests(): void {
  service = null;
  servicePromise = null;
  useAgentStore.getState().reset();
}
