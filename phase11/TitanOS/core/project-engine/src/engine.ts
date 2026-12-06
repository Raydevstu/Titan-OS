/**
 * ProjectEngine - the Phase 9 work orchestration domain logic
 * (012-Project-and-Work-Management-Engine-Spec; 016 Phase 9: Projects,
 * Tasks, Milestones, Kanban, Roadmap, Dependencies).
 *
 * Pure functions over the ProjectDataPort swap point - no storage, no
 * React: the Progress Engine (012 section 27), the Risk Engine
 * (section 28), the Project Health Score (section 37), the Kanban
 * board model (section 19), the Roadmap Engine (section 17) and the
 * Sprint analytics (section 18) all read the port the shell resolves
 * (SQLite repositories or the in-memory port).
 */
import type {
  BoardColumn,
  EpochMs,
  Milestone,
  ProjectDataPort,
  ProjectHealthReport,
  ProjectProgress,
  RiskFinding,
  RiskReport,
  Roadmap,
  RoadmapGranularity,
  RoadmapGroup,
  Sprint,
  SprintAnalytics,
  Task,
  TaskDependency,
  TaskStatus,
} from '@titan/types';

/** Days without task movement before a project counts as stalled (012 section 28). */
export const STALLED_AFTER_DAYS = 14;

/** Dependency edges that constrain scheduling (012 section 14). */
const SCHEDULING_TYPES = new Set(['BLOCKS', 'REQUIRES']);

/** Task workflow order (012 section 11); the Kanban column set. */
export const BOARD_STATUSES: readonly TaskStatus[] = [
  'BACKLOG',
  'READY',
  'IN_PROGRESS',
  'BLOCKED',
  'REVIEW',
  'TESTING',
  'DONE',
];

const BOARD_TITLES: Readonly<Record<TaskStatus, string>> = {
  BACKLOG: 'Backlog',
  READY: 'Ready',
  IN_PROGRESS: 'In Progress',
  BLOCKED: 'Blocked',
  REVIEW: 'Review',
  TESTING: 'Testing',
  DONE: 'Done',
  ARCHIVED: 'Archived',
};

const DAY_MS = 86_400_000;

export interface ProjectEngineOptions {
  readonly data: ProjectDataPort;
  /** Clock injection for deterministic tests. */
  readonly now?: () => EpochMs;
}

export class ProjectEngine {
  private readonly data: ProjectDataPort;
  private readonly now: () => EpochMs;

  constructor(options: ProjectEngineOptions) {
    this.data = options.data;
    this.now = options.now ?? (() => Date.now());
  }

  // ------------------------------------------------------------------
  // Progress Engine (012 section 27)
  // ------------------------------------------------------------------

  /**
   * Compute the progress blend: tasks 70%, milestones 30% (012
   * section 27: Completed Tasks, Task Weight, Milestones). Done =
   * status DONE (ARCHIVED excluded from the denominator because it is
   * removed work, not completed work).
   */
  async computeProgress(projectId: string): Promise<ProjectProgress> {
    const [tasks, milestones] = await Promise.all([
      this.data.listTasks({ projectId }),
      this.data.listMilestones(projectId),
    ]);
    return progressOf(tasks, milestones, projectId);
  }

  // ------------------------------------------------------------------
  // Risk Engine (012 section 28)
  // ------------------------------------------------------------------

  /**
   * Identify risks automatically: missed deadlines (due dates in the
   * past on open tasks), blocked tasks, stalled projects (no task
   * movement for STALLED_AFTER_DAYS) and dependency bottlenecks
   * (scheduling edges pointing at work that is not done). The score
   * is 0-100 and grows with each finding, capped.
   */
  async assessRisk(projectId: string): Promise<RiskReport> {
    const [tasks, milestones, dependencies] = await Promise.all([
      this.data.listTasks({ projectId }),
      this.data.listMilestones(projectId),
      this.data.listDependencies(projectId),
    ]);
    return assessRisk(tasks, milestones, dependencies, projectId, this.now());
  }

