import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { getEventBus } from '@titan/core-event-bus';
import { TitanAPI } from '@titan/sdk';
import type { TitanEvent } from '@titan/types';
import { AgentsView } from '../views/AgentsView';
import { registerSdkModules } from '../services/sdk-modules';
import { initNotesService } from '../services/notes-service';
import { initMemoryService, getMemoryService } from '../services/memory-service';
import { initProjectService, getProjectService } from '../services/project-service';
import { initAgentService, getAgentService } from '../services/agent-service';
import { useAgentStore } from '../stores/agent-store';
import { renderWithProviders, resetShellState } from '../test/harness';

/**
 * Phase 10 agent system acceptance (016-MVP-Implementation-Roadmap:
 * Agent Registry, Supervisor, Task Router, Context Builder, Agent
 * Runtime; gate: Agent Delegation Works). The jsdom runtime is
 * Node-backed, so the SQLite WASM engine opens and these tests run
 * against the real database, the real memory + project engines and the
 * real supervisor - delegated runs perform real platform work.
 */

async function startPlatform(): Promise<void> {
  await initNotesService();
  await initMemoryService();
  await initProjectService();
  await initAgentService();
}

/** Capture bus events of one type for assertions. */
function captureEvents(...types: string[]): { events: TitanEvent[]; stop: () => void } {
  const events: TitanEvent[] = [];
  const handler = (event: TitanEvent): void => {
    if (types.includes(event.type)) events.push(event);
  };
  const bus = getEventBus();
  for (const type of types) bus.subscribe(type, handler);
  return {
    events,
    stop: () => {
      for (const type of types) bus.unsubscribe(type, handler);
    },
  };
}

beforeEach(async () => {
  await resetShellState();
  registerSdkModules(getEventBus());
});

describe('Phase 10 agent platform boot', () => {
  it('seeds the four initial agents over the real database', async () => {
    await startPlatform();
    const service = getAgentService()!;
    expect(service.persisted).toBe(true);
    expect((await service.listAgents()).map((agent) => agent.id).sort()).toEqual([
      'titan.agent.builder',
      'titan.agent.memory',
      'titan.agent.monitoring',
      'titan.agent.research',
    ]);

    const snapshots = await service.snapshots();
    expect(snapshots).toHaveLength(4);
    expect(snapshots.every((snapshot) => snapshot.status === 'AVAILABLE')).toBe(true);

    const stats = await service.stats();
    expect(stats.agents).toBe(4);
    expect(stats.enabledAgents).toBe(4);
    expect(stats.totalRuns).toBe(0);
  });
});

