import { describe, expect, it, vi } from 'vitest';
import type {
  AgentDataPort,
  AgentRun,
  AgentToolkitPort,
  Insight,
  Project,
  Task,
} from '@titan/types';
import {
  AgentRegistry,
  AgentRuntime,
  AgentSupervisor,
  ContextBuilder,
  InMemoryAgentDataPort,
  TaskRouter,
  builtInAgents,
  builtInExecutions,
  type ContextSources,
  type SupervisorEvent,
} from './index';

/**
 * Supervisor + Runtime acceptance (016 Phase 10 gate: Agent Delegation
 * Works). The suite proves the full delegation pipeline as pure domain
 * logic: goals route to the right agent, runs walk PLAN -> ACT ->
 * OBSERVE -> REPORT, actions hit the (state-backed) toolkit, artifacts
 * persist, failures fail their run, cancellation works between steps,
 * and the global concurrency cap holds.
 */

const NOW = 1_800_000_000_000;

type Toolkit = AgentToolkitPort & ContextSources;

/** Mutable toolkit state so tests can flip failure / delay switches. */
interface ToolkitState {
  memories: { id: string; title: string; type: 'PROJECT' | 'FACT'; score: number }[];
  notes: { id: string; title: string }[];
  tasks: Task[];
  projects: Project[];
  health: Toolkit['healthSnapshot'] extends () => Promise<infer H> ? H : never;
  insights: Insight[];
  captured: { id: string; title: string }[];
  links: { sourceId: string; targetId: string }[];
  failMemorySearch: boolean;
  searchDelayMs: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** State-backed toolkit: deterministic fakes for every port action. */
function makeToolkit(): { toolkit: Toolkit; state: ToolkitState } {
  const state: ToolkitState = {
    memories: [
      { id: 'memory-1', title: 'Aurora launch timeline', type: 'PROJECT', score: 0.92 },
      { id: 'memory-2', title: 'Pasta recipe', type: 'FACT', score: 0.4 },
    ],
    notes: [{ id: 'note-1', title: 'Aurora note' }],
    tasks: [],
    projects: [
      {
        id: 'project-1',
        name: 'Aurora launch',
        description: '',
        status: 'ACTIVE',
        priority: 'HIGH',
        category: 'SOFTWARE',
        owner: '',
        workspaceId: '',
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      },
    ],
    health: {
      score: 86,
      status: 'good',
      factors: [{ label: 'CPU', score: 90, detail: 'calm' }],
      evaluatedAt: NOW,
    },
    insights: [],
    captured: [],
    links: [],
    failMemorySearch: false,
    searchDelayMs: 0,
  };

  const toolkit: Toolkit = {
    searchMemories: async (query, limit = 5) => {
      if (state.failMemorySearch) throw new Error('memory engine offline');
      if (state.searchDelayMs > 0) await sleep(state.searchDelayMs);
      const words = query.toLowerCase().split(/\s+/);
      return state.memories
        .filter((memory) => words.some((word) => memory.title.toLowerCase().includes(word)))
        .slice(0, limit)
        .map((memory) => ({
          memory: {
            id: memory.id,
            title: memory.title,
            content: '',
            summary: '',
            type: memory.type,
            retention: 'LONG_TERM' as const,
            tags: [],
            importance: 60,
            confidence: 70,
            stability: 50,
            pinned: false,
            source: 'test',
            accessCount: 1,
            lastAccessedAt: NOW,
            createdAt: NOW,
            updatedAt: NOW,
            deletedAt: null,
          },
          score: memory.score,
          similarity: memory.score,
          graphDepth: 0,
          matchedBy: 'SEMANTIC' as const,
        }));
    },
    searchNotes: async (query, limit = 5) =>
      state.notes
        .filter((note) => note.title.toLowerCase().includes(query.toLowerCase()))
        .slice(0, limit),
    searchTasks: async (query, limit = 5) =>
      state.tasks
        .filter((task) => task.title.toLowerCase().includes(query.toLowerCase()))
        .slice(0, limit),
    listProjects: async (limit = 5) => state.projects.slice(0, limit),
    createProject: async (input: { name: string; description?: string }) => {
      const project: Project = {
        id: `project-${state.projects.length + 1}`,
        name: input.name,
        description: input.description ?? '',
        status: 'ACTIVE',
        priority: 'MEDIUM',
        category: 'SOFTWARE',
        owner: '',
        workspaceId: '',
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      };
      state.projects.push(project);
      return project;
    },
    createTask: async (input: { projectId: string; title: string }) => {
      const task: Task = {
        id: `task-${state.tasks.length + 1}`,
        projectId: input.projectId,
        title: input.title,
        description: '',
        status: 'BACKLOG',
        priority: 'MEDIUM',
        type: 'FEATURE',
        assignee: '',
        estimate: null,
        dueDate: null,
        sprintId: null,
        milestoneId: null,
        position: 0,
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
      };
      state.tasks.push(task);
      return task;
    },
    getTask: async (taskId: string) => state.tasks.find((task) => task.id === taskId) ?? null,
    moveTask: async (taskId: string, status: Task['status']) => {
      const task = state.tasks.find((entry) => entry.id === taskId);
      if (!task) return null;
      const moved: Task = { ...task, status };
      state.tasks = state.tasks.map((entry) => (entry.id === taskId ? moved : entry));
      return moved;
    },
    captureMemory: async (input: { title: string }) => {
      const memory = { id: `captured-${state.captured.length + 1}`, title: input.title };
      state.captured.push(memory);
      return memory;
    },
    linkMemories: async (sourceId: string, targetId: string) => {
      state.links.push({ sourceId, targetId });
      return {
        id: `link-${state.links.length}`,
        sourceId,
        targetId,
        type: 'RELATED_TO' as const,
        strength: 60,
        createdAt: NOW,
      };
    },
    reflect: async () => state.insights.map((insight) => ({ ...insight })),
    healthSnapshot: async () => state.health,
    monitoringHistory: async () => [],
    getProject: async (projectId: string) =>
      state.projects.find((project) => project.id === projectId) ?? null,
  };

  return { toolkit, state };
}

interface SupervisorHandle {
  readonly supervisor: AgentSupervisor;
  readonly data: AgentDataPort;
  readonly events: SupervisorEvent[];
}

function makeSupervisor(
  options?: { maxConcurrentRuns?: number; runTimeoutMs?: number; stepDelayMs?: number },
): SupervisorHandle {
  const registry = new AgentRegistry();
  for (const agent of builtInAgents(NOW)) registry.register(agent);
  const runtime = new AgentRuntime({
    stepDelayMs: options?.stepDelayMs ?? 0,
    idFactory: {
      stepId: (() => {
        let n = 0;
        return () => `step-${++n}`;
      })(),
      artifactId: (() => {
        let n = 0;
        return () => `artifact-${++n}`;
      })(),
    },
  });
  for (const [agentId, execution] of Object.entries(builtInExecutions())) {
    runtime.registerExecutor(agentId, execution);
  }
  const data = new InMemoryAgentDataPort();
  let n = 0;
  const supervisor = new AgentSupervisor({
    registry,
    router: new TaskRouter(registry),
    runtime,
    contextBuilder: new ContextBuilder(),
    data,
    idFactory: {
      goalId: () => `goal-${++n}`,
      runId: () => `run-${n}`,
    },
    ...(options?.maxConcurrentRuns !== undefined ? { maxConcurrentRuns: options.maxConcurrentRuns } : {}),
    ...(options?.runTimeoutMs !== undefined ? { runTimeoutMs: options.runTimeoutMs } : {}),
  });
  const events: SupervisorEvent[] = [];
  supervisor.subscribe((event) => events.push(event));
  return { supervisor, data, events };
}

const TERMINAL: readonly AgentRun['status'][] = ['SUCCEEDED', 'FAILED', 'CANCELLED'];

/** Poll until the run reaches a terminal state (real timers only). */
async function waitForRun(
  data: AgentDataPort,
  runId: string,
  timeoutMs = 3_000,
): Promise<AgentRun | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const run = await data.getRun(runId);
    if (run !== null && TERMINAL.includes(run.status)) return run;
    if (Date.now() > deadline) return run;
    await sleep(10);
  }
}