  // ------------------------------------------------------------------
  // Project Health Score (012 section 37)
  // ------------------------------------------------------------------

  /**
   * Health 0-100 from completion rate (55%), blocked work (20%),
   * missed deadlines (15%) and stall (10%); risk is reported
   * alongside. Categories: HEALTHY ≥ 75, WATCH ≥ 55, AT_RISK ≥ 35,
   * CRITICAL below.
   */
  async computeHealth(projectId: string): Promise<ProjectHealthReport> {
    const [tasks, milestones, dependencies, progress] = await Promise.all([
      this.data.listTasks({ projectId }),
      this.data.listMilestones(projectId),
      this.data.listDependencies(projectId),
      this.computeProgress(projectId),
    ]);
    return computeHealth(tasks, milestones, dependencies, progress, projectId, this.now());
  }

  // ------------------------------------------------------------------
  // Kanban Engine (012 section 19)
  // ------------------------------------------------------------------

  /**
   * The board columns for a project (012 section 19: Backlog, Ready,
   * In Progress, Blocked, Review, Testing, Done) with cards ordered
   * by their persisted Kanban position.
   */
  async buildBoard(projectId: string): Promise<readonly BoardColumn[]> {
    const tasks = await this.data.listTasks({ projectId });
    return buildBoard(tasks);
  }

  // ------------------------------------------------------------------
  // Roadmap Engine (012 section 17)
  // ------------------------------------------------------------------

  /**
   * The roadmap timeline grouped by quarter / month / week (012
   * section 17: Quarterly, Monthly, Weekly, Custom). Groups span the
   * earliest item start to the latest due / target date.
   */
  async buildRoadmap(
    projectId: string,
    granularity: RoadmapGranularity = 'MONTHLY',
  ): Promise<Roadmap> {
    const [tasks, milestones, sprints] = await Promise.all([
      this.data.listTasks({ projectId }),
      this.data.listMilestones(projectId),
      this.data.listSprints(projectId),
    ]);
    return buildRoadmap(tasks, milestones, sprints, projectId, granularity);
  }

  // ------------------------------------------------------------------
  // Sprint Engine analytics (012 section 18)
  // ------------------------------------------------------------------

  /** Velocity, burndown, completion rate and throughput of one sprint. */
  async sprintAnalytics(sprint: Sprint): Promise<SprintAnalytics> {
    const tasks = await this.data.listTasks({ sprintId: sprint.id });
    return sprintAnalytics(sprint, tasks, this.now());
  }

  // ------------------------------------------------------------------
  // Dependency Engine (012 sections 14-15)
  // ------------------------------------------------------------------

  /**
   * Whether a task is ready to start: every scheduling dependency
   * (BLOCKS / REQUIRES) that points at it is DONE (012 sections
   * 14-15; the Kanban READY eligibility rule).
   */
  async isReady(taskId: string): Promise<boolean> {
    const task = await this.data.getTask(taskId);
    if (!task) return false;
    const readiness = await this.readinessMap(task.projectId);
    return readiness.get(task.id) ?? false;
  }

  /**
   * Scheduling readiness map for a whole project: taskId -> true when
   * every incoming BLOCKS / REQUIRES edge is satisfied.
   */
  async readinessMap(projectId: string): Promise<ReadonlyMap<string, boolean>> {
    const [tasks, dependencies] = await Promise.all([
      this.data.listTasks({ projectId }),
      this.data.listDependencies(projectId),
    ]);
    return readinessMap(tasks, dependencies);
  }

