import type {
  AgentArtifact,
  AgentContextBundle,
  AgentDefinition,
  AgentGoal,
  AgentStep,
  AgentStepKind,
  AgentStepStatus,
  AgentToolkitPort,
  TitanId,
} from '@titan/types';

/**
 * AgentRuntime - the deterministic execution engine (016-MVP-
 * Implementation-Roadmap Phase 10: Agent Runtime).
 *
 * A run walks the PLAN -> ACT -> OBSERVE -> REPORT phases through a
 * StepEmitter; every step is real: ACT steps execute an action on the
 * platform through the AgentToolkitPort and capture its outcome line,
 * REPORT steps persist an artifact. Cancellation and timeouts are
 * checked between steps, so a run always ends in an inspectable state.
 * The runtime never fabricates results - when an action fails, the
 * step fails and the run fails with it.
 */

/** The run was cancelled by the user between steps. */
export class RunCancelledError extends Error {
  constructor() {
    super('run cancelled');
    this.name = 'RunCancelledError';
  }
}

/** The run exceeded its time budget between steps. */
export class RunTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`run timed out after ${timeoutMs} ms`);
    this.name = 'RunTimeoutError';
  }
}

/** Artifact input (id + timestamps are owned by the emitter). */
export interface AgentArtifactInput {
  readonly kind: AgentArtifact['kind'];
  readonly title: string;
  readonly content: string;
}

/** Persistence + notification hooks the emitter drives. */
export interface StepHooks {
  onStep(step: AgentStep): void | Promise<void>;
  onArtifact(artifact: AgentArtifact): void | Promise<void>;
}

/** The script surface an agent execution writes through. */
export interface StepEmitter {
  plan(title: string, detail: string): Promise<void>;
  act<T>(title: string, detail: string, action: () => Promise<T>): Promise<T>;
  observe<T>(title: string, detail: string, action?: () => T | Promise<T>): Promise<T>;
  report(title: string, detail: string, artifact: AgentArtifactInput): Promise<void>;
}

/** Everything an agent execution needs. */
export interface AgentExecutionEnv {
  readonly runId: TitanId;
  readonly goal: AgentGoal;
  readonly context: AgentContextBundle;
  readonly toolkit: AgentToolkitPort;
}

/** One agent's deterministic plan script. Returns the result summary. */
export type AgentExecution = (emit: StepEmitter, env: AgentExecutionEnv) => Promise<string>;

export interface AgentRuntimeOptions {
  /** Pause between phases so live consoles stream visibly (default 0). */
  readonly stepDelayMs?: number;
  /** Id factory for steps + artifacts (the shell injects createTitanId). */
  readonly idFactory: {
    stepId(): TitanId;
    artifactId(): TitanId;
  };
}

export interface ExecuteOptions {
  readonly agent: AgentDefinition;
  readonly runId: TitanId;
  readonly goal: AgentGoal;
  readonly context: AgentContextBundle;
  readonly toolkit: AgentToolkitPort;
  readonly hooks: StepHooks;
  readonly timeoutMs: number;
  readonly isCancelled: () => boolean;
}

export interface ExecuteResult {
  readonly resultSummary: string;
  readonly steps: readonly AgentStep[];
  readonly artifacts: readonly AgentArtifact[];
}

export class AgentRuntime {
  private readonly executors = new Map<string, AgentExecution>();
  private readonly stepDelayMs: number;
  private readonly idFactory: AgentRuntimeOptions['idFactory'];

  constructor(options: AgentRuntimeOptions) {
    this.stepDelayMs = options.stepDelayMs ?? 0;
    this.idFactory = options.idFactory;
  }

  /** Register the execution script for an agent id (idempotent). */
  registerExecutor(agentId: string, execution: AgentExecution): void {
    this.executors.set(agentId, execution);
  }

  /** True when the agent id has an execution script. */
  hasExecutor(agentId: string): boolean {
    return this.executors.has(agentId);
  }

  /** Every agent id with a registered script (observability). */
  executorIds(): readonly string[] {
    return [...this.executors.keys()];
  }

  /**
   * Execute one run. Throws RunCancelledError / RunTimeoutError /
   * agent errors; the caller (supervisor) owns the lifecycle writes.
   */
  async execute(options: ExecuteOptions): Promise<ExecuteResult> {
    const execution = this.executors.get(options.agent.id);
    if (!execution) {
      throw new Error(`no runtime script registered for agent "${options.agent.id}"`);
    }

    const steps: AgentStep[] = [];
    const artifacts: AgentArtifact[] = [];
    const startedAt = Date.now();
    let seq = 0;

    const checkAlive = (): void => {
      if (options.isCancelled()) throw new RunCancelledError();
      if (Date.now() - startedAt > options.timeoutMs) {
        throw new RunTimeoutError(options.timeoutMs);
      }
    };

    const delay = async (): Promise<void> => {
      if (this.stepDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.stepDelayMs));
      }
    };

    const recordStep = async (
      kind: AgentStepKind,
      title: string,
      detail: string,
      status: AgentStepStatus = 'COMPLETED',
    ): Promise<AgentStep> => {
      const now = Date.now();
      const step: AgentStep = {
        id: this.idFactory.stepId(),
        runId: options.runId,
        seq: seq++,
        kind,
        title,
        detail,
        status,
        startedAt: now,
        completedAt: now,
      };
      steps.push(step);
      await options.hooks.onStep(step);
      return step;
    };

    const emit: StepEmitter = {
      plan: async (title, detail) => {
        checkAlive();
        await delay();
        await recordStep('PLAN', title, detail);
      },
      act: async <T>(title: string, detail: string, action: () => Promise<T>) => {
        checkAlive();
        await delay();
        try {
          const value = await action();
          await recordStep('ACT', title, detail);
          return value;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          await recordStep('ACT', title, `${detail} — failed: ${message}`, 'FAILED');
          throw error;
        }
      },
      observe: async <T>(title: string, detail: string, action?: () => T | Promise<T>) => {
        checkAlive();
        await delay();
        const value = action ? await action() : (undefined as T);
        await recordStep('OBSERVE', title, detail);
        return value;
      },
      report: async (title: string, detail: string, artifact: AgentArtifactInput) => {
        checkAlive();
        await delay();
        const record: AgentArtifact = {
          id: this.idFactory.artifactId(),
          runId: options.runId,
          kind: artifact.kind,
          title: artifact.title,
          content: artifact.content,
          createdAt: Date.now(),
        };
        artifacts.push(record);
        await options.hooks.onArtifact(record);
        await recordStep('REPORT', title, detail);
      },
    };

    const resultSummary = await execution(emit, {
      runId: options.runId,
      goal: options.goal,
      context: options.context,
      toolkit: options.toolkit,
    });
    checkAlive();
    return { resultSummary, steps, artifacts };
  }
}
