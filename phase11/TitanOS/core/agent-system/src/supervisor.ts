import type {
  AgentContextBundle,
  AgentDataPort,
  AgentDefinition,
  AgentGoal,
  AgentRun,
  AgentSnapshot,
  AgentSystemStats,
  AgentToolkitPort,
  TitanId,
} from '@titan/types';
import type { AgentRegistry } from './registry';
import type { TaskRouter } from './router';
import type { ContextBuilder, ContextSources } from './context';
import { AgentRuntime, RunCancelledError, RunTimeoutError } from './runtime';

/**
 * AgentSupervisor - the delegation orchestrator (016-MVP-Implementation-
 * Roadmap Phase 10: Supervisor). Owns the run queue: goals arrive, the
 * Task Router picks the agent, runs execute through the AgentRuntime
 * under per-agent and global concurrency caps, and every transition is
 * persisted (AgentDataPort) and notified (listener callbacks the shell
 * service forwards onto the event bus).
 *
 * Failure policy: a failing action fails its run (recorded, never
 * swallowed); cancellation between steps ends the run CANCELLED; the
 * queue drains whenever capacity frees. Delegate never throws at the
 * caller - it returns a structured outcome.
 */

/** Priority order for queue drains (CRITICAL first). */
const PRIORITY_ORDER: Readonly<Record<AgentGoal['priority'], number>> = {
  CRITICAL: 0,
  HIGH: 1,
  NORMAL: 2,
  LOW: 3,
};

/** Structured delegation outcome. */
export interface DelegateOutcome {
  readonly ok: boolean;
  readonly runId: TitanId | null;
  readonly agentId: string | null;
  readonly reason: string;
}

/** Every transition the supervisor notifies (the service maps them to bus events). */
export type SupervisorEvent =
  | { readonly type: 'delegated'; readonly runId: TitanId; readonly agentId: string; readonly objective: string }
  | { readonly type: 'run-started'; readonly runId: TitanId; readonly agentId: string }
  | { readonly type: 'step'; readonly runId: TitanId; readonly agentId: string; readonly seq: number; readonly kind: string; readonly title: string }
  | { readonly type: 'artifact'; readonly runId: TitanId; readonly agentId: string; readonly kind: string; readonly title: string }
  | { readonly type: 'run-completed'; readonly runId: TitanId; readonly agentId: string; readonly summary: string }
  | { readonly type: 'run-failed'; readonly runId: TitanId; readonly agentId: string; readonly error: string }
  | { readonly type: 'run-cancelled'; readonly runId: TitanId; readonly agentId: string };

export type SupervisorListener = (event: SupervisorEvent) => void;

export interface AgentSupervisorOptions {
  readonly registry: AgentRegistry;
  readonly router: TaskRouter;
  readonly runtime: AgentRuntime;
  readonly contextBuilder: ContextBuilder;
  readonly data: AgentDataPort;
  /** Id factory for goals + runs (the shell injects createTitanId). */
  readonly idFactory: { goalId(): TitanId; runId(): TitanId };
  /** Global concurrent run cap across every agent (default 4). */
  readonly maxConcurrentRuns?: number;
  /** Wall-clock budget per run (default 120_000 ms). */
  readonly runTimeoutMs?: number;
  /** True to disable automatic queue drains after delegation (tests). */
  readonly manualDrain?: boolean;
}

/** One queued delegation (goal + routing + the persisted run id). */
interface QueueEntry {
  readonly runId: TitanId;
  readonly goal: AgentGoal;
  readonly agent: AgentDefinition;
  readonly toolkit: AgentToolkitPort;
  readonly sources: ContextSources;
}

export class AgentSupervisor {
  readonly registry: AgentRegistry;
  readonly router: TaskRouter;
  readonly runtime: AgentRuntime;
  readonly contextBuilder: ContextBuilder;
  protected readonly data: AgentDataPort;
  protected readonly idFactory: AgentSupervisorOptions['idFactory'];
  protected readonly maxConcurrentRuns: number;
  protected readonly runTimeoutMs: number;
  protected readonly manualDrain: boolean;

  private queue: QueueEntry[] = [];
  private readonly active = new Map<TitanId, { agentId: string }>();
  private readonly cancelled = new Set<TitanId>();
  private readonly listeners = new Set<SupervisorListener>();
  private bundleCache = new Map<TitanId, AgentContextBundle>();