  /** The engine stats over the port (012 section 30 surfaces). */
  async stats(): Promise<{
    totalProjects: number;
    totalTasks: number;
    doneTasks: number;
    blockedTasks: number;
    totalMilestones: number;
    reachedMilestones: number;
    totalSprints: number;
    activeSprints: number;
  }> {
    const [projects, tasks] = await Promise.all([
      this.data.listProjects({}),
      this.data.listTasks({}),
    ]);
    const [milestones, sprints] = await Promise.all([
      Promise.all(projects.map((project) => this.data.listMilestones(project.id))),
      Promise.all(projects.map((project) => this.data.listSprints(project.id))),
    ]);
    const milestoneList = milestones.flat();
    const sprintList = sprints.flat();
    return {
      totalProjects: projects.length,
      totalTasks: tasks.length,
      doneTasks: tasks.filter((task) => task.status === 'DONE').length,
      blockedTasks: tasks.filter((task) => task.status === 'BLOCKED').length,
      totalMilestones: milestoneList.length,
      reachedMilestones: milestoneList.filter((milestone) => milestone.status === 'REACHED').length,
      totalSprints: sprintList.length,
      activeSprints: sprintList.filter((sprint) => sprint.status === 'ACTIVE').length,
    };
  }
}

// ----------------------------------------------------------------------
// Pure functions (unit-tested without any port)
// ----------------------------------------------------------------------

/** Task + milestone completion blend (012 section 27). */
export function progressOf(
  tasks: readonly Task[],
  milestones: readonly Milestone[],
  projectId: string,
): ProjectProgress {
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((task) => task.status === 'DONE').length;
  const totalMilestones = milestones.length;
  const reachedMilestones = milestones.filter((milestone) => milestone.status === 'REACHED').length;
  const taskCompletion = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);
  const milestoneCompletion =
    totalMilestones === 0 ? 0 : Math.round((reachedMilestones / totalMilestones) * 100);
  const completion =
    totalTasks === 0 && totalMilestones === 0
      ? 0
      : totalMilestones === 0
        ? taskCompletion
        : totalTasks === 0
          ? milestoneCompletion
          : Math.round(taskCompletion * 0.7 + milestoneCompletion * 0.3);
  return {
    projectId,
    totalTasks,
    doneTasks,
    taskCompletion,
    totalMilestones,
    reachedMilestones,
    milestoneCompletion,
    completion,
  };
}

/** Risk scan (012 section 28). Score: each finding type contributes. */
export function assessRisk(
  tasks: readonly Task[],
  milestones: readonly Milestone[],
  dependencies: readonly TaskDependency[],
  projectId: string,
  now: EpochMs,
): RiskReport {
  const findings: RiskFinding[] = [];

  // Missed task deadlines: open work past its due date.
  const missed = tasks.filter(
    (task) =>
      task.dueDate !== null &&
      task.dueDate < now &&
      task.status !== 'DONE' &&
      task.status !== 'ARCHIVED',
  );
  if (missed.length > 0) {
    findings.push({
      kind: 'MISSED_DEADLINE',
      detail: `${missed.length} open ${missed.length === 1 ? 'task is' : 'tasks are'} past the due date`,
      refs: missed.map((task) => task.id),
    });
  }

  // Missed milestone target dates (012 section 28: missed deadlines).
  const missedMilestones = milestones.filter(
    (milestone) =>
      milestone.targetDate !== null && milestone.targetDate < now && milestone.status !== 'REACHED',
  );
  if (missedMilestones.length > 0) {
    findings.push({
      kind: 'MISSED_DEADLINE',
      detail: `${missedMilestones.length} ${missedMilestones.length === 1 ? 'milestone has' : 'milestones have'} passed the target date unreached`,
      refs: missedMilestones.map((milestone) => milestone.id),
    });
  }

  // Blocked tasks.
  const blocked = tasks.filter((task) => task.status === 'BLOCKED');
  if (blocked.length > 0) {
    findings.push({
      kind: 'BLOCKED_TASK',
      detail: `${blocked.length} ${blocked.length === 1 ? 'task is' : 'tasks are'} blocked`,
      refs: blocked.map((task) => task.id),
    });
  }

  // Stalled project: no task updated recently (012 section 28).
  const latest = tasks.reduce((max, task) => Math.max(max, task.updatedAt), 0);
  if (tasks.length > 0 && now - latest > STALLED_AFTER_DAYS * DAY_MS) {
    findings.push({
      kind: 'STALLED_PROJECT',
      detail: `no task movement for over ${STALLED_AFTER_DAYS} days`,
      refs: [],
    });
  }

  // Dependency bottlenecks: scheduling edges pointing at open work.
  const doneIds = new Set(tasks.filter((task) => task.status === 'DONE').map((task) => task.id));
  const bottlenecks = dependencies.filter(
    (edge) =>
      SCHEDULING_TYPES.has(edge.type) &&
      !doneIds.has(edge.sourceTaskId) &&
      tasks.some((task) => task.id === edge.targetTaskId) &&
      tasks.some((task) => task.id === edge.sourceTaskId),
  );
  if (bottlenecks.length > 0) {
    findings.push({
      kind: 'DEPENDENCY_BOTTLENECK',
      detail: `${bottlenecks.length} scheduling ${bottlenecks.length === 1 ? 'dependency waits' : 'dependencies wait'} on open work`,
      refs: bottlenecks.map((edge) => edge.sourceTaskId),
    });
  }

  const score = Math.min(100, findings.length * 25 + (missed.length + blocked.length > 4 ? 10 : 0));
  return { projectId, score, findings };
}