describe('Phase 10 gate — Agent Delegation Works', () => {
  it('delegates a research goal end to end with steps, artifact and events', async () => {
    await startPlatform();
    const service = getAgentService()!;
    const memory = getMemoryService()!;
    await memory.createMemory({
      title: 'Aurora launch timeline',
      content: 'The Aurora project launch timeline runs through March.',
    });

    const captured = captureEvents('AGENT_DELEGATED', 'AGENT_RUN_COMPLETED', 'AGENT_STEP_RECORDED', 'AGENT_ARTIFACT_CREATED');
    const outcome = await service.delegate('Research the Aurora launch timeline', {
      priority: 'HIGH',
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.agentId).toBe('titan.agent.research');

    await waitFor(
      async () => {
        const run = await service.getRun(outcome.runId!);
        expect(run?.status).toBe('SUCCEEDED');
      },
      { timeout: 15_000 },
    );

    const run = await service.getRun(outcome.runId!);
    expect(run?.resultSummary).toContain('Research complete');
    expect(run?.contextSummary).toContain('memories');

    const steps = await service.listSteps(outcome.runId!);
    expect(steps.map((step) => step.kind)).toEqual(['PLAN', 'ACT', 'ACT', 'ACT', 'OBSERVE', 'REPORT']);

    const artifacts = await service.listArtifacts(outcome.runId!);
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]?.kind).toBe('RESEARCH_SUMMARY');
    const payload = JSON.parse(artifacts[0]!.content) as { memories: { id: string }[] };
    expect(payload.memories.length).toBeGreaterThan(0);

    await waitFor(() => expect(captured.events.map((event) => event.type)).toContain('AGENT_DELEGATED'));
    await waitFor(() => expect(captured.events.map((event) => event.type)).toContain('AGENT_RUN_COMPLETED'));
    await waitFor(() =>
      expect(captured.events.filter((event) => event.type === 'AGENT_STEP_RECORDED').length).toBe(6),
    );
    captured.stop();
  });

  it('delegates a build goal that creates a real task in the project engine', async () => {
    await startPlatform();
    const service = getAgentService()!;
    const projects = getProjectService()!;

    const outcome = await service.delegate('Create a task for the API bug', { priority: 'HIGH' });
    expect(outcome.agentId).toBe('titan.agent.builder');

    await waitFor(
      async () => {
        const run = await service.getRun(outcome.runId!);
        expect(run?.status).toBe('SUCCEEDED');
      },
      { timeout: 15_000 },
    );

    // A real project + task exist in the Phase 9 engine (Agent Workspace
    // fallback because the fresh database has no project yet).
    const all = await projects.listProjects();
    const workspace = all.find((project) => project.name === 'Agent Workspace');
    expect(workspace).toBeDefined();
    const tasks = await projects.listTasks(workspace!.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.title).toBe('Create a task for the API bug');
    expect(tasks[0]?.status).toBe('READY');
    expect(tasks[0]?.priority).toBe('HIGH');

    const artifacts = await service.listArtifacts(outcome.runId!);
    expect(artifacts[0]?.kind).toBe('TASK_OUTCOME');
  });

  it('delegates a memory goal that captures into the real memory engine', async () => {
    await startPlatform();
    const service = getAgentService()!;
    const memory = getMemoryService()!;

    const outcome = await service.delegate('Remember the architecture decision');
    expect(outcome.agentId).toBe('titan.agent.memory');

    await waitFor(
      async () => {
        const run = await service.getRun(outcome.runId!);
        expect(run?.status).toBe('SUCCEEDED');
      },
      { timeout: 15_000 },
    );

    const list = await memory.listMemories();
    const captured = list.find((entry) => entry.title === 'Remember the architecture decision');
    expect(captured).toBeDefined();
    expect(captured?.type).toBe('OBSERVATION');
    expect(captured?.tags).toContain('agent');
  });

  it('rejects delegation when the required capability is disabled', async () => {
    await startPlatform();
    const service = getAgentService()!;
    await service.setEnabled('titan.agent.research', false);

    const outcome = await service.delegate('Research the Aurora timeline');
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toContain('no enabled agent provides the RESEARCH capability');

    // The toggle persisted.
    const persisted = await service.getAgent('titan.agent.research');
    expect(persisted?.enabled).toBe(false);
    await service.setEnabled('titan.agent.research', true);
    const restored = await service.getAgent('titan.agent.research');
    expect(restored?.enabled).toBe(true);
  });
});