  constructor(options: AgentSupervisorOptions) {
    this.registry = options.registry;
    this.router = options.router;
    this.runtime = options.runtime;
    this.contextBuilder = options.contextBuilder;
    this.data = options.data;
    this.idFactory = options.idFactory;
    this.maxConcurrentRuns = options.maxConcurrentRuns ?? 4;
    this.runTimeoutMs = options.runTimeoutMs ?? 120_000;
    this.manualDrain = options.manualDrain ?? false;
  }

  /** Subscribe to transitions (the service forwards them to the bus). */
  subscribe(listener: SupervisorListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  protected notify(event: SupervisorEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Listener failures never break the run pipeline.
      }
    }
  }

  /**
   * Delegate a goal: route it, assemble the context, persist the run
   * and enqueue it. Returns ok: false when no agent can take the run.
   */
  async delegate(
    objective: string,
    options: {
      toolkit: AgentToolkitPort & ContextSources;
      priority?: AgentGoal['priority'];
      agentId?: string;
      projectId?: TitanId | null;
      taskId?: TitanId | null;
    },
  ): Promise<DelegateOutcome> {
    const goal: AgentGoal = {
      id: this.idFactory.goalId(),
      objective,
      priority: options.priority ?? 'NORMAL',
      ...(options.agentId !== undefined ? { agentId: options.agentId } : {}),
      ...(options.projectId !== undefined && options.projectId !== null
        ? { projectId: options.projectId }
        : {}),
      ...(options.taskId !== undefined && options.taskId !== null ? { taskId: options.taskId } : {}),
      createdAt: Date.now(),
    };

    const load = new Map<string, number>();
    for (const agent of this.registry.listEnabled()) {
      load.set(agent.id, this.activeRunCount(agent.id));
    }

    const route = this.router.route(objective, load, options.agentId);
    if (!route.ok || route.agentId === null) {
      return { ok: false, runId: null, agentId: null, reason: route.reason };
    }
    const agent = this.registry.get(route.agentId);
    if (!agent) {
      return { ok: false, runId: null, agentId: null, reason: 'routing picked an unknown agent' };
    }
    if (!this.runtime.hasExecutor(agent.id)) {
      return {
        ok: false,
        runId: null,
        agentId: agent.id,
        reason: `agent "${agent.id}" has no runtime script`,
      };
    }

    const bundle = await this.contextBuilder.build(goal, options.toolkit);
    const runId = this.idFactory.runId();
    await this.data.createRun({
      id: runId,
      agentId: agent.id,
      goalId: goal.id,
      objective,
      priority: goal.priority,
      contextSummary: this.contextBuilder.digest(bundle),
    });
    this.bundleCache.set(runId, bundle);

    this.queue.push({ runId, goal, agent, toolkit: options.toolkit, sources: options.toolkit });
    this.queue.sort(
      (a, b) =>
        PRIORITY_ORDER[a.goal.priority] - PRIORITY_ORDER[b.goal.priority] ||
        a.goal.createdAt - b.goal.createdAt,
    );
    this.notify({ type: 'delegated', runId, agentId: agent.id, objective });

    if (!this.manualDrain) {
      this.drain();
    }
    return { ok: true, runId, agentId: agent.id, reason: route.reason };
  }

  /** Start queued runs while global + per-agent capacity allows. */
  drain(): void {
    while (this.active.size < this.maxConcurrentRuns && this.queue.length > 0) {
      const index = this.queue.findIndex(
        (entry) => this.activeRunCount(entry.agent.id) < entry.agent.maxConcurrentRuns,
      );
      if (index === -1) return;
      const [picked] = this.queue.splice(index, 1);
      if (!picked) return;
      void this.startRun(picked);
    }
  }

  /** Execute one queued run through the runtime (fire + tracked). */
  protected async startRun(entry: QueueEntry): Promise<void> {
    const { runId, agent, goal } = entry;
    this.active.set(runId, { agentId: agent.id });
    try {
      const bundle = this.bundleCache.get(runId) ?? (await this.contextBuilder.build(goal, entry.sources));
      this.bundleCache.delete(runId);

      await this.data.updateRun(runId, { status: 'RUNNING', startedAt: Date.now() });
      this.notify({ type: 'run-started', runId, agentId: agent.id });

      const result = await this.runtime.execute({
        agent,
        runId,
        goal,
        context: bundle,
        toolkit: entry.toolkit,
        timeoutMs: this.runTimeoutMs,
        isCancelled: () => this.cancelled.has(runId),
        hooks: {
          onStep: async (step) => {
            await this.data.addStep(step);
            this.notify({
              type: 'step',
              runId,
              agentId: agent.id,
              seq: step.seq,
              kind: step.kind,
              title: step.title,
            });
          },
          onArtifact: async (artifact) => {
            await this.data.addArtifact(artifact);
            this.notify({
              type: 'artifact',
              runId,
              agentId: agent.id,
              kind: artifact.kind,
              title: artifact.title,
            });
          },
        },
      });

      await this.data.updateRun(runId, {
        status: 'SUCCEEDED',
        resultSummary: result.resultSummary,
        completedAt: Date.now(),
      });
      this.notify({
        type: 'run-completed',
        runId,
        agentId: agent.id,
        summary: result.resultSummary,
      });
    } catch (error) {
      if (error instanceof RunCancelledError || this.cancelled.has(runId)) {
        this.cancelled.delete(runId);
        await this.data.updateRun(runId, { status: 'CANCELLED', completedAt: Date.now() });
        this.notify({ type: 'run-cancelled', runId, agentId: agent.id });
      } else if (error instanceof RunTimeoutError) {
        await this.data
          .updateRun(runId, { status: 'FAILED', error: error.message, completedAt: Date.now() })
          .catch(() => undefined);
        this.notify({ type: 'run-failed', runId, agentId: agent.id, error: error.message });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        await this.data
          .updateRun(runId, { status: 'FAILED', error: message, completedAt: Date.now() })
          .catch(() => undefined);
        this.notify({ type: 'run-failed', runId, agentId: agent.id, error: message });
      }
    } finally {
      this.active.delete(runId);
      this.drain();
    }
  }

  /** Cancel a run. PENDING runs cancel immediately; RUNNING ones between steps. */
  async cancel(runId: TitanId): Promise<boolean> {
    const run = await this.data.getRun(runId);
    if (!run) return false;
    if (run.status === 'PENDING') {
      const queuedIndex = this.queue.findIndex((entry) => entry.runId === runId);
      if (queuedIndex !== -1) this.queue.splice(queuedIndex, 1);
      await this.data.updateRun(runId, { status: 'CANCELLED', completedAt: Date.now() });
      this.notify({ type: 'run-cancelled', runId, agentId: run.agentId });
      return true;
    }
    if (run.status === 'RUNNING') {
      this.cancelled.add(runId);
      return true;
    }
    return false;
  }

  /** Active runs per agent (load balancing input + snapshots). */
  activeRunCount(agentId: string): number {
    let count = 0;
    for (const entry of this.active.values()) {
      if (entry.agentId === agentId) count += 1;
    }
    return count;
  }

  /** Queued runs per agent. */
  queuedRunCount(agentId: string): number {
    return this.queue.filter((entry) => entry.agent.id === agentId).length;
  }

  /** Registry + queue snapshot for every agent. */
  async snapshots(): Promise<readonly AgentSnapshot[]> {
    const snapshots: AgentSnapshot[] = [];
    for (const agent of this.registry.list()) {
      const runs = await this.data.listRuns({ agentId: agent.id, limit: 500 });
      const active = this.activeRunCount(agent.id);
      snapshots.push({
        agent,
        status: !agent.enabled ? 'DISABLED' : active > 0 ? 'BUSY' : 'AVAILABLE',
        activeRuns: active,
        queuedRuns: this.queuedRunCount(agent.id),
        completedRuns: runs.filter((run) => run.status === 'SUCCEEDED').length,
        failedRuns: runs.filter((run) => run.status === 'FAILED').length,
      });
    }
    return snapshots;
  }

  /** Aggregate stats for the status surfaces. */
  async stats(): Promise<AgentSystemStats> {
    const [runs, agents, artifacts] = await Promise.all([
      this.data.listRuns({ limit: 500 }),
      Promise.resolve(this.registry.list()),
      this.data.countArtifacts(),
    ]);
    return {
      agents: agents.length,
      enabledAgents: agents.filter((agent) => agent.enabled).length,
      activeRuns: this.active.size,
      queuedRuns: this.queue.length,
      totalRuns: runs.length,
      succeededRuns: runs.filter((run) => run.status === 'SUCCEEDED').length,
      failedRuns: runs.filter((run) => run.status === 'FAILED').length,
      cancelledRuns: runs.filter((run) => run.status === 'CANCELLED').length,
      artifacts,
    };
  }

  /** Runs passthrough (list view). */
  listRuns(filter?: { agentId?: string; status?: AgentRun['status']; limit?: number }): Promise<readonly AgentRun[]> {
    return this.data.listRuns(filter);
  }

  /** Test seam: forget in-flight state. */
  resetForTests(): void {
    this.queue = [];
    this.active.clear();
    this.cancelled.clear();
    this.listeners.clear();
    this.bundleCache.clear();
  }
}
