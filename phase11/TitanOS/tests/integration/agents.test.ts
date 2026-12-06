import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AgentRepository,
  DatabaseClient,
  MIGRATIONS,
  MIGRATION_FILE_NAMES,
  StaticKeyProvider,
} from '@titan/infrastructure-database';
import { NodeSqliteDriver } from '@titan/infrastructure-database/node';
import {
  AgentRegistry,
  AgentRuntime,
  AgentSupervisor,
  ContextBuilder,
  TaskRouter,
  builtInAgents,
  builtInExecutions,
  type AgentToolkitPort,
  type ContextSources,
} from '@titan/core-agent-system';
import type { AgentDataPort } from '@titan/types';

/**
 * Phase 10 agent system integration acceptance (016-MVP-Implementation-
 * Roadmap: Agent Registry, Supervisor, Task Router, Context Builder,
 * Agent Runtime; gate: "Agent Delegation Works"). These tests run
 * against real database files on disk through the NodeSqliteDriver
 * exactly like the desktop host would: the AgentRepository proves the
 * delegation lifecycle (runs, steps, artifacts) survives a full client
 * restart, and the supervisor executes real toolkit actions whose
 * effects land in the real project repository.
 */

const TEST_KEY = new Uint8Array(32).fill(29);
let workDir: string;

function dbFile(tag: string): string {
  return join(workDir, `titanos-p10-${tag}.db`);
}

async function openClient(tag: string): Promise<DatabaseClient> {
  return DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: dbFile(tag) }),
    migrations: MIGRATIONS,
    databaseName: `titanos-p10-${tag}`,
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
}

/** The shell's SqliteAgentPort, replayed over the repository handle. */
class Port implements AgentDataPort {
  constructor(private readonly repository: AgentRepository) {}
  listAgents() { return this.repository.listAgents(); }
  getAgent(id: string) { return this.repository.getAgent(id); }
  saveAgent(agent: Parameters<AgentRepository['saveAgent']>[0]) { return this.repository.saveAgent(agent); }
  removeAgent(id: string) { return this.repository.removeAgent(id); }
  createRun(run: Parameters<AgentRepository['createRun']>[0]) { return this.repository.createRun(run); }
  updateRun(id: string, patch: Parameters<AgentRepository['updateRun']>[1]) {
    return this.repository.updateRun(id, patch);
  }
  getRun(id: string) { return this.repository.getRun(id); }
  listRuns(filter?: Parameters<AgentRepository['listRuns']>[0]) { return this.repository.listRuns(filter); }
  addStep(step: Parameters<AgentRepository['addStep']>[0]) { return this.repository.addStep(step); }
  listSteps(runId: string) { return this.repository.listSteps(runId); }
  addArtifact(artifact: Parameters<AgentRepository['addArtifact']>[0]) {
    return this.repository.addArtifact(artifact);
  }
  listArtifacts(runId: string) { return this.repository.listArtifacts(runId); }
  countArtifacts() { return this.repository.countArtifacts(); }
}

let idCounter = 0;

function makeSupervisor(data: AgentDataPort): AgentSupervisor {
  const registry = new AgentRegistry();
  for (const agent of builtInAgents(Date.now())) registry.register(agent);
  const runtime = new AgentRuntime({
    idFactory: {
      stepId: () => `step-p10-${++idCounter}`,
      artifactId: () => `artifact-p10-${idCounter}`,
    },
  });
  for (const [agentId, execution] of Object.entries(builtInExecutions())) {
    runtime.registerExecutor(agentId, execution);
  }
  return new AgentSupervisor({
    registry,
    router: new TaskRouter(registry),
    runtime,
    contextBuilder: new ContextBuilder(),
    data,
    idFactory: { goalId: () => `goal-p10-${idCounter}`, runId: () => `run-p10-${idCounter}` },
    runTimeoutMs: 30_000,
  });
}

