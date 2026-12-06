/**
 * AgentRepository - the Agent System persistence (016-MVP-Implementation-
 * Roadmap Phase 10): the agents registry table, agent_runs lifecycle
 * rows, agent_steps phase records and agent_artifacts outputs.
 *
 * The four tables follow the Phase 9 pattern: explicit columns, no
 * SELECT *, Zod validation at every write boundary and audit records
 * on registry mutations. Runs update in place through their lifecycle
 * (PENDING -> RUNNING -> SUCCEEDED / FAILED / CANCELLED); steps are
 * append-only and unique per (run, seq).
 */
import type {
  AgentArtifact,
  AgentDefinition,
  AgentRun,
  AgentStep,
  AgentStepStatus,
  CreateAgentRunInput,
  ListAgentRunsFilter,
  UpdateAgentRunInput,
} from '@titan/types';
import {
  agentArtifactSchema,
  agentDefinitionSchema,
  agentRunSchema,
  agentStepSchema,
  createAgentRunInputSchema,
  updateAgentRunInputSchema,
} from '@titan/validation';
import type { ZodType } from 'zod';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import type { SqlRow, SqlValue } from '../provider/driver';
import { flag, integer, integerOrNull, stringArray, text, textOrNull } from './rows';

/** Parse helper that throws a descriptive error on invalid input. */
function parseOr<T>(schema: ZodType<T>, data: unknown, label: string): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`${label} validation failed - ${issues}`);
  }
  return result.data;
}

const AGENT_COLUMNS =
  'id, name, description, capabilities, model, system_prompt, max_concurrent_runs, ' +
  'enabled, version, created_at, updated_at';

const RUN_COLUMNS =
  'id, agent_id, goal_id, objective, status, priority, context_summary, ' +
  'result_summary, error, started_at, completed_at, created_at, updated_at';

const STEP_COLUMNS = 'id, run_id, seq, kind, title, detail, status, started_at, completed_at';

const ARTIFACT_COLUMNS = 'id, run_id, kind, title, content, created_at';

function mapAgentRow(row: SqlRow): AgentDefinition {
  const agent = {
    id: text(row, 'id'),
    name: text(row, 'name'),
    description: text(row, 'description'),
    capabilities: stringArray(row, 'capabilities') as AgentDefinition['capabilities'],
    model: text(row, 'model', 'deterministic-planner-v1'),
    systemPrompt: text(row, 'system_prompt'),
    maxConcurrentRuns: integer(row, 'max_concurrent_runs', 1),
    enabled: flag(row, 'enabled'),
    version: text(row, 'version', '1.0.0'),
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
  };
  return parseOr(agentDefinitionSchema, agent, 'agents row');
}

function mapRunRow(row: SqlRow): AgentRun {
  return parseOr(
    agentRunSchema,
    {
      id: text(row, 'id'),
      agentId: text(row, 'agent_id'),
      goalId: text(row, 'goal_id'),
      objective: text(row, 'objective'),
      status: text(row, 'status', 'PENDING'),
      priority: text(row, 'priority', 'NORMAL'),
      contextSummary: text(row, 'context_summary'),
      resultSummary: text(row, 'result_summary'),
      error: textOrNull(row, 'error'),
      startedAt: integerOrNull(row, 'started_at'),
      completedAt: integerOrNull(row, 'completed_at'),
      createdAt: integer(row, 'created_at'),
      updatedAt: integer(row, 'updated_at'),
    },
    'agent_runs row',
  );
}

function mapStepRow(row: SqlRow): AgentStep {
  return parseOr(
    agentStepSchema,
    {
      id: text(row, 'id'),
      runId: text(row, 'run_id'),
      seq: integer(row, 'seq'),
      kind: text(row, 'kind') as AgentStep['kind'],
      title: text(row, 'title'),
      detail: text(row, 'detail'),
      status: text(row, 'status', 'COMPLETED') as AgentStepStatus,
      startedAt: integer(row, 'started_at'),
      completedAt: integer(row, 'completed_at'),
    },
    'agent_steps row',
  );
}

