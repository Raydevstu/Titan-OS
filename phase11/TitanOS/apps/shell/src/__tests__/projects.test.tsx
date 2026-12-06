import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { getEventBus } from '@titan/core-event-bus';
import { TitanAPI, registerTitanModule, titanModuleRegistry } from '@titan/sdk';
import type { TitanEvent } from '@titan/types';
import { ProjectView } from '../views/ProjectView';
import { commandRegistry } from '../services/command-service';
import { registerSdkModules } from '../services/sdk-modules';
import { searchService } from '../services/search-service';
import { getShellDatabase } from '../services/database-service';
import { initMemoryService } from '../services/memory-service';
import { getProjectService, initProjectService } from '../services/project-service';
import { useProjectStore } from '../stores/project-store';
import { renderWithProviders } from '../test/harness';

/**
 * Phase 9 project engine acceptance (016-MVP-Implementation-Roadmap:
 * Projects, Tasks, Milestones, Kanban, Roadmap, Dependencies;
 * acceptance: Project Lifecycle Operational). The jsdom runtime is
 * Node-backed, so the SQLite WASM engine opens and these tests run
 * against the real database, the real FTS5 indexes and the real
 * Phase 9 repositories - the same flow the desktop host uses.
 */

async function startPlatform(): Promise<void> {
  await initMemoryService();
  await initProjectService();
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

beforeEach(() => {
  registerSdkModules(getEventBus());
});

describe('Phase 9 project platform boot', () => {
  it('starts over the real database with the Phase 9 repositories', async () => {
    await startPlatform();
    const service = getProjectService()!;
    expect(service.persisted).toBe(true);
    const database = await getShellDatabase();
    expect(database).not.toBeNull();
    const stats = await service.stats();
    expect(stats.totalProjects).toBe(0);
    expect(stats.dependencies).toBe(0);
  });

  it('runs the full project lifecycle: project → task → done (Project Lifecycle Operational)', async () => {
    await startPlatform();
    const service = getProjectService()!;
    const events = captureEvents('PROJECT_CREATED', 'TASK_CREATED', 'TASK_UPDATED', 'TASK_COMPLETED');

    const project = await service.createProject({
      name: 'Aurora launch',
      description: 'Ship the agentic desktop platform',
      status: 'ACTIVE',
      priority: 'HIGH',
      category: 'SOFTWARE',
    });
    expect(project.status).toBe('ACTIVE');
    expect(project.category).toBe('SOFTWARE');

    const task = await service.createTask({
      projectId: project.id,
      title: 'Design the project schema',
      priority: 'HIGH',
      type: 'FEATURE',
    });
    expect(task.status).toBe('BACKLOG');
    expect(task.position).toBe(1);

    const moved = await service.moveTask(task.id, 'IN_PROGRESS');
    expect(moved?.status).toBe('IN_PROGRESS');
    const done = await service.moveTask(task.id, 'DONE');
    expect(done?.status).toBe('DONE');

    await waitFor(() => {
      const types = events.events.map((event) => event.type);
      expect(types).toContain('PROJECT_CREATED');
      expect(types).toContain('TASK_CREATED');
      expect(types).toContain('TASK_COMPLETED');
    });
    events.stop();

    const progress = await service.progress(project.id);
    expect(progress.doneTasks).toBe(1);
    expect(progress.completion).toBe(100);
  });

  it('rejects dependency cycles and records agent assignments', async () => {
    await startPlatform();
    const service = getProjectService()!;
    const project = await service.createProject({ name: 'Aurora', status: 'ACTIVE' });
    const first = await service.createTask({ projectId: project.id, title: 'Schema' });
    const second = await service.createTask({ projectId: project.id, title: 'API' });

    // first → second; closing second → first must reject.
    const edge = await service.addDependency(first.id, second.id, 'BLOCKS');
    expect(edge).not.toBeNull();
    const rejected = await service.addDependency(second.id, first.id, 'BLOCKS');
    expect(rejected).toBeNull();

    const assignment = await service.assignAgent(second.id, 'builder-agent', 'Implement the API layer');
    expect(assignment?.agentId).toBe('builder-agent');
    const assignments = await service.listAssignments(second.id);
    expect(assignments).toHaveLength(1);
  });

  it('captures project, task and decision memories into the memory engine (012 section 25)', async () => {
    await startPlatform();
    const service = getProjectService()!;
    const project = await service.createProject({ name: 'Aurora launch', status: 'ACTIVE' });
    const task = await service.createTask({ projectId: project.id, title: 'Ship the API' });
    await service.moveTask(task.id, 'DONE');
    await service.recordDecision(project.id, 'SQLite over Postgres', 'Offline-first desktop runtime');

    const memories = await service.projectMemories(project.id);
    const types = memories.map((memory) => memory.type);
    expect(types).toContain('PROJECT');
    expect(types).toContain('TASK');
    expect(types).toContain('DECISION');
    // The decision memory carries the rationale.
    const decision = memories.find((memory) => memory.type === 'DECISION');
    expect(decision?.content).toContain('SQLite over Postgres');
    expect(decision?.content).toContain('Offline-first desktop runtime');
  });

  it('publishes the 012 section 34 event catalog', async () => {
    await startPlatform();
    const service = getProjectService()!;
    const events = captureEvents(
      'PROJECT_CREATED', 'PROJECT_UPDATED', 'TASK_CREATED', 'TASK_COMPLETED',
      'MILESTONE_CREATED', 'MILESTONE_REACHED', 'SPRINT_STARTED', 'SPRINT_COMPLETED',
    );

    const project = await service.createProject({ name: 'Aurora', status: 'ACTIVE' });
    await service.saveProject(project.id, { name: 'Aurora launch' });
    const task = await service.createTask({ projectId: project.id, title: 'Task' });
    await service.moveTask(task.id, 'DONE');
    const milestone = await service.createMilestone({ projectId: project.id, title: 'MVP' });
    await service.reachMilestone(milestone.id);
    const sprint = await service.createSprint({
      projectId: project.id,
      name: 'Sprint 1',
      startDate: Date.now(),
      endDate: Date.now() + 86_400_000,
    });
    await service.startSprint(sprint.id);
    await service.completeSprint(sprint.id);

    await waitFor(() => {
      const seen = new Set(events.events.map((event) => event.type));
      for (const type of [
        'PROJECT_CREATED', 'PROJECT_UPDATED', 'TASK_CREATED', 'TASK_COMPLETED',
        'MILESTONE_CREATED', 'MILESTONE_REACHED', 'SPRINT_STARTED', 'SPRINT_COMPLETED',
      ]) {
        expect(seen.has(type)).toBe(true);
      }
    });
    events.stop();
  });
});

describe('Phase 9 project store', () => {
  it('mirrors the workspace through the store actions', async () => {
    await startPlatform();
    await act(async () => {
      await useProjectStore.getState().createProject({ name: 'Aurora', status: 'ACTIVE' });
    });
    const store = useProjectStore.getState();
    expect(store.projects).toHaveLength(1);
    const projectId = store.activeProjectId;
    expect(projectId).not.toBeNull();

    await act(async () => {
      await useProjectStore.getState().createTask({ title: 'Design the schema' });
      await useProjectStore.getState().createTask({ title: 'Ship the API' });
    });
    expect(useProjectStore.getState().tasks).toHaveLength(2);

    const first = useProjectStore.getState().tasks[0]!;
    await act(async () => {
      await useProjectStore.getState().moveTask(first.id, 'DONE');
    });
    const board = useProjectStore.getState().board;
    const doneColumn = board.find((column) => column.status === 'DONE');
    expect(doneColumn?.tasks.map((task) => task.id)).toEqual([first.id]);

    const progress = useProjectStore.getState().progress;
    expect(progress?.doneTasks).toBe(1);
    expect(progress?.taskCompletion).toBe(50);

    const roadmap = useProjectStore.getState().roadmap;
    expect(roadmap).not.toBeNull();
    expect(roadmap!.groups.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 9 Projects app (ProjectView)', () => {
  it('renders the projects tab: rail, editor, milestones and sprints', async () => {
    await startPlatform();
    const { unmount } = renderWithProviders(<ProjectView />);
    expect(screen.getByTestId('project-view')).toBeDefined();

    // Create a project through the toolbar.
    await act(async () => {
      fireEvent.click(screen.getByTestId('project-new'));
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('project-item')).toHaveLength(1);
    });

    // The detail editor is seeded and editable.
    const name = screen.getByTestId('project-name') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(name, { target: { value: 'Aurora launch' } });
      fireEvent.change(screen.getByTestId('project-priority'), { target: { value: 'HIGH' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('project-save'));
    });
    await waitFor(() => {
      expect(useProjectStore.getState().projects[0]?.name).toBe('Aurora launch');
      expect(useProjectStore.getState().projects[0]?.priority).toBe('HIGH');
    });

    // Milestones: create and reach.
    await act(async () => {
      fireEvent.change(screen.getByTestId('milestone-title'), { target: { value: 'MVP complete' } });
      fireEvent.click(screen.getByTestId('milestone-create'));
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('milestone-item')).toHaveLength(1);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('milestone-reach'));
    });
    await waitFor(() => {
      expect(useProjectStore.getState().milestones[0]?.status).toBe('REACHED');
    });

    // Sprints: create and start (012 section 18).
    await act(async () => {
      fireEvent.change(screen.getByTestId('sprint-name'), { target: { value: 'Sprint 1' } });
      fireEvent.click(screen.getByTestId('sprint-create'));
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('sprint-item')).toHaveLength(1);
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('sprint-start'));
    });
    await waitFor(() => {
      expect(useProjectStore.getState().sprints[0]?.status).toBe('ACTIVE');
    });
    unmount();
  });

  it('renders the board tab: columns, cards, workflow moves and dependencies', async () => {
    await startPlatform();
    const { unmount } = renderWithProviders(<ProjectView />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('project-new'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('project-tab-board')).toBeDefined();
    });

    // Switch to the board and add a task through the header form.
    await act(async () => {
      fireEvent.click(screen.getByTestId('project-tab-board'));
    });
    await act(async () => {
      fireEvent.change(screen.getByTestId('task-new-title'), { target: { value: 'Design the schema' } });
      fireEvent.click(screen.getByTestId('task-new'));
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('task-card')).toHaveLength(1);
    });

    // The task lands in Backlog; open it and move it right twice.
    await act(async () => {
      const card = screen.getAllByTestId('task-card')[0];
      if (card) fireEvent.click(card);
    });
    await waitFor(() => {
      expect(screen.getByTestId('task-detail')).toBeDefined();
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-move-right'));
    });
    await waitFor(() => {
      expect(useProjectStore.getState().tasks[0]?.status).toBe('READY');
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('task-move-right'));
    });
    await waitFor(() => {
      expect(useProjectStore.getState().tasks[0]?.status).toBe('IN_PROGRESS');
    });

    // Add a second task and a BLOCKS dependency onto the first.
    await act(async () => {
      fireEvent.change(screen.getByTestId('task-new-title'), { target: { value: 'Ship the API' } });
      fireEvent.click(screen.getByTestId('task-new'));
    });
    await waitFor(() => {
      expect(useProjectStore.getState().tasks).toHaveLength(2);
    });
    const first = useProjectStore.getState().tasks[0]!;
    const second = useProjectStore.getState().tasks[1]!;
    await act(async () => {
      await useProjectStore.getState().addDependency(second.id, first.id, 'BLOCKS');
    });
    await waitFor(() => {
      expect(useProjectStore.getState().dependencies).toHaveLength(1);
    });

    // Assign an agent to the selected task (012 sections 22-23).
    await act(async () => {
      await useProjectStore.getState().selectTask(second.id);
    });
    await act(async () => {
      fireEvent.change(screen.getByTestId('agent-id'), { target: { value: 'research-agent' } });
      fireEvent.change(screen.getByTestId('agent-instructions'), { target: { value: 'Survey schema options' } });
      fireEvent.click(screen.getByTestId('agent-assign'));
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('assignment-item')).toHaveLength(1);
    });
    unmount();
  });

  it('renders the roadmap tab with granularity switching', async () => {
    await startPlatform();
    await act(async () => {
      await useProjectStore.getState().createProject({ name: 'Aurora', status: 'ACTIVE' });
    });
    await act(async () => {
      await useProjectStore.getState().createTask({
        title: 'Ship the API',
        dueDate: Date.now() + 5 * 86_400_000,
      });
    });
    const { unmount } = renderWithProviders(<ProjectView />);

    await act(async () => {
      fireEvent.click(screen.getByTestId('project-tab-roadmap'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('roadmap-view')).toBeDefined();
      expect(screen.getAllByTestId('roadmap-task').length).toBeGreaterThan(0);
    });

    // Granularity switch re-groups the timeline (012 section 17).
    await act(async () => {
      fireEvent.click(screen.getByTestId('roadmap-granularity-WEEKLY'));
    });
    await waitFor(() => {
      expect(useProjectStore.getState().granularity).toBe('WEEKLY');
      expect(useProjectStore.getState().roadmap?.groups.length).toBeGreaterThanOrEqual(1);
    });
    unmount();
  });

  it('renders the intelligence tab: progress, health, risk and the decision log', async () => {
    await startPlatform();
    await act(async () => {
      await useProjectStore.getState().createProject({ name: 'Aurora', status: 'ACTIVE' });
    });
    await act(async () => {
      await useProjectStore.getState().createTask({ title: 'One' });
      await useProjectStore.getState().createTask({ title: 'Two' });
    });
    const store = useProjectStore.getState();
    const first = store.tasks[0]!;
    await act(async () => {
      await useProjectStore.getState().moveTask(first.id, 'DONE');
    });

    const { unmount } = renderWithProviders(<ProjectView />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('project-tab-intelligence'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('intelligence-view')).toBeDefined();
      expect(screen.getByTestId('progress-label').textContent).toContain('50%');
    });
    expect(screen.getByTestId('health-category').textContent).toBe('watch');
    // 50% completion + no blocked work + no missed deadlines + active
    // movement = the honest WATCH band (012 section 37); a finished
    // board scores HEALTHY.

    // Record a decision and see it flow into the project memory log.
    await act(async () => {
      fireEvent.change(screen.getByTestId('decision-text'), { target: { value: 'SQLite over Postgres' } });
      fireEvent.change(screen.getByTestId('decision-rationale'), { target: { value: 'Offline-first runtime' } });
      fireEvent.click(screen.getByTestId('decision-record'));
    });
    await waitFor(() => {
      const memories = useProjectStore.getState().projectMemories;
      expect(memories.some((memory) => memory.type === 'DECISION')).toBe(true);
    });
    unmount();
  });
});