/** Health score and category (012 section 37). */
export function computeHealth(
  tasks: readonly Task[],
  milestones: readonly Milestone[],
  dependencies: readonly TaskDependency[],
  progress: ProjectProgress,
  projectId: string,
  now: EpochMs,
): ProjectHealthReport {
  const risk = assessRisk(tasks, milestones, dependencies, projectId, now);
  const blocked = tasks.filter((task) => task.status === 'BLOCKED').length;
  const missed =
    risk.findings.filter((finding) => finding.kind === 'MISSED_DEADLINE')
      .reduce((sum, finding) => sum + finding.refs.length, 0);
  const open = tasks.filter((task) => task.status !== 'DONE' && task.status !== 'ARCHIVED').length;
  const blockedRatio = open === 0 ? 0 : blocked / open;
  const missedRatio = open === 0 ? 0 : Math.min(1, missed / Math.max(1, open));
  const stalled = risk.findings.some((finding) => finding.kind === 'STALLED_PROJECT');
  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        progress.completion * 0.55 +
          (1 - blockedRatio) * 100 * 0.2 +
          (1 - missedRatio) * 100 * 0.15 +
          (stalled ? 0 : 100) * 0.1,
      ),
    ),
  );
  const category: ProjectHealthReport['category'] =
    score >= 75 ? 'HEALTHY' : score >= 55 ? 'WATCH' : score >= 35 ? 'AT_RISK' : 'CRITICAL';
  return {
    projectId,
    score,
    category,
    factors: {
      completionRate: progress.completion,
      blockedWork: blocked,
      riskScore: risk.score,
      missedDeadlines: missed,
    },
  };
}

/** Kanban columns ordered by the 012 section 11 workflow; archived (soft-deleted) tasks never board. */
export function buildBoard(tasks: readonly Task[]): readonly BoardColumn[] {
  const live = tasks.filter((task) => task.deletedAt === null);
  return BOARD_STATUSES.map((status) => ({
    status,
    title: BOARD_TITLES[status],
    tasks: live
      .filter((task) => task.status === status)
      .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt),
  }));
}