function mapArtifactRow(row: SqlRow): AgentArtifact {
  return parseOr(
    agentArtifactSchema,
    {
      id: text(row, 'id'),
      runId: text(row, 'run_id'),
      kind: text(row, 'kind') as AgentArtifact['kind'],
      title: text(row, 'title'),
      content: text(row, 'content', '{}'),
      createdAt: integer(row, 'created_at'),
    },
    'agent_artifacts row',
  );
}

export class AgentRepository {
  constructor(
    private readonly client: DatabaseClient,
    private readonly audit: AuditSink,
  ) {}

  // ------------------------------------------------------------
  // Registry (agents)
  // ------------------------------------------------------------

  async listAgents(): Promise<readonly AgentDefinition[]> {
    const rows = this.client.all(
      `SELECT ${AGENT_COLUMNS} FROM agents ORDER BY created_at ASC, id ASC`,
    );
    return rows.map(mapAgentRow);
  }

  async getAgent(id: string): Promise<AgentDefinition | null> {
    const row = this.client.get(
      `SELECT ${AGENT_COLUMNS} FROM agents WHERE id = ?`,
      [id],
    );
    return row ? mapAgentRow(row) : null;
  }

  async saveAgent(agent: AgentDefinition): Promise<AgentDefinition> {
    const validated = parseOr(agentDefinitionSchema, agent, 'agents row');
    this.client.withTransaction(['agents'], () => {
      this.client.run(
        `INSERT INTO agents (${AGENT_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           capabilities = excluded.capabilities,
           model = excluded.model,
           system_prompt = excluded.system_prompt,
           max_concurrent_runs = excluded.max_concurrent_runs,
           enabled = excluded.enabled,
           version = excluded.version,
           updated_at = excluded.updated_at`,
        [
          validated.id,
          validated.name,
          validated.description,
          JSON.stringify(validated.capabilities),
          validated.model,
          validated.systemPrompt,
          validated.maxConcurrentRuns,
          validated.enabled ? 1 : 0,
          validated.version,
          validated.createdAt,
          validated.updatedAt,
        ],
      );
    });
    this.audit.record({
      entity: 'agent',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  async removeAgent(id: string): Promise<void> {
    this.client.withTransaction(['agent_artifacts', 'agent_steps', 'agent_runs', 'agents'], () => {
      this.client.run(`DELETE FROM agents WHERE id = ?`, [id]);
    });
    this.audit.record({
      entity: 'agent',
      entityId: id,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  // ------------------------------------------------------------
  // Runs
  // ------------------------------------------------------------

  async createRun(input: CreateAgentRunInput): Promise<AgentRun> {
    const payload = parseOr(createAgentRunInputSchema, input, 'agent run input');
    const now = Date.now();
    const run: AgentRun = parseOr(
      agentRunSchema,
      {
      id: payload.id,
      agentId: payload.agentId,
      goalId: payload.goalId,
      objective: payload.objective,
      status: 'PENDING',
      priority: payload.priority,
      contextSummary: payload.contextSummary,
      resultSummary: '',
      error: null,
      startedAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    'agent_runs row',
    );
    this.client.withTransaction(['agent_runs'], () => {
      this.client.run(
        `INSERT INTO agent_runs (${RUN_COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          run.id,
          run.agentId,
          run.goalId,
          run.objective,
          run.status,
          run.priority,
          run.contextSummary,
          run.resultSummary,
          run.error,
          run.startedAt,
          run.completedAt,
          run.createdAt,
          run.updatedAt,
        ],
      );
    });
    this.audit.record({
      entity: 'agent_run',
      entityId: run.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return run;
  }

  async updateRun(id: string, patch: UpdateAgentRunInput): Promise<AgentRun | null> {
    const payload = parseOr(updateAgentRunInputSchema, patch, 'agent run patch');
    const current = await this.getRun(id);
    if (!current) return null;
    const next: AgentRun = parseOr(
      agentRunSchema,
      {
      ...current,
      ...(payload.status !== undefined ? { status: payload.status } : {}),
      ...(payload.resultSummary !== undefined ? { resultSummary: payload.resultSummary } : {}),
      ...(payload.error !== undefined ? { error: payload.error } : {}),
      ...(payload.startedAt !== undefined ? { startedAt: payload.startedAt } : {}),
      ...(payload.completedAt !== undefined ? { completedAt: payload.completedAt } : {}),
      updatedAt: Date.now(),
    },
    'agent_runs row',
    );
    this.client.withTransaction(['agent_runs'], () => {
      this.client.run(
        `UPDATE agent_runs
         SET status = ?, result_summary = ?, error = ?, started_at = ?, completed_at = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          next.status,
          next.resultSummary,
          next.error,
          next.startedAt,
          next.completedAt,
          next.updatedAt,
          id,
        ],
      );
    });
    this.audit.record({
      entity: 'agent_run',
      entityId: id,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
    return next;
  }

  async getRun(id: string): Promise<AgentRun | null> {
    const row = this.client.get(`SELECT ${RUN_COLUMNS} FROM agent_runs WHERE id = ?`, [id]);
    return row ? mapRunRow(row) : null;
  }

  async listRuns(filter?: ListAgentRunsFilter): Promise<readonly AgentRun[]> {
    const clauses: string[] = [];
    const params: SqlValue[] = [];
    if (filter?.agentId) {
      clauses.push('agent_id = ?');
      params.push(filter.agentId);
    }
    if (filter?.status) {
      clauses.push('status = ?');
      params.push(filter.status);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(500, filter?.limit ?? 100));
    params.push(limit);
    const rows = this.client.all(
      `SELECT ${RUN_COLUMNS} FROM agent_runs ${where}
       ORDER BY created_at DESC, id ASC LIMIT ?`,
      params,
    );
    return rows.map(mapRunRow);
  }

  // ------------------------------------------------------------
  // Steps (append-only, unique per run + seq)
  // ------------------------------------------------------------

  async addStep(step: AgentStep): Promise<AgentStep> {
    const validated = parseOr(agentStepSchema, step, 'agent_steps row');
    this.client.withTransaction(['agent_steps'], () => {
      this.client.run(
        `INSERT INTO agent_steps (${STEP_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          validated.id,
          validated.runId,
          validated.seq,
          validated.kind,
          validated.title,
          validated.detail,
          validated.status,
          validated.startedAt,
          validated.completedAt,
        ],
      );
    });
    this.audit.record({
      entity: 'agent_step',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  async listSteps(runId: string): Promise<readonly AgentStep[]> {
    const rows = this.client.all(
      `SELECT ${STEP_COLUMNS} FROM agent_steps WHERE run_id = ? ORDER BY seq ASC`,
      [runId],
    );
    return rows.map(mapStepRow);
  }

  // ------------------------------------------------------------
  // Artifacts
  // ------------------------------------------------------------

  async addArtifact(artifact: AgentArtifact): Promise<AgentArtifact> {
    const validated = parseOr(agentArtifactSchema, artifact, 'agent_artifacts row');
    this.client.withTransaction(['agent_artifacts'], () => {
      this.client.run(
        `INSERT INTO agent_artifacts (${ARTIFACT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          validated.id,
          validated.runId,
          validated.kind,
          validated.title,
          validated.content,
          validated.createdAt,
        ],
      );
    });
    this.audit.record({
      entity: 'agent_artifact',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  async listArtifacts(runId: string): Promise<readonly AgentArtifact[]> {
    const rows = this.client.all(
      `SELECT ${ARTIFACT_COLUMNS} FROM agent_artifacts WHERE run_id = ? ORDER BY created_at ASC, id ASC`,
      [runId],
    );
    return rows.map(mapArtifactRow);
  }

  async countArtifacts(): Promise<number> {
    const row = this.client.get(`SELECT COUNT(*) AS total FROM agent_artifacts`);
    return integer(row ?? {}, 'total');
  }
}