describe('Phase 10 Agents view', () => {
  it('renders the roster with the four initial agents', async () => {
    await startPlatform();
    await act(async () => {
      renderWithProviders(<AgentsView />);
    });

    fireEvent.click(screen.getByTestId('agent-tab-roster'));
    await waitFor(
      () => {
        expect(screen.getAllByTestId('agent-card')).toHaveLength(4);
      },
      { timeout: 10_000 },
    );
    expect(screen.getByText('Research Agent')).toBeTruthy();
    expect(screen.getByText('Memory Agent')).toBeTruthy();
    expect(screen.getByText('Builder Agent')).toBeTruthy();
    expect(screen.getByText('Monitoring Agent')).toBeTruthy();
  });

  it('delegates through the UI and streams the run console', async () => {
    await startPlatform();
    await act(async () => {
      renderWithProviders(<AgentsView />);
    });

    const objective = screen.getByTestId('agent-objective');
    await act(async () => {
      fireEvent.change(objective, { target: { value: 'Research the Aurora launch timeline' } });
    });
    fireEvent.click(screen.getByTestId('agent-delegate'));

    await waitFor(
      () => {
        expect(screen.getByTestId('agent-run-status').textContent).toBe('SUCCEEDED');
      },
      { timeout: 20_000 },
    );

    await waitFor(
      () => {
        expect(screen.getAllByTestId('agent-step')).toHaveLength(6);
      },
      { timeout: 10_000 },
    );
    expect(screen.getAllByTestId('agent-step-title')[0]?.textContent).toBe('Decompose the objective');
    expect(screen.getByTestId('agent-artifact')).toBeTruthy();

    // The run history tab lists the completed run.
    fireEvent.click(screen.getByTestId('agent-tab-runs'));
    await waitFor(() => {
      expect(screen.getAllByTestId('agent-run')).toHaveLength(1);
    });
    const runRow = screen.getAllByTestId('agent-run')[0]!;
    expect(within(runRow).getByText('Research the Aurora launch timeline')).toBeTruthy();
  });

  it('toggles an agent off and on through the UI', async () => {
    await startPlatform();
    await act(async () => {
      renderWithProviders(<AgentsView />);
    });
    fireEvent.click(screen.getByTestId('agent-tab-roster'));
    await waitFor(() => {
      expect(screen.getAllByTestId('agent-card')).toHaveLength(4);
    }, { timeout: 10_000 });

    const card = screen
      .getAllByTestId('agent-card')
      .find((element) => element.textContent?.includes('Research Agent'))!;
    expect(within(card).getByTestId('agent-status').textContent).toBe('AVAILABLE');

    fireEvent.click(within(card).getByTestId('agent-toggle'));
    await waitFor(() => {
      expect(within(card).getByTestId('agent-status').textContent).toBe('DISABLED');
    }, { timeout: 10_000 });
  });

  it('exposes the agents module through TitanAPI', async () => {
    await startPlatform();
    const snapshots = await TitanAPI.agents.snapshots();
    expect(snapshots).toHaveLength(4);

    const outcome = await TitanAPI.agents.delegate('Remember the SDK convention', {
      agentId: 'titan.agent.memory',
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.agentId).toBe('titan.agent.memory');

    await waitFor(
      async () => {
        const runs = await TitanAPI.agents.listRuns({ limit: 5 });
        expect(runs[0]?.status).toBe('SUCCEEDED');
      },
      { timeout: 15_000 },
    );

    const runs = await TitanAPI.agents.listRuns({ limit: 5 });
    const steps = await TitanAPI.agents.steps(runs[0]!.id);
    expect(steps.length).toBeGreaterThan(0);
    const stats = await TitanAPI.agents.stats();
    expect(stats?.totalRuns).toBe(1);
    expect(stats?.succeededRuns).toBe(1);
  });
});

describe('Phase 10 store wiring', () => {
  it('refreshes the store from the service and tracks delegation state', async () => {
    await startPlatform();
    await waitFor(
      () => {
        expect(useAgentStore.getState().snapshots).toHaveLength(4);
      },
      { timeout: 10_000 },
    );

    useAgentStore.getState().setObjective('Create a task for the demo');
    useAgentStore.getState().setAgentSelection('titan.agent.builder');
    useAgentStore.getState().setPriority('HIGH');
    const outcome = await useAgentStore.getState().delegate();
    expect(outcome?.ok).toBe(true);
    expect(useAgentStore.getState().objective).toBe('');

    await waitFor(
      () => {
        expect(useAgentStore.getState().runs).toHaveLength(1);
      },
      { timeout: 10_000 },
    );
    await waitFor(
      () => {
        expect(useAgentStore.getState().runs[0]?.status).toBe('SUCCEEDED');
      },
      { timeout: 15_000 },
    );
    expect(useAgentStore.getState().activeRunId).toBe(outcome?.runId);
  });
});
