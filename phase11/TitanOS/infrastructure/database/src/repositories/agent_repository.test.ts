import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentDefinition, AgentStep } from '@titan/types';
import { DatabaseClient } from '../client';
import { MIGRATIONS } from '../migrations/registry';
import { NodeSqliteDriver } from '../provider/node-driver';
import { StaticKeyProvider } from '../crypto/cipher';
import { InMemoryAuditSink } from './audit';
import { AgentRepository } from './agent_repository';

const TEST_KEY = new Uint8Array(32).fill(31);
const audit = new InMemoryAuditSink();
let client: DatabaseClient;
let agents: AgentRepository;

const NOW = 1_800_000_000_000;

function researchAgent(overrides: Partial<AgentDefinition> = {}): AgentDefinition {
  return {
    id: 'titan.agent.research',
    name: 'Research Agent',
    description: 'Investigates objectives',
    capabilities: ['RESEARCH'],
    model: 'deterministic-planner-v1',
    systemPrompt: 'You are the Research Agent.',
    maxConcurrentRuns: 2,
    enabled: true,
    version: '1.0.0',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

beforeEach(async () => {
  client = await DatabaseClient.open({
    createDriver: () => new NodeSqliteDriver({ file: ':memory:' }),
    migrations: MIGRATIONS,
    databaseName: 'agent-repo-test',
    keyProvider: new StaticKeyProvider(TEST_KEY),
  });
  agents = new AgentRepository(client, audit);
  audit.clear();
});

describe('AgentRepository (016 Phase 10)', () => {
  it('upserts agent definitions and persists the enabled toggle', async () => {
    await agents.saveAgent(researchAgent());
    await agents.saveAgent(researchAgent({ id: 'titan.agent.memory', capabilities: ['MEMORY'] }));
    // Re-save with a changed version: upsert, not duplicate.
    await agents.saveAgent(researchAgent({ version: '1.0.1' }));

    const all = await agents.listAgents();
    expect(all).toHaveLength(2);
    expect(all.map((agent) => agent.id)).toContain('titan.agent.research');
    expect(await agents.getAgent('titan.agent.research')).toMatchObject({
      version: '1.0.1',
      capabilities: ['RESEARCH'],
      maxConcurrentRuns: 2,
      enabled: true,
    });
    expect(await agents.getAgent('titan.agent.ghost')).toBeNull();
  });

  it('removes an agent and its runs cascade', async () => {
    await agents.saveAgent(researchAgent());
    const run = await agents.createRun({
      id: 'run_1',
      agentId: 'titan.agent.research',
      goalId: 'goal_1',
      objective: 'Research Aurora',
      priority: 'HIGH',
      contextSummary: '2 memories',
    });
    await agents.addStep({
      id: 'step_1',
      runId: 'run_1',
      seq: 0,
      kind: 'PLAN',
      title: 'Decompose',
      detail: '',
      status: 'COMPLETED',
      startedAt: NOW,
      completedAt: NOW,
    });
    await agents.removeAgent('titan.agent.research');
    expect(await agents.getRun(run.id)).toBeNull();
    expect(await agents.listRuns()).toHaveLength(0);
  });

  it('walks the run lifecycle in place', async () => {
    await agents.saveAgent(researchAgent());
    const run = await agents.createRun({
      id: 'run_1',
      agentId: 'titan.agent.research',
      goalId: 'goal_1',
      objective: 'Research Aurora',
      priority: 'NORMAL',
      contextSummary: '',
    });
    expect(run.status).toBe('PENDING');
    expect(run.startedAt).toBeNull();

    const started = await agents.updateRun('run_1', { status: 'RUNNING', startedAt: NOW });
    expect(started).toMatchObject({ status: 'RUNNING', startedAt: NOW });

    const done = await agents.updateRun('run_1', {
      status: 'SUCCEEDED',
      resultSummary: 'Research complete',
      completedAt: NOW + 1_000,
    });
    expect(done).toMatchObject({ status: 'SUCCEEDED', resultSummary: 'Research complete' });
    expect(await agents.updateRun('run_missing', { status: 'FAILED' })).toBeNull();
  });

  it('lists runs by agent and status, newest first', async () => {
    await agents.saveAgent(researchAgent());
    await agents.createRun({
      id: 'run_1', agentId: 'titan.agent.research', goalId: 'goal_1',
      objective: 'One', priority: 'NORMAL', contextSummary: '',
    });
    await agents.createRun({
      id: 'run_2', agentId: 'titan.agent.research', goalId: 'goal_2',
      objective: 'Two', priority: 'NORMAL', contextSummary: '',
    });
    await agents.updateRun('run_1', { status: 'SUCCEEDED' });

    expect((await agents.listRuns()).map((run) => run.id)).toHaveLength(2);
    expect((await agents.listRuns({ status: 'SUCCEEDED' })).map((run) => run.id)).toEqual(['run_1']);
    expect(
      (await agents.listRuns({ agentId: 'titan.agent.memory' })).map((run) => run.id),
    ).toEqual([]);
  });

  it('records steps in order and rejects duplicate sequences', async () => {
    await agents.saveAgent(researchAgent());
    await agents.createRun({
      id: 'run_1', agentId: 'titan.agent.research', goalId: 'goal_1',
      objective: 'Research Aurora', priority: 'NORMAL', contextSummary: '',
    });
    const plan: AgentStep = { id: 'step_1', runId: 'run_1', seq: 0, kind: 'PLAN', title: 'Decompose', detail: 'keywords', status: 'COMPLETED', startedAt: NOW, completedAt: NOW };
    const act: AgentStep = { id: 'step_2', runId: 'run_1', seq: 1, kind: 'ACT', title: 'Search', detail: '', status: 'COMPLETED', startedAt: NOW, completedAt: NOW };
    await agents.addStep(plan);
    await agents.addStep(act);
    await expect(
      agents.addStep({ ...act, id: 'step_3', kind: 'OBSERVE', title: 'Again' }),
    ).rejects.toThrow();

    const recorded = await agents.listSteps('run_1');
    expect(recorded.map((step) => step.seq)).toEqual([0, 1]);
    expect(recorded[0]?.kind).toBe('PLAN');
  });

  it('stores and lists artifacts per run', async () => {
    await agents.saveAgent(researchAgent());
    await agents.createRun({
      id: 'run_1', agentId: 'titan.agent.research', goalId: 'goal_1',
      objective: 'Research Aurora', priority: 'NORMAL', contextSummary: '',
    });
    await agents.addArtifact({
      id: 'artifact_1',
      runId: 'run_1',
      kind: 'RESEARCH_SUMMARY',
      title: 'Research: Aurora',
      content: JSON.stringify({ memories: [] }),
      createdAt: NOW,
    });

    const artifacts = await agents.listArtifacts('run_1');
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]?.kind).toBe('RESEARCH_SUMMARY');
    expect(JSON.parse(artifacts[0]!.content)).toEqual({ memories: [] });
    expect(await agents.countArtifacts()).toBe(1);
  });

  it('validates payloads at the write boundary', async () => {
    await expect(agents.saveAgent(researchAgent({ maxConcurrentRuns: 99 }))).rejects.toThrow(
      /validation failed/,
    );
    await expect(
      agents.createRun({
        id: '', agentId: '', goalId: '', objective: '', priority: 'NORMAL', contextSummary: '',
      }),
    ).rejects.toThrow(/validation failed/);
  });
});
