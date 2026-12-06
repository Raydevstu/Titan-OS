import type {
  AgentArtifact,
  AgentDataPort,
  AgentDefinition,
  AgentRun,
  AgentStep,
  CreateAgentRunInput,
  ListAgentRunsFilter,
  UpdateAgentRunInput,
} from '@titan/types';

/**
 * InMemoryAgentDataPort - the AgentDataPort fallback (016 Phase 10).
 * Used when the database is unavailable (persistence degraded) and by
 * the unit + integration suites. Same semantics as the SQLite port:
 * runs update in place through their lifecycle, steps are append-only
 * ordered by seq, artifacts append per run.
 */
export class InMemoryAgentDataPort implements AgentDataPort {
  private readonly agents = new Map<string, AgentDefinition>();
  private readonly runs = new Map<string, AgentRun>();
  private readonly steps = new Map<string, AgentStep[]>();
  private readonly artifacts = new Map<string, AgentArtifact[]>();

  async listAgents(): Promise<readonly AgentDefinition[]> {
    return [...this.agents.values()].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }

  async getAgent(id: string): Promise<AgentDefinition | null> {
    return this.agents.get(id) ?? null;
  }

  async saveAgent(agent: AgentDefinition): Promise<AgentDefinition> {
    this.agents.set(agent.id, { ...agent });
    return { ...agent };
  }

  async removeAgent(id: string): Promise<void> {
    this.agents.delete(id);
    for (const [runId, run] of this.runs) {
      if (run.agentId === id) {
        this.runs.delete(runId);
        this.steps.delete(runId);
        this.artifacts.delete(runId);
      }
    }
  }

  async createRun(input: CreateAgentRunInput): Promise<AgentRun> {
    const now = Date.now();
    const run: AgentRun = {
      id: input.id,
      agentId: input.agentId,
      goalId: input.goalId,
      objective: input.objective,
      status: 'PENDING',
      priority: input.priority,
      contextSummary: input.contextSummary,
      resultSummary: '',
      error: null,
      startedAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.runs.set(run.id, run);
    return { ...run };
  }

  async updateRun(id: string, patch: UpdateAgentRunInput): Promise<AgentRun | null> {
    const current = this.runs.get(id);
    if (!current) return null;
    const next: AgentRun = {
      ...current,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.resultSummary !== undefined ? { resultSummary: patch.resultSummary } : {}),
      ...(patch.error !== undefined ? { error: patch.error } : {}),
      ...(patch.startedAt !== undefined ? { startedAt: patch.startedAt } : {}),
      ...(patch.completedAt !== undefined ? { completedAt: patch.completedAt } : {}),
      updatedAt: Date.now(),
    };
    this.runs.set(id, next);
    return { ...next };
  }

  async getRun(id: string): Promise<AgentRun | null> {
    const run = this.runs.get(id);
    return run ? { ...run } : null;
  }

  async listRuns(filter?: ListAgentRunsFilter): Promise<readonly AgentRun[]> {
    let runs = [...this.runs.values()];
    if (filter?.agentId) runs = runs.filter((run) => run.agentId === filter.agentId);
    if (filter?.status) runs = runs.filter((run) => run.status === filter.status);
    runs.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    return runs.slice(0, Math.max(1, Math.min(500, filter?.limit ?? 100))).map((run) => ({ ...run }));
  }

  async addStep(step: AgentStep): Promise<AgentStep> {
    const list = this.steps.get(step.runId) ?? [];
    if (list.some((existing) => existing.seq === step.seq)) {
      throw new Error(`step seq ${step.seq} already exists for run ${step.runId}`);
    }
    list.push({ ...step });
    this.steps.set(step.runId, list);
    return { ...step };
  }

  async listSteps(runId: string): Promise<readonly AgentStep[]> {
    const list = this.steps.get(runId) ?? [];
    return [...list].sort((a, b) => a.seq - b.seq).map((step) => ({ ...step }));
  }

  async addArtifact(artifact: AgentArtifact): Promise<AgentArtifact> {
    const list = this.artifacts.get(artifact.runId) ?? [];
    list.push({ ...artifact });
    this.artifacts.set(artifact.runId, list);
    return { ...artifact };
  }

  async listArtifacts(runId: string): Promise<readonly AgentArtifact[]> {
    const list = this.artifacts.get(runId) ?? [];
    return [...list].map((artifact) => ({ ...artifact }));
  }

  async countArtifacts(): Promise<number> {
    let total = 0;
    for (const list of this.artifacts.values()) total += list.length;
    return total;
  }
}