describe('AgentSupervisor — Agent Delegation Works', () => {
  it('delegates a research goal end to end: run, steps, artifact, events', async () => {
    const { toolkit } = makeToolkit();
    const { supervisor, data, events } = makeSupervisor();

    const outcome = await supervisor.delegate('Research the Aurora launch timeline', {
      toolkit,
      priority: 'HIGH',
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.agentId).toBe('titan.agent.research');

    const run = await waitForRun(data, outcome.runId!);
    expect(run?.status).toBe('SUCCEEDED');
    expect(run?.resultSummary).toContain('Research complete');
    expect(run?.priority).toBe('HIGH');
    expect(run?.contextSummary).toContain('memories');

    const steps = await data.listSteps(outcome.runId!);
    expect(steps.map((step) => step.kind)).toEqual(['PLAN', 'ACT', 'ACT', 'ACT', 'OBSERVE', 'REPORT']);
    expect(steps[0]?.title).toBe('Decompose the objective');

    const artifacts = await data.listArtifacts(outcome.runId!);
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]?.kind).toBe('RESEARCH_SUMMARY');
    const payload = JSON.parse(artifacts[0]!.content) as { memories: { id: string }[] };
    expect(payload.memories[0]?.id).toBe('memory-1');

    const types = events.map((event) => event.type);
    expect(types).toContain('delegated');
    expect(types).toContain('run-started');
    expect(types.filter((type) => type === 'step')).toHaveLength(6);
    expect(types).toContain('artifact');
    expect(types).toContain('run-completed');
  });

  it('delegates a build goal: creates and readies a real task', async () => {
    const { toolkit, state } = makeToolkit();
    const { supervisor, data } = makeSupervisor();

    const outcome = await supervisor.delegate('Create a task for the API bug', { toolkit });
    expect(outcome.agentId).toBe('titan.agent.builder');

    const run = await waitForRun(data, outcome.runId!);
    expect(run?.status).toBe('SUCCEEDED');

    // The delegation created a REAL task in the (state-backed) project engine.
    expect(state.tasks).toHaveLength(1);
    expect(state.tasks[0]?.title).toBe('Create a task for the API bug');
    expect(state.tasks[0]?.status).toBe('READY');
    expect(state.tasks[0]?.projectId).toBe('project-1');

    const artifacts = await data.listArtifacts(outcome.runId!);
    expect(artifacts[0]?.kind).toBe('TASK_OUTCOME');
    expect(JSON.parse(artifacts[0]!.content)).toMatchObject({
      projectId: 'project-1',
      status: 'READY',
    });
  });

  it('delegates a build goal without a project: creates the Agent Workspace project', async () => {
    const { toolkit, state } = makeToolkit();
    state.projects = [];
    const { supervisor, data } = makeSupervisor();

    const outcome = await supervisor.delegate('Implement the welcome screen', { toolkit });
    const run = await waitForRun(data, outcome.runId!);
    expect(run?.status).toBe('SUCCEEDED');
    expect(state.projects.map((project) => project.name)).toContain('Agent Workspace');
    expect(state.tasks[0]?.projectId).toBe('project-1');
  });

  it('delegates a memory goal: captures, links and reflects', async () => {
    const { toolkit, state } = makeToolkit();
    state.insights.push({
      id: 'insight-1',
      kind: 'OBSERVATION',
      title: 'Pattern found',
      detail: '',
      memoryIds: [],
      createdAt: NOW,
    });
    const { supervisor, data } = makeSupervisor();

    const outcome = await supervisor.delegate('Remember the Aurora launch decision', { toolkit });
    expect(outcome.agentId).toBe('titan.agent.memory');

    const run = await waitForRun(data, outcome.runId!);
    expect(run?.status).toBe('SUCCEEDED');
    expect(state.captured).toHaveLength(1);
    expect(state.links).toHaveLength(1);
    expect(state.links[0]).toEqual({ sourceId: 'captured-1', targetId: 'memory-1' });

    const artifacts = await data.listArtifacts(outcome.runId!);
    expect(artifacts[0]?.kind).toBe('MEMORY_SNAPSHOT');
    expect(JSON.parse(artifacts[0]!.content)).toMatchObject({
      memoryId: 'captured-1',
      linkedTo: 'memory-1',
    });
  });

  it('delegates a monitoring goal: samples health and files the report', async () => {
    const { toolkit } = makeToolkit();
    const { supervisor, data } = makeSupervisor();

    const outcome = await supervisor.delegate('Monitor system health', { toolkit });
    expect(outcome.agentId).toBe('titan.agent.monitoring');

    const run = await waitForRun(data, outcome.runId!);
    expect(run?.status).toBe('SUCCEEDED');
    expect(run?.resultSummary).toContain('86');

    const artifacts = await data.listArtifacts(outcome.runId!);
    expect(artifacts[0]?.kind).toBe('HEALTH_REPORT');
    expect(JSON.parse(artifacts[0]!.content)).toMatchObject({
      health: { score: 86, status: 'good' },
    });
  });

  it('fails the run when an action fails, recording the failed step', async () => {
    const { toolkit, state } = makeToolkit();
    state.failMemorySearch = true;
    const { supervisor, data, events } = makeSupervisor();

    const outcome = await supervisor.delegate('Research the Aurora launch timeline', { toolkit });
    const run = await waitForRun(data, outcome.runId!);
    expect(run?.status).toBe('FAILED');
    expect(run?.error).toContain('memory engine offline');

    const steps = await data.listSteps(outcome.runId!);
    expect(steps.some((step) => step.status === 'FAILED')).toBe(true);
    expect(events.at(-1)?.type).toBe('run-failed');
  });

  it('rejects delegation when no agent is enabled', async () => {
    const { toolkit } = makeToolkit();
    const { supervisor } = makeSupervisor();
    for (const agent of supervisor.registry.list()) {
      supervisor.registry.setEnabled(agent.id, false);
    }
    const outcome = await supervisor.delegate('Research Aurora', { toolkit });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('no agents are enabled');
  });

  it('rejects delegation to an agent without a runtime script', async () => {
    const { toolkit } = makeToolkit();
    const { supervisor } = makeSupervisor();
    supervisor.registry.register({
      id: 'titan.agent.ghost',
      name: 'Ghost',
      description: '',
      capabilities: ['RESEARCH'],
      model: 'deterministic-planner-v1',
      systemPrompt: '',
      maxConcurrentRuns: 1,
      enabled: true,
      version: '1.0.0',
      createdAt: NOW,
      updatedAt: NOW,
    });
    const outcome = await supervisor.delegate('Research things', {
      toolkit,
      agentId: 'titan.agent.ghost',
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toContain('no runtime script');
  });

  it('honors the global concurrency cap and cancels a queued (PENDING) run', async () => {
    const { toolkit, state } = makeToolkit();
    state.searchDelayMs = 40;
    const { supervisor, data } = makeSupervisor({ maxConcurrentRuns: 1 });

    const first = await supervisor.delegate('Research the Aurora timeline', { toolkit });
    const second = await supervisor.delegate('Research pasta recipes', { toolkit });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);

    // Run two sits PENDING while run one holds the global slot.
    const queued = await data.getRun(second.runId!);
    expect(queued?.status).toBe('PENDING');

    const cancelled = await supervisor.cancel(second.runId!);
    expect(cancelled).toBe(true);
    const cancelledRun = await data.getRun(second.runId!);
    expect(cancelledRun?.status).toBe('CANCELLED');

    const completed = await waitForRun(data, first.runId!);
    expect(completed?.status).toBe('SUCCEEDED');

    const stats = await supervisor.stats();
    expect(stats.activeRuns).toBe(0);
    expect(stats.queuedRuns).toBe(0);
    expect(stats.totalRuns).toBe(2);
    expect(stats.succeededRuns).toBe(1);
    expect(stats.cancelledRuns).toBe(1);
  });

  it('times out runs that exceed the budget', async () => {
    vi.useFakeTimers();
    try {
      const { toolkit, state } = makeToolkit();
      state.searchDelayMs = 200;
      const { supervisor, data } = makeSupervisor({ runTimeoutMs: 50 });

      const delegating = supervisor.delegate('Research the Aurora timeline', { toolkit });
      await vi.advanceTimersByTimeAsync(1_500);
      const outcome = await delegating;

      const run = await data.getRun(outcome.runId!);
      expect(run?.status).toBe('FAILED');
      expect(run?.error).toContain('timed out');
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels a running run between steps', async () => {
    const { toolkit } = makeToolkit();
    // 150 ms between phases: the run is still mid-flight when we cancel.
    const { supervisor, data } = makeSupervisor({
      runTimeoutMs: 10_000,
      stepDelayMs: 150,
    });

    const outcome = await supervisor.delegate('Research the Aurora launch timeline', { toolkit });
    const started = await data.getRun(outcome.runId!);
    expect(started?.status).toBe('RUNNING');

    const cancelled = await supervisor.cancel(outcome.runId!);
    expect(cancelled).toBe(true);

    const run = await waitForRun(data, outcome.runId!, 5_000);
    expect(run?.status).toBe('CANCELLED');

    // Every queued run drains after the cancellation.
    const stats = await supervisor.stats();
    expect(stats.activeRuns).toBe(0);
  });

  it('reports snapshots and stats', async () => {
    const { toolkit } = makeToolkit();
    const { supervisor, data } = makeSupervisor();
    const outcome = await supervisor.delegate('Research Aurora', { toolkit });
    await waitForRun(data, outcome.runId!);

    const snapshots = await supervisor.snapshots();
    expect(snapshots).toHaveLength(4);
    const research = snapshots.find((snapshot) => snapshot.agent.id === 'titan.agent.research');
    expect(research?.completedRuns).toBe(1);
    expect(research?.status).toBe('AVAILABLE');

    const stats = await supervisor.stats();
    expect(stats.agents).toBe(4);
    expect(stats.enabledAgents).toBe(4);
    expect(stats.totalRuns).toBe(1);
    expect(stats.succeededRuns).toBe(1);
    expect(stats.artifacts).toBe(1);
  });

  it('disabling an agent removes it from routing', async () => {
    const { toolkit } = makeToolkit();
    const { supervisor } = makeSupervisor();
    supervisor.registry.setEnabled('titan.agent.research', false);
    const outcome = await supervisor.delegate('Research the Aurora timeline', { toolkit });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toContain('no enabled agent provides the RESEARCH capability');
  });
});
