import { describe, expect, it } from 'vitest';
import type {
  Milestone,
  ProjectDataPort,
  Sprint,
  Task,
  TaskDependency,
} from '@titan/types';
import {
  BOARD_STATUSES,
  ProjectEngine,
  buildBoard,
  buildRoadmap,
  computeHealth,
  createsCycle,
  progressOf,
  assessRisk,
  readinessMap,
  sprintAnalytics,
} from './engine';
import { InMemoryProjectDataPort } from './in-memory';

/**
 * Project engine unit tests (012-Project-and-Work-Management-Engine-
 * Spec): the Progress / Risk / Health engines, the Kanban board
 * model, the roadmap timeline, sprint analytics and dependency cycle
 * detection as pure domain logic over the in-memory port.
 */

const DAY = 86_400_000;
/** Fixed clock: 2026-03-15T12:00:00Z. */
const NOW = Date.UTC(2026, 2, 15, 12);

function makeTask(overrides: Partial<Task> & { id: string; projectId: string }): Task {
  return {
    title: overrides.title ?? overrides.id,
    description: '',
    status: 'BACKLOG',
    priority: 'MEDIUM',
    type: 'FEATURE',
    assignee: '',
    estimate: null,
    dueDate: null,
    sprintId: null,
    milestoneId: null,
    position: 1,
    createdAt: NOW - 5 * DAY,
    updatedAt: NOW - DAY,
    deletedAt: null,
    ...overrides,
  };
}

function makeMilestone(overrides: Partial<Milestone> & { id: string; projectId: string }): Milestone {
  return {
    title: overrides.title ?? overrides.id,
    description: '',
    targetDate: null,
    status: 'PLANNED',
    createdAt: NOW - 5 * DAY,
    updatedAt: NOW - 5 * DAY,
    deletedAt: null,
    ...overrides,
  };
}

function makeSprint(overrides: Partial<Sprint> & { id: string; projectId: string }): Sprint {
  return {
    name: overrides.name ?? overrides.id,
    startDate: NOW - 2 * DAY,
    endDate: NOW + 12 * DAY,
    status: 'PLANNED',
    createdAt: NOW - 5 * DAY,
    updatedAt: NOW - 5 * DAY,
    deletedAt: null,
    ...overrides,
  };
}

describe('Progress Engine (012 section 27)', () => {
  it('computes the task/milestone blend (70/30) and tolerates empty projects', () => {
    const tasks = [
      makeTask({ id: 't1', projectId: 'p1', status: 'DONE' }),
      makeTask({ id: 't2', projectId: 'p1', status: 'IN_PROGRESS' }),
      makeTask({ id: 't3', projectId: 'p1', status: 'DONE' }),
      makeTask({ id: 't4', projectId: 'p1', status: 'DONE' }),
    ];
    const milestones = [
      makeMilestone({ id: 'm1', projectId: 'p1', status: 'REACHED' }),
      makeMilestone({ id: 'm2', projectId: 'p1', status: 'PLANNED' }),
    ];
    const progress = progressOf(tasks, milestones, 'p1');
    expect(progress.totalTasks).toBe(4);
    expect(progress.doneTasks).toBe(3);
    expect(progress.taskCompletion).toBe(75);
    expect(progress.milestoneCompletion).toBe(50);
    expect(progress.completion).toBe(Math.round(75 * 0.7 + 50 * 0.3));

    const empty = progressOf([], [], 'p2');
    expect(empty.completion).toBe(0);
    expect(empty.totalTasks).toBe(0);
  });

  it('falls back to task completion when a project has no milestones', () => {
    const tasks = [makeTask({ id: 't1', projectId: 'p1', status: 'DONE' })];
    expect(progressOf(tasks, [], 'p1').completion).toBe(100);
  });
});

describe('Risk Engine (012 section 28)', () => {
  it('flags missed deadlines, blocked tasks, stalls and dependency bottlenecks', () => {
    const tasks = [
      makeTask({ id: 't1', projectId: 'p1', status: 'DONE', updatedAt: NOW - 20 * DAY }),
      makeTask({ id: 't2', projectId: 'p1', status: 'BLOCKED', updatedAt: NOW - 20 * DAY }),
      makeTask({ id: 't3', projectId: 'p1', dueDate: NOW - 3 * DAY, updatedAt: NOW - 20 * DAY }),
    ];
    const milestones = [makeMilestone({ id: 'm1', projectId: 'p1', targetDate: NOW - DAY })];
    const dependencies: TaskDependency[] = [
      { id: 'd1', sourceTaskId: 't3', targetTaskId: 't2', type: 'BLOCKS', createdAt: NOW },
    ];
    const risk = assessRisk(tasks, milestones, dependencies, 'p1', NOW);
    const kinds = risk.findings.map((finding) => finding.kind);
    expect(kinds).toContain('MISSED_DEADLINE');
    expect(kinds).toContain('BLOCKED_TASK');
    expect(kinds).toContain('STALLED_PROJECT');
    expect(kinds).toContain('DEPENDENCY_BOTTLENECK');
    expect(risk.score).toBeGreaterThan(0);
  });

  it('stays quiet on a healthy project', () => {
    const tasks = [
      makeTask({ id: 't1', projectId: 'p1', status: 'DONE' }),
      makeTask({ id: 't2', projectId: 'p1', status: 'IN_PROGRESS', dueDate: NOW + 5 * DAY }),
    ];
    const risk = assessRisk(tasks, [], [], 'p1', NOW);
    expect(risk.findings).toHaveLength(0);
    expect(risk.score).toBe(0);
  });
});