/** Roadmap timeline groups (012 section 17). */
export function buildRoadmap(
  tasks: readonly Task[],
  milestones: readonly Milestone[],
  sprints: readonly Sprint[],
  projectId: string,
  granularity: RoadmapGranularity,
): Roadmap {
  const anchors: { date: EpochMs; add: (group: RoadmapGroup) => RoadmapGroup }[] = [];
  for (const task of tasks) {
    if (task.dueDate !== null) {
      anchors.push({ date: task.dueDate, add: (group) => ({ ...group, tasks: [...group.tasks, task] }) });
    }
  }
  for (const milestone of milestones) {
    if (milestone.targetDate !== null) {
      anchors.push({
        date: milestone.targetDate,
        add: (group) => ({ ...group, milestones: [...group.milestones, milestone] }),
      });
    }
  }
  for (const sprint of sprints) {
    anchors.push({ date: sprint.startDate, add: (group) => ({ ...group, sprints: [...group.sprints, sprint] }) });
    anchors.push({ date: sprint.endDate, add: (group) => ({ ...group, sprints: [...group.sprints, sprint] }) });
  }

  if (anchors.length === 0) {
    const now = Date.now();
    anchors.push({ date: now, add: (group) => group });
    const bounds = groupBounds(now, granularity);
    return {
      projectId,
      granularity,
      groups: [{ key: bounds.key, label: bounds.label, startDate: bounds.start, endDate: bounds.end, milestones: [], sprints: [], tasks: [] }],
    };
  }

  const anchorsSorted = [...anchors].sort((a, b) => a.date - b.date);
  const first = startOfUnit(anchorsSorted[0]!.date, granularity);
  const last = startOfUnit(anchorsSorted[anchorsSorted.length - 1]!.date, granularity);

  const groups: RoadmapGroup[] = [];
  for (let cursor = first; cursor <= last; cursor = nextUnit(cursor, granularity)) {
    const bounds = groupBounds(cursor, granularity);
    let group: RoadmapGroup = {
      key: bounds.key,
      label: bounds.label,
      startDate: bounds.start,
      endDate: bounds.end,
      milestones: [],
      sprints: [],
      tasks: [],
    };
    for (const anchor of anchorsSorted) {
      if (anchor.date >= bounds.start && anchor.date < bounds.end) {
        group = anchor.add(group);
      }
    }
    // Deduplicate sprints anchored at both start and end inside one group.
    group = {
      ...group,
      sprints: [...new Map(group.sprints.map((sprint) => [sprint.id, sprint])).values()],
    };
    groups.push(group);
  }
  return { projectId, granularity, groups };
}

/** Sprint analytics (012 section 18): velocity, burndown, throughput. */
export function sprintAnalytics(
  sprint: Sprint,
  tasks: readonly Task[],
  now: EpochMs,
): SprintAnalytics {
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((task) => task.status === 'DONE').length;
  const completionRate = totalTasks === 0 ? 0 : Math.round((doneTasks / totalTasks) * 100);

  const days = Math.max(
    1,
    Math.ceil((sprint.endDate - sprint.startDate) / DAY_MS),
  );
  const dayIndex = (at: EpochMs): number =>
    Math.max(0, Math.min(days - 1, Math.floor((at - sprint.startDate) / DAY_MS)));

  // Velocity: completed tasks per elapsed sprint day (windowed to the day).
  const elapsedDays = Math.max(1, dayIndex(Math.min(now, sprint.endDate)) + 1);
  const velocity = Math.round((doneTasks / elapsedDays) * 10) / 10;

  // Burndown: remaining work at the end of each sprint day (012
  // section 18). Done timestamps partition the window.
  const burndown: number[] = [];
  for (let day = 0; day < days; day += 1) {
    const endOfDay = sprint.startDate + (day + 1) * DAY_MS;
    const completedByDay = tasks.filter(
      (task) => task.status === 'DONE' && task.updatedAt <= endOfDay,
    ).length;
    burndown.push(totalTasks - completedByDay);
  }
  const throughput = doneTasks;
  return { sprintId: sprint.id, totalTasks, doneTasks, completionRate, velocity, burndown, throughput };
}

