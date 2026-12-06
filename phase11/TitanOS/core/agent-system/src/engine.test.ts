import { describe, expect, it } from 'vitest';
import type {
  AgentDefinition,
  MemorySearchHit,
  Project,
  Task,
} from '@titan/types';
import {
  AgentRegistry,
  CAPABILITY_KEYWORDS,
  ContextBuilder,
  InMemoryAgentDataPort,
  TaskRouter,
  inferCapabilities,
  objectiveKeywords,
} from './index';
import { builtInAgents } from './agents';

/**
 * Agent System unit tests (016 Phase 10: Agent Registry, Task Router,
 * Context Builder): registry behaviors, deterministic routing with
 * load balancing, and context assembly over stub sources.
 */

const NOW = 1_800_000_000_000;

function testAgent(overrides: Partial<AgentDefinition> & { id: string }): AgentDefinition {
  return {
    name: overrides.id,
    description: '',
    capabilities: ['RESEARCH'],
    model: 'deterministic-planner-v1',
    systemPrompt: '',
    maxConcurrentRuns: 1,
    enabled: true,
    version: '1.0.0',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** Defined access for optional array entries (fail fast in tests). */
function pick<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`missing ${label}`);
  return value;
}

describe('AgentRegistry', () => {
  it('registers, lists and resolves agents idempotently', () => {
    const registry = new AgentRegistry();
    const agents = builtInAgents(NOW);
    const research = pick(agents[0], 'research');
    const builder = pick(agents[1], 'builder');
    registry.register(research);
    registry.register(builder);
    registry.register({ ...research, version: '1.0.1' });

    expect(registry.list()).toHaveLength(2);
    expect(registry.get('titan.agent.research')?.version).toBe('1.0.1');
    expect(registry.has('titan.agent.research')).toBe(true);
    expect(registry.has('titan.agent.unknown')).toBe(false);
  });

  it('toggles availability and filters by capability', () => {
    const registry = new AgentRegistry();
    for (const agent of builtInAgents(NOW)) registry.register(agent);

    expect(registry.listEnabled()).toHaveLength(4);
    registry.setEnabled('titan.agent.memory', false);
    expect(registry.get('titan.agent.memory')?.enabled).toBe(false);
    expect(registry.listEnabled()).toHaveLength(3);
    expect(registry.findByCapability('MEMORY')).toHaveLength(1);
    expect(registry.findByCapability('MEMORY')[0]?.enabled).toBe(false);
    expect(registry.setEnabled('titan.agent.missing', false)).toBeNull();
  });

  it('ships the four 016 Phase 10 initial agents', () => {
    const ids = builtInAgents(NOW).map((agent) => agent.id);
    expect(ids).toEqual([
      'titan.agent.research',
      'titan.agent.builder',
      'titan.agent.memory',
      'titan.agent.monitoring',
    ]);
  });
});

describe('TaskRouter', () => {
  it('routes research objectives to the Research agent', () => {
    const registry = new AgentRegistry();
    for (const agent of builtInAgents(NOW)) registry.register(agent);
    const router = new TaskRouter(registry);

    const outcome = router.route('Research the Aurora launch timeline', new Map());
    expect(outcome.ok).toBe(true);
    expect(outcome.agentId).toBe('titan.agent.research');
  });

  it('routes build / memory / monitoring objectives to their agents', () => {
    const registry = new AgentRegistry();
    for (const agent of builtInAgents(NOW)) registry.register(agent);
    const router = new TaskRouter(registry);

    expect(router.route('Create a task for the API bug', new Map()).agentId).toBe('titan.agent.builder');
    expect(router.route('Remember the architecture decision', new Map()).agentId).toBe('titan.agent.memory');
    expect(router.route('Monitor system health and report', new Map()).agentId).toBe('titan.agent.monitoring');
  });

  it('prefers the explicitly requested agent', () => {
    const registry = new AgentRegistry();
    for (const agent of builtInAgents(NOW)) registry.register(agent);
    const router = new TaskRouter(registry);

    const outcome = router.route('Research things', new Map(), 'titan.agent.monitoring');
    expect(outcome.agentId).toBe('titan.agent.monitoring');
  });

  it('load-balances identical objectives to the least busy agent and skips capped agents', () => {
    const registry = new AgentRegistry();
    registry.register(
      testAgent({
        id: 'a.one',
        capabilities: ['RESEARCH'],
        maxConcurrentRuns: 2,
      }),
    );
    registry.register(
      testAgent({
        id: 'a.two',
        capabilities: ['RESEARCH'],
        maxConcurrentRuns: 2,
      }),
    );
    const router = new TaskRouter(registry);

    const even = router.route('research alpha', new Map());
    const oneActive = router.route('research alpha', new Map([['a.one', 1]]));
    expect(even.agentId).toBe('a.one');
    expect(oneActive.agentId).toBe('a.two');

    const capped = router.route('research alpha', new Map([['a.one', 2], ['a.two', 2]]));
    expect(capped.ok).toBe(false);
    expect(capped.reason).toContain('concurrency limit');
  });

  it('falls back to the least-loaded agent for generic objectives and rejects without agents', () => {
    const empty = new AgentRegistry();
    const routerEmpty = new TaskRouter(empty);
    const rejected = routerEmpty.route('anything', new Map());
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toBe('no agents are enabled');

    const registry = new AgentRegistry();
    for (const agent of builtInAgents(NOW)) registry.register(agent);
    const router = new TaskRouter(registry);
    const generic = router.route('zzz qqq vvv', new Map());
    expect(generic.ok).toBe(true);
    expect(generic.reason).toContain('least-loaded fallback');
  });

  it('infers capabilities from keywords', () => {
    expect(inferCapabilities('research the design')).toContain('RESEARCH');
    expect(inferCapabilities('build and ship the feature')).toContain('BUILD');
    expect(inferCapabilities('remember this decision')).toContain('MEMORY');
    expect(inferCapabilities('monitor cpu health')).toContain('MONITORING');
    expect(inferCapabilities('zzz qqq')).toHaveLength(0);
    expect(Object.keys(CAPABILITY_KEYWORDS)).toHaveLength(4);
  });
});