/** Poll until the run reaches a terminal state. */
async function waitForRun(
  data: AgentDataPort,
  runId: string,
  timeoutMs = 10_000,
): Promise<{ status: string; run: Awaited<ReturnType<AgentDataPort['getRun']>> }> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const run = await data.getRun(runId);
    if (run && ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(run.status)) return { status: run.status, run };
    if (Date.now() > deadline) return { status: run?.status ?? 'MISSING', run };
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titano-p10-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('Phase 10 agent system integration', () => {
  it('creates the 0010_agent schema on a fresh database', async () => {
    const client = await openClient('schema');
    const tables = new Set(
      client
        .all("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name")
        .map((row) => String(row.name)),
    );
    expect(tables).toContain('agents');
    expect(tables).toContain('agent_runs');
    expect(tables).toContain('agent_steps');
    expect(tables).toContain('agent_artifacts');
    expect(client.migrations.status().latest).toBe('0011_marketplace');
    await client.close();
  });

  it('rolls back with 0010_agent.down', async () => {
    const client = await openClient('rollback');
    expect(client.migrations.status().latest).toBe('0011_marketplace');
    // Two steps down: the Phase 11 marketplace ledger first, then the
    // Phase 10 agent system itself.
    expect(client.migrations.rollback()).toEqual(['0011_marketplace']);
    expect(client.migrations.status().latest).toBe('0010_agent');
    expect(client.migrations.rollback()).toEqual(['0010_agent']);
    expect(client.migrations.status().latest).toBe('0009_project');
    await client.close();
  });

  it('Agent Delegation Works against the real repository: runs, steps, artifacts persist across a restart', async () => {
    const client = await openClient('delegation');
    const port = new Port(new AgentRepository(client, { record: () => undefined }));

    // A toolkit whose project side is the real project repository, so
    // the Builder agent's actions land in real tables.
    const { ProjectRepository, TaskRepository } = await import('@titan/infrastructure-database');
    const projects = new ProjectRepository(client, { record: () => undefined });
    const tasks = new TaskRepository(client, { record: () => undefined });
    const toolkit: AgentToolkitPort & ContextSources = {
      searchMemories: async () => [],
      searchNotes: async () => [],
      searchTasks: async (query: string) => tasks.searchTasks(query, 10),
      listProjects: async (limit = 10) => (await projects.listProjects({})).slice(0, limit),
      getProject: async (projectId: string) => projects.getProject(projectId),
      createProject: async (input: { name: string; description?: string }) =>
        projects.createProject({ id: `prj_${++idCounter}`, name: input.name, description: input.description }),
      createTask: async (input: { projectId: string; title: string; description?: string }) =>
        tasks.createTask({ id: `tsk_${++idCounter}`, ...input }),
      getTask: async (taskId: string) => tasks.getTask(taskId),
      moveTask: async (taskId: string, status: never) => tasks.updateTask(taskId, { status }),
      captureMemory: async () => null,
      linkMemories: async () => null,
      reflect: async () => [],
      healthSnapshot: async () => ({
        score: 88,
        status: 'good' as const,
        factors: [{ label: 'CPU', score: 88, detail: 'quiet' }],
        evaluatedAt: Date.now(),
      }),
      monitoringHistory: async () => [],
    };

    const supervisor = makeSupervisor(port);

    // The registry rows must exist before runs reference them (FK).
    for (const agent of supervisor.registry.list()) {
      await port.saveAgent(agent);
    }

    // Delegate a build goal: it creates a real project + task.
    const build = await supervisor.delegate('Create a task for the launch checklist', { toolkit });
    expect(build.ok).toBe(true);
    expect(build.agentId).toBe('titan.agent.builder');
    const buildDone = await waitForRun(port, build.runId!);
    expect(buildDone.status).toBe('SUCCEEDED');
    expect(buildDone.run?.resultSummary).toContain('READY');

    const persistedTasks = await tasks.searchTasks('launch checklist', 10);
    expect(persistedTasks).toHaveLength(1);
    expect(persistedTasks[0]?.status).toBe('READY');

    // Delegate a monitoring goal: it reads the health snapshot.
    const monitor = await supervisor.delegate('Monitor system health', { toolkit });
    expect(monitor.agentId).toBe('titan.agent.monitoring');
    const monitorDone = await waitForRun(port, monitor.runId!);
    expect(monitorDone.status).toBe('SUCCEEDED');

    // Steps and artifacts persisted.
    const steps = await port.listSteps(build.runId!);
    expect(steps.map((step) => step.kind)).toEqual(['PLAN', 'ACT', 'ACT', 'ACT', 'OBSERVE', 'REPORT']);
    const artifacts = await port.listArtifacts(build.runId!);
    expect(artifacts[0]?.kind).toBe('TASK_OUTCOME');

    // Full restart: a fresh client over the same file restores the runs.
    await client.close();
    const reopened = await openClient('delegation');
    const portAfterRestart = new Port(new AgentRepository(reopened, { record: () => undefined }));
    const runsAfterRestart = await portAfterRestart.listRuns({ limit: 10 });
    expect(runsAfterRestart.map((run) => run.status)).toEqual(['SUCCEEDED', 'SUCCEEDED']);
    expect((await portAfterRestart.listSteps(build.runId!)).length).toBe(6);
    expect((await portAfterRestart.listArtifacts(monitor.runId!)).length).toBe(1);
    await reopened.close();
  });

  it('persists the registry enable/disable toggle across a restart', async () => {
    const client = await openClient('toggle');
    const repository = new AgentRepository(client, { record: () => undefined });
    const port = new Port(repository);
    const registry = new AgentRegistry();
    for (const agent of builtInAgents(Date.now())) registry.register(agent);

    const research = registry.get('titan.agent.research')!;
    await port.saveAgent({ ...research, enabled: false });

    await client.close();
    const reopened = await openClient('toggle');
    const afterRestart = await new AgentRepository(reopened, { record: () => undefined }).getAgent(
      'titan.agent.research',
    );
    expect(afterRestart?.enabled).toBe(false);
    await reopened.close();
  });

  it('keeps the migration registry and the on-disk SQL files in sync', async () => {
    // MIGRATION_FILE_NAMES must cover 0001..0010 in order (007 sections 4-5).
    const last = MIGRATION_FILE_NAMES[MIGRATION_FILE_NAMES.length - 1];
    expect(last).toBe('0011_marketplace.sql');
    expect(MIGRATIONS.map((migration) => migration.id)).toContain('0010_agent');
    expect(MIGRATIONS.map((migration) => migration.id)).toContain('0011_marketplace');
  });
});