describe('Project Health Score (012 section 37)', () => {
  it('scores a completed project HEALTHY and a blocked one lower', () => {
    const done = [makeTask({ id: 't1', projectId: 'p1', status: 'DONE' })];
    const progress = progressOf(done, [], 'p1');
    const healthy = computeHealth(done, [], [], progress, 'p1', NOW);
    expect(healthy.category).toBe('HEALTHY');
    expect(healthy.score).toBe(100);

    const blocked = [makeTask({ id: 't2', projectId: 'p1', status: 'BLOCKED' })];
    const blockedProgress = progressOf(blocked, [], 'p1');
    const report = computeHealth(blocked, [], [], blockedProgress, 'p1', NOW);
    expect(report.score).toBeLessThan(healthy.score);
    expect(report.factors.blockedWork).toBe(1);
  });
});

describe('Kanban Engine (012 section 19)', () => {
  it('renders the 012 section 11 workflow as ordered columns', () => {
    const board = buildBoard([
      makeTask({ id: 't1', projectId: 'p1', status: 'BACKLOG', position: 2 }),
      makeTask({ id: 't2', projectId: 'p1', status: 'BACKLOG', position: 1 }),
      makeTask({ id: 't3', projectId: 'p1', status: 'IN_PROGRESS', position: 1 }),
    ]);
    expect(BOARD_STATUSES).toEqual([
      'BACKLOG', 'READY', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'TESTING', 'DONE',
    ]);
    expect(board.map((column) => column.status)).toEqual([...BOARD_STATUSES]);
    expect(board[0]!.tasks.map((task) => task.id)).toEqual(['t2', 't1']);
    expect(board[2]!.tasks.map((task) => task.id)).toEqual(['t3']);
  });

  it('excludes archived tasks from the board', () => {
    const board = buildBoard([
      makeTask({ id: 't1', projectId: 'p1', status: 'DONE' }),
      makeTask({ id: 't2', projectId: 'p1', status: 'DONE', deletedAt: NOW }),
    ]);
    expect(board[6]!.tasks).toHaveLength(1);
  });
});

describe('Dependency Engine (012 sections 14-15)', () => {
  it('computes readiness from scheduling edges only', () => {
    const tasks = [
      makeTask({ id: 't1', projectId: 'p1', status: 'DONE' }),
      makeTask({ id: 't2', projectId: 'p1', status: 'IN_PROGRESS' }),
      makeTask({ id: 't3', projectId: 'p1', status: 'BACKLOG' }),
    ];
    const dependencies: TaskDependency[] = [
      { id: 'd1', sourceTaskId: 't1', targetTaskId: 't3', type: 'BLOCKS', createdAt: NOW },
      { id: 'd2', sourceTaskId: 't2', targetTaskId: 't3', type: 'REQUIRES', createdAt: NOW },
      { id: 'd3', sourceTaskId: 't1', targetTaskId: 't2', type: 'RELATED', createdAt: NOW },
    ];
    const readiness = readinessMap(tasks, dependencies);
    expect(readiness.get('t1')).toBe(true);
    expect(readiness.get('t2')).toBe(true);
    expect(readiness.get('t3')).toBe(false);
  });

  it('detects cycles and rejects closing edges', () => {
    const dependencies: TaskDependency[] = [
      { id: 'd1', sourceTaskId: 'a', targetTaskId: 'b', type: 'BLOCKS', createdAt: NOW },
      { id: 'd2', sourceTaskId: 'b', targetTaskId: 'c', type: 'BLOCKS', createdAt: NOW },
    ];
    expect(createsCycle(dependencies, 'c', 'a')).toBe(true);
    expect(createsCycle(dependencies, 'a', 'c')).toBe(false);
  });
});