/** Scheduling-edge satisfaction map (012 sections 14-15). */
export function readinessMap(
  tasks: readonly Task[],
  dependencies: readonly TaskDependency[],
): ReadonlyMap<string, boolean> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const done = new Set(tasks.filter((task) => task.status === 'DONE').map((task) => task.id));
  const result = new Map<string, boolean>();
  for (const task of tasks) {
    result.set(
      task.id,
      dependencies
        .filter(
          (edge) =>
            edge.targetTaskId === task.id &&
            SCHEDULING_TYPES.has(edge.type) &&
            byId.has(edge.sourceTaskId),
        )
        .every((edge) => done.has(edge.sourceTaskId)),
    );
  }
  return result;
}

/** Whether one task's scheduling dependencies are satisfied. */
export function isTaskReady(
  task: Task,
  dependencies: readonly TaskDependency[],
  doneIds: ReadonlySet<string>,
): boolean {
  return dependencies
    .filter(
      (edge) => edge.targetTaskId === task.id && SCHEDULING_TYPES.has(edge.type),
    )
    .every((edge) => doneIds.has(edge.sourceTaskId));
}

/** Whether adding source → target creates a cycle (012 section 15). */
export function createsCycle(
  dependencies: readonly TaskDependency[],
  sourceTaskId: string,
  targetTaskId: string,
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const edge of dependencies) {
    if (!SCHEDULING_TYPES.has(edge.type)) continue;
    const list = adjacency.get(edge.sourceTaskId) ?? [];
    list.push(edge.targetTaskId);
    adjacency.set(edge.sourceTaskId, list);
  }
  // Adding source → target cycles when target already reaches source.
  const visited = new Set<string>([targetTaskId]);
  const queue = [targetTaskId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (current === sourceTaskId) return true;
    for (const next of adjacency.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

// ----------------------------------------------------------------------
// Roadmap unit math
// ----------------------------------------------------------------------

function startOfUnit(date: EpochMs, granularity: RoadmapGranularity): EpochMs {
  const at = new Date(date);
  if (granularity === 'WEEKLY') {
    const day = at.getUTCDay();
    at.setUTCDate(at.getUTCDate() - ((day + 6) % 7)); // Monday start
    at.setUTCHours(0, 0, 0, 0);
    return at.getTime();
  }
  at.setUTCDate(1);
  at.setUTCHours(0, 0, 0, 0);
  return at.getTime();
}

function nextUnit(date: EpochMs, granularity: RoadmapGranularity): EpochMs {
  const at = new Date(date);
  if (granularity === 'WEEKLY') {
    at.setUTCDate(at.getUTCDate() + 7);
    return at.getTime();
  }
  if (granularity === 'MONTHLY') {
    at.setUTCMonth(at.getUTCMonth() + 1);
    return at.getTime();
  }
  at.setUTCMonth(at.getUTCMonth() + 3);
  return at.getTime();
}

function groupBounds(date: EpochMs, granularity: RoadmapGranularity): {
  key: string;
  label: string;
  start: EpochMs;
  end: EpochMs;
} {
  const at = new Date(date);
  if (granularity === 'WEEKLY') {
    const start = startOfUnit(date, granularity);
    const label = `Week of ${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
    return { key: label, label, start, end: start + 7 * DAY_MS };
  }
  const monthStart = startOfUnit(date, 'MONTHLY');
  if (granularity === 'MONTHLY') {
    const label = `${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
    return {
      key: `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}`,
      label,
      start: monthStart,
      end: nextUnit(monthStart, 'MONTHLY'),
    };
  }
  const quarter = Math.floor(at.getUTCMonth() / 3);
  const label = `Q${quarter + 1} ${at.getUTCFullYear()}`;
  return {
    key: `${at.getUTCFullYear()}-Q${quarter + 1}`,
    label,
    start: monthStart,
    end: nextUnit(monthStart, 'QUARTERLY'),
  };
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