describe('ContextBuilder', () => {
  it('assembles memories, notes, tasks, projects and the health digest', async () => {
    const builder = new ContextBuilder();
    const sources = {
      searchMemories: async (): Promise<readonly MemorySearchHit[]> => [
        {
          memory: {
            id: 'memory-1',
            title: 'Aurora timeline',
            content: '',
            summary: '',
            type: 'PROJECT',
            retention: 'LONG_TERM',
            tags: [],
            importance: 60,
            confidence: 80,
            stability: 50,
            pinned: false,
            source: 'notepad:note-1',
            lastAccessedAt: NOW,
            accessCount: 1,
            createdAt: NOW,
            updatedAt: NOW,
            deletedAt: null,
          },
          score: 0.9,
          similarity: 0.8,
          graphDepth: 0,
          matchedBy: 'SEMANTIC',
        },
      ],
      searchNotes: async () => [{ id: 'note-1', title: 'Aurora note' }],
      searchTasks: async (): Promise<readonly Task[]> => [],
      listProjects: async (): Promise<readonly Project[]> => [],
      createProject: async () => null,
      createTask: async () => null,
      getTask: async () => null,
      moveTask: async () => null,
      captureMemory: async () => null,
      linkMemories: async () => null,
      reflect: async () => [],
      healthSnapshot: async () => null,
      monitoringHistory: async () => [],
      getProject: async () => null,
    };

    const bundle = await builder.build(
      {
        id: 'goal-1',
        objective: 'Research the Aurora launch timeline',
        priority: 'NORMAL',
        createdAt: NOW,
      },
      sources,
    );

    expect(bundle.memories).toHaveLength(1);
    expect(bundle.memories[0]?.title).toBe('Aurora timeline');
    expect(bundle.notes[0]?.title).toBe('Aurora note');
    expect(bundle.health).toBeNull();
    expect(builder.digest(bundle)).toContain('1 memories');
    expect(builder.digest(bundle)).toContain('1 notes');
  });

  it('degrades to empty slices when sources fail', async () => {
    const builder = new ContextBuilder();
    const failing = {
      searchMemories: async () => {
        throw new Error('down');
      },
      searchNotes: async () => {
        throw new Error('down');
      },
      searchTasks: async () => {
        throw new Error('down');
      },
      listProjects: async () => {
        throw new Error('down');
      },
      createProject: async () => null,
      createTask: async () => null,
      getTask: async () => null,
      moveTask: async () => null,
      captureMemory: async () => null,
      linkMemories: async () => null,
      reflect: async () => [],
      healthSnapshot: async () => {
        throw new Error('down');
      },
      monitoringHistory: async () => [],
      getProject: async () => null,
    };

    const bundle = await builder.build(
      { id: 'goal-2', objective: 'Research the outage', priority: 'HIGH', createdAt: NOW },
      failing,
    );
    expect(bundle.memories).toHaveLength(0);
    expect(bundle.projects).toHaveLength(0);
    expect(bundle.health).toBeNull();
  });

  it('filters stop words from objectives', () => {
    const keywords = objectiveKeywords('Research the Aurora launch timeline');
    expect(keywords).toContain('research');
    expect(keywords).toContain('aurora');
    expect(keywords).not.toContain('the');
  });
});

describe('InMemoryAgentDataPort', () => {
  it('round-trips the run lifecycle, steps and artifacts', async () => {
    const port = new InMemoryAgentDataPort();
    await port.saveAgent(pick(builtInAgents(NOW)[0], 'research'));
    expect((await port.listAgents()).map((agent) => agent.id)).toContain('titan.agent.research');

    const run = await port.createRun({
      id: 'run-1',
      agentId: 'titan.agent.research',
      goalId: 'goal-1',
      objective: 'Research Aurora',
      priority: 'HIGH',
      contextSummary: '2 memories · health 90 (GOOD)',
    });
    expect(run.status).toBe('PENDING');

    const started = await port.updateRun('run-1', { status: 'RUNNING', startedAt: NOW });
    expect(started?.status).toBe('RUNNING');
    expect((await port.getRun('run-1'))?.startedAt).toBe(NOW);

    await port.addStep({
      id: 'step-1',
      runId: 'run-1',
      seq: 0,
      kind: 'PLAN',
      title: 'Decompose',
      detail: '',
      status: 'COMPLETED',
      startedAt: NOW,
      completedAt: NOW,
    });
    await expect(
      port.addStep({
        id: 'step-2',
        runId: 'run-1',
        seq: 0,
        kind: 'ACT',
        title: 'Duplicate seq',
        detail: '',
        status: 'COMPLETED',
        startedAt: NOW,
        completedAt: NOW,
      }),
    ).rejects.toThrow('already exists');

    await port.addArtifact({
      id: 'artifact-1',
      runId: 'run-1',
      kind: 'RESEARCH_SUMMARY',
      title: 'Research: Aurora',
      content: '{}',
      createdAt: NOW,
    });

    expect(await port.countArtifacts()).toBe(1);
    expect((await port.listSteps('run-1')).map((step) => step.seq)).toEqual([0]);
    expect((await port.listRuns({ status: 'RUNNING' }))).toHaveLength(1);
    expect((await port.listRuns({ agentId: 'titan.agent.memory' }))).toHaveLength(0);
  });
});