describe('Roadmap Engine (012 section 17)', () => {
  it('groups milestones, sprints and tasks into monthly buckets', () => {
    const tasks = [makeTask({ id: 't1', projectId: 'p1', dueDate: Date.UTC(2026, 2, 20) })];
    const milestones = [
      makeMilestone({ id: 'm1', projectId: 'p1', targetDate: Date.UTC(2026, 2, 10) }),
      makeMilestone({ id: 'm2', projectId: 'p1', targetDate: Date.UTC(2026, 3, 15) }),
    ];
    const sprints = [makeSprint({ id: 's1', projectId: 'p1', startDate: Date.UTC(2026, 2, 2), endDate: Date.UTC(2026, 2, 15) })];
    const roadmap = buildRoadmap(tasks, milestones, sprints, 'p1', 'MONTHLY');
    expect(roadmap.granularity).toBe('MONTHLY');
    expect(roadmap.groups.map((group) => group.key)).toEqual(['2026-03', '2026-04']);
    const march = roadmap.groups[0]!;
    expect(march.milestones.map((milestone) => milestone.id)).toEqual(['m1']);
    expect(march.sprints.map((sprint) => sprint.id)).toEqual(['s1']);
    expect(march.tasks.map((task) => task.id)).toEqual(['t1']);
  });

  it('collapses to one current bucket without anchors; quarters and weeks also group', () => {
    const roadmap = buildRoadmap([], [], [], 'p1', 'MONTHLY');
    expect(roadmap.groups).toHaveLength(1);

    const quarters = buildRoadmap(
      [makeTask({ id: 't1', projectId: 'p1', dueDate: Date.UTC(2026, 0, 10) })],
      [makeMilestone({ id: 'm1', projectId: 'p1', targetDate: Date.UTC(2026, 4, 10) })],
      [],
      'p1',
      'QUARTERLY',
    );
    expect(quarters.groups.map((group) => group.key)).toEqual(['2026-Q1', '2026-Q2']);

    const weeks = buildRoadmap(
      [makeTask({ id: 't1', projectId: 'p1', dueDate: Date.UTC(2026, 2, 16) })],
      [],
      [],
      'p1',
      'WEEKLY',
    );
    expect(weeks.groups).toHaveLength(1);
    expect(weeks.groups[0]!.label).toMatch(/^Week of /);
  });
});

describe('Sprint Engine analytics (012 section 18)', () => {
  it('computes velocity, burndown and completion rate over the window', () => {
    const sprint = makeSprint({ id: 's1', projectId: 'p1', startDate: NOW - 3 * DAY, endDate: NOW + 4 * DAY });
    const tasks = [
      makeTask({ id: 't1', projectId: 'p1', status: 'DONE', updatedAt: NOW - 2 * DAY }),
      makeTask({ id: 't2', projectId: 'p1', status: 'DONE', updatedAt: NOW - DAY }),
      makeTask({ id: 't3', projectId: 'p1', status: 'IN_PROGRESS', updatedAt: NOW }),
    ];
    const analytics = sprintAnalytics(sprint, tasks, NOW);
    expect(analytics.totalTasks).toBe(3);
    expect(analytics.doneTasks).toBe(2);
    expect(analytics.completionRate).toBe(67);
    expect(analytics.velocity).toBeCloseTo(0.5, 1);
    // Day 0 closes at startDate + 1d: t1 (done at -2d) already burned down.
    expect(analytics.burndown[0]).toBe(2);
    expect(analytics.burndown[analytics.burndown.length - 1]).toBe(1);
  });
});

describe('ProjectEngine over the port', () => {
  it('runs the full lifecycle through the in-memory port (Project Lifecycle Operational)', async () => {
    const data: ProjectDataPort = new InMemoryProjectDataPort();
    const engine = new ProjectEngine({ data, now: () => NOW });

    await data.createProject({ id: 'p1', name: 'Aurora launch', status: 'ACTIVE' });
    await data.createTask({ id: 't1', projectId: 'p1', title: 'Design schema', status: 'DONE' });
    await data.createTask({ id: 't2', projectId: 'p1', title: 'Ship API', status: 'IN_PROGRESS' });
    await data.createMilestone({ id: 'm1', projectId: 'p1', title: 'MVP', status: 'REACHED' });

    const progress = await engine.computeProgress('p1');
    expect(progress.taskCompletion).toBe(50);
    expect(progress.milestoneCompletion).toBe(100);

    const health = await engine.computeHealth('p1');
    expect(health.category).toBe('HEALTHY');

    const board = await engine.buildBoard('p1');
    expect(board[0]!.tasks).toHaveLength(0);
    expect(board[2]!.tasks.map((task) => task.id)).toEqual(['t2']);

    const roadmap = await engine.buildRoadmap('p1', 'MONTHLY');
    expect(roadmap.groups.length).toBeGreaterThanOrEqual(1);

    const stats = await engine.stats();
    expect(stats.totalProjects).toBe(1);
    expect(stats.doneTasks).toBe(1);

    const ready = await engine.isReady('t2');
    expect(ready).toBe(true);
  });
});