describe('Phase 9 TitanAPI modules (projects, tasks)', () => {
  it('exposes TitanAPI.projects and TitanAPI.tasks over the same service', async () => {
    await startPlatform();
    if (!titanModuleRegistry.has('projects')) {
      registerTitanModule('projects', (await import('../services/sdk-modules')).createProjectsModule());
      registerTitanModule('tasks', (await import('../services/sdk-modules')).createTasksModule());
    }

    const created = await TitanAPI.projects.create({ name: 'Aurora launch', status: 'ACTIVE' });
    expect(created?.name).toBe('Aurora launch');

    const list = await TitanAPI.projects.list();
    expect(list.length).toBeGreaterThanOrEqual(1);

    const task = await TitanAPI.tasks.create({
      projectId: created!.id,
      title: 'Ship the API',
      priority: 'HIGH',
    });
    expect(task?.status).toBe('BACKLOG');

    const moved = await TitanAPI.tasks.move(task!.id, 'DONE');
    expect(moved?.status).toBe('DONE');

    const health = await TitanAPI.projects.health(created!.id);
    expect(health?.category).toBe('HEALTHY');

    const roadmap = await TitanAPI.projects.roadmap(created!.id, 'MONTHLY');
    expect(roadmap?.groups.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 9 search + command registrations', () => {
  it('registers the Projects app command and the project search providers', async () => {
    await startPlatform();
    expect(commandRegistry.has('app:open-projects')).toBe(true);

    await act(async () => {
      await useProjectStore.getState().createProject({ name: 'Aurora launch' });
    });
    const results = searchService.search('aurora');
    expect(results.some((result) => result.domain === 'projects')).toBe(true);
  });

  it('opens the Projects app through the shell window service', async () => {
    await startPlatform();
    const service = getProjectService();
    expect(service).not.toBeNull();
    // The app id is registered in the app registry.
    const { appRegistry } = (await import('../host/app-registry')) as typeof import('../host/app-registry');
    expect(appRegistry.has('titan.projects')).toBe(true);
    const app = appRegistry.get('titan.projects');
    expect(app?.entry).toBe('views/ProjectView');
  });
});
