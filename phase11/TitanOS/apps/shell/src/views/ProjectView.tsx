import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  Gauge,
  Link2,
  Plus,
  Rocket,
  Save,
  Sparkles,
  Target,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  ProjectCategory,
  ProjectPriority,
  ProjectStatus,
  TaskDependencyType,
  TaskPriority,
  TaskStatus,
  TaskType,
} from '@titan/types';
import { Badge, Button, Panel } from '@titan/ui';
import { useProjectStore } from '../stores/project-store';

/**
 * ProjectView - the Project Engine app (016 Phase 9: Projects, Tasks,
 * Milestones, Kanban, Roadmap, Dependencies; acceptance: Project
 * Lifecycle Operational). Projects tab: the project rail with the
 * detail editor, milestones, sprints and decision capture. Board tab:
 * the Kanban columns with drag-and-drop task cards, dependencies and
 * agent assignments. Roadmap tab: the grouped timeline. Intelligence
 * tab: progress, health, risk findings, sprint velocity and the
 * project memories captured through the Phase 8 engine. All writes
 * flow through the project store -> project service -> engine ->
 * repositories (007 section 2).
 */

const PROJECT_STATUSES: readonly ProjectStatus[] = [
  'DRAFT', 'PLANNED', 'ACTIVE', 'BLOCKED', 'PAUSED', 'COMPLETED', 'ARCHIVED',
];
const PROJECT_PRIORITIES: readonly ProjectPriority[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const PROJECT_CATEGORIES: readonly ProjectCategory[] = [
  'SOFTWARE', 'RESEARCH', 'BUSINESS', 'PERSONAL', 'KNOWLEDGE', 'OPERATIONS', 'INFRASTRUCTURE',
];
const TASK_PRIORITIES: readonly TaskPriority[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'TRIVIAL'];
const TASK_TYPES: readonly TaskType[] = [
  'FEATURE', 'BUG', 'RESEARCH', 'IMPROVEMENT', 'DOCUMENTATION', 'REFACTOR', 'TESTING', 'INFRASTRUCTURE',
];
const DEPENDENCY_TYPES: readonly TaskDependencyType[] = [
  'BLOCKS', 'REQUIRES', 'RELATED', 'DUPLICATES', 'SUBTASK_OF',
];

/** The board workflow order (012 section 11) rendered by the Board tab. */
const BOARD_COLUMNS: readonly TaskStatus[] = [
  'BACKLOG', 'READY', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'TESTING', 'DONE',
];

const STATUS_VARIANT: Readonly<Record<string, 'default' | 'secondary' | 'success' | 'outline' | 'destructive'>> = {
  DRAFT: 'secondary',
  PLANNED: 'secondary',
  ACTIVE: 'default',
  BLOCKED: 'destructive',
  PAUSED: 'secondary',
  COMPLETED: 'success',
  ARCHIVED: 'outline',
  DONE: 'success',
  REACHED: 'success',
};

function formatDate(epoch: number | null): string {
  if (epoch === null) return '—';
  return new Date(epoch).toISOString().slice(0, 10);
}

type Tab = 'projects' | 'board' | 'roadmap' | 'intelligence';

export function ProjectView() {
  const projects = useProjectStore((state) => state.projects);
  const loaded = useProjectStore((state) => state.loaded);
  const error = useProjectStore((state) => state.error);
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const activeTaskId = useProjectStore((state) => state.activeTaskId);
  const tasks = useProjectStore((state) => state.tasks);
  const sprints = useProjectStore((state) => state.sprints);
  const board = useProjectStore((state) => state.board);
  const roadmap = useProjectStore((state) => state.roadmap);
  const granularity = useProjectStore((state) => state.granularity);
  const progress = useProjectStore((state) => state.progress);
  const health = useProjectStore((state) => state.health);
  const risk = useProjectStore((state) => state.risk);
  const projectMemories = useProjectStore((state) => state.projectMemories);
  const stats = useProjectStore((state) => state.stats);

  const selectProject = useProjectStore((state) => state.selectProject);
  const createProject = useProjectStore((state) => state.createProject);
  const createTask = useProjectStore((state) => state.createTask);
  const moveTask = useProjectStore((state) => state.moveTask);
  const setGranularity = useProjectStore((state) => state.setGranularity);

  const [tab, setTab] = useState<Tab>('projects');

  const activeProject = projects.find((project) => project.id === activeProjectId) ?? null;
  const activeTask = tasks.find((task) => task.id === activeTaskId) ?? null;

  return (
    <div data-testid="project-view" className="flex h-full w-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5">
        <Button
          size="sm"
          data-testid="project-new"
          onClick={() => void createProject({ name: 'Untitled project', status: 'ACTIVE', priority: 'MEDIUM' })}
        >
          <Plus size={14} /> New project
        </Button>
        <div className="flex items-center gap-0.5 rounded-md border border-border p-0.5" role="tablist" aria-label="Project sections">
          {(['projects', 'board', 'roadmap', 'intelligence'] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              data-testid={`project-tab-${entry}`}
              onClick={() => setTab(entry)}
              className={`rounded px-2.5 py-1 text-xs capitalize transition-colors ${
                tab === entry
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {entry}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Badge variant="outline" data-testid="project-count">
            {stats ? `${stats.totalProjects} project${stats.totalProjects === 1 ? '' : 's'}` : '…'}
          </Badge>
          <Badge variant={stats && stats.blockedTasks > 0 ? 'destructive' : 'secondary'}>
            {stats ? `${stats.blockedTasks} blocked` : '…'}
          </Badge>
          <Badge variant="outline">
            {stats ? `${stats.doneTasks}/${stats.totalTasks} done` : '…'}
          </Badge>
        </div>
      </div>

      {error !== null ? (
        <p role="alert" data-testid="project-error" className="border-b border-border bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {!loaded ? <p className="p-4 text-xs text-muted-foreground">Loading projects…</p> : null}

      {/* Projects tab: rail + detail */}
      {tab === 'projects' ? (
        <div className="flex min-h-0 flex-1">
          <div className="flex w-72 shrink-0 flex-col border-r border-border">
            <div className="border-b border-border px-3 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Projects
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto" data-testid="project-rail">
              {projects.length === 0 ? (
                <p className="p-3 text-xs text-muted-foreground">No projects yet — create the first one.</p>
              ) : null}
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  data-testid="project-item"
                  onClick={() => void selectProject(project.id)}
                  className={`block w-full border-b border-border px-3 py-2 text-left transition-colors hover:bg-accent ${
                    project.id === activeProjectId ? 'bg-accent' : ''
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-foreground">{project.name}</span>
                    <Badge variant={STATUS_VARIANT[project.status] ?? 'secondary'}>{project.status.toLowerCase()}</Badge>
                  </span>
                  <span className="mt-1 block truncate text-[11px] text-muted-foreground">
                    {project.category.toLowerCase()} · {project.priority.toLowerCase()} priority
                  </span>
                </button>
              ))}
            </div>
          </div>
          {activeProject !== null ? (
            <ProjectDetail />
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
              Select or create a project.
            </div>
          )}
        </div>
      ) : null}

      {/* Board tab: Kanban columns */}
      {tab === 'board' ? (
        activeProject !== null ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <BoardHeader />
            <div className="scrollbar-thin flex min-h-0 flex-1 items-stretch gap-2 overflow-x-auto p-3">
              {board.map((column) => (
                <div
                  key={column.status}
                  data-testid="board-column"
                  data-status={column.status}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    const taskId = event.dataTransfer.getData('text/task-id');
                    if (taskId.length > 0) void moveTask(taskId, column.status);
                  }}
                  className="flex w-52 shrink-0 flex-col rounded-lg border border-border bg-card/60"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border px-2.5 py-2">
                    <span className="text-[11px] font-semibold text-foreground">{column.title}</span>
                    <Badge variant={column.status === 'DONE' ? 'success' : column.status === 'BLOCKED' ? 'destructive' : 'secondary'}>
                      {column.tasks.length}
                    </Badge>
                  </div>
                  <div className="scrollbar-thin min-h-0 flex-1 space-y-1.5 overflow-y-auto p-1.5">
                    {column.tasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        data-testid="task-card"
                        draggable
                        onDragStart={(event) => event.dataTransfer.setData('text/task-id', task.id)}
                        onClick={() => useProjectStore.getState().selectTask(task.id)}
                        className={`block w-full cursor-grab rounded-md border border-border bg-card p-2 text-left transition-colors hover:border-ring ${
                          task.id === activeTaskId ? 'border-ring' : ''
                        }`}
                      >
                        <span className="flex items-start justify-between gap-1.5">
                          <span className="text-xs font-medium leading-snug text-foreground">{task.title}</span>
                          {task.status === 'DONE' ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-500" /> : null}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-1">
                          <Badge variant={task.priority === 'CRITICAL' ? 'destructive' : task.priority === 'HIGH' ? 'default' : 'secondary'}>
                            {task.priority.toLowerCase()}
                          </Badge>
                          <Badge variant="outline">{task.type.toLowerCase()}</Badge>
                          {task.dueDate !== null ? (
                            <Badge variant={task.dueDate < Date.now() && task.status !== 'DONE' ? 'destructive' : 'outline'}>
                              {formatDate(task.dueDate)}
                            </Badge>
                          ) : null}
                          {task.assignee.length > 0 ? (
                            <Badge variant="outline">{task.assignee}</Badge>
                          ) : null}
                        </span>
                      </button>
                    ))}
                    {column.tasks.length === 0 ? (
                      <p className="px-1 py-2 text-center text-[11px] text-muted-foreground">Empty</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    aria-label={`Add task to ${column.title}`}
                    data-testid={`task-add-${column.status}`}
                    onClick={() => void createTask({ title: 'New task', status: column.status })}
                    className="flex items-center justify-center gap-1 border-t border-border py-1.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <Plus size={12} /> Add task
                  </button>
                </div>
              ))}
            </div>
            {activeTask !== null ? <TaskDetail /> : null}
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
            Select a project to open its board.
          </div>
        )
      ) : null}

      {/* Roadmap tab */}
      {tab === 'roadmap' ? (
        activeProject !== null ? (
          <div className="flex min-h-0 flex-1 flex-col" data-testid="roadmap-view">
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2">
              <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Granularity</span>
              {(['QUARTERLY', 'MONTHLY', 'WEEKLY'] as const).map((entry) => (
                <button
                  key={entry}
                  type="button"
                  data-testid={`roadmap-granularity-${entry}`}
                  onClick={() => void setGranularity(entry)}
                  className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                    granularity === entry
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {entry.toLowerCase()}
                </button>
              ))}
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
              {(roadmap?.groups ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">Nothing scheduled yet — add milestones, sprints or due dates.</p>
              ) : null}
              <div className="space-y-3">
                {(roadmap?.groups ?? []).map((group) => (
                  <Panel key={group.key} className="p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground">{group.label}</p>
                      <span className="text-[10px] text-muted-foreground">
                        {formatDate(group.startDate)} → {formatDate(group.endDate)}
                      </span>
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {group.milestones.map((milestone) => (
                        <p key={milestone.id} data-testid="roadmap-milestone" className="flex items-center gap-1.5 text-xs text-foreground">
                          <Flag size={12} className="text-amber-500" />
                          <span className="font-medium">{milestone.title}</span>
                          <Badge variant={STATUS_VARIANT[milestone.status] ?? 'secondary'}>{milestone.status.toLowerCase()}</Badge>
                          <span className="text-muted-foreground">{formatDate(milestone.targetDate)}</span>
                        </p>
                      ))}
                      {group.sprints.map((sprint) => (
                        <p key={sprint.id} data-testid="roadmap-sprint" className="flex items-center gap-1.5 text-xs text-foreground">
                          <Rocket size={12} className="text-sky-500" />
                          <span className="font-medium">{sprint.name}</span>
                          <Badge variant={sprint.status === 'ACTIVE' ? 'default' : 'secondary'}>{sprint.status.toLowerCase()}</Badge>
                          <span className="text-muted-foreground">
                            {formatDate(sprint.startDate)} → {formatDate(sprint.endDate)}
                          </span>
                        </p>
                      ))}
                      {group.tasks.map((task) => (
                        <p key={task.id} data-testid="roadmap-task" className="flex items-center gap-1.5 text-xs text-foreground">
                          <Target size={12} className="text-muted-foreground" />
                          <span className={task.status === 'DONE' ? 'line-through text-muted-foreground' : 'font-medium'}>{task.title}</span>
                          <span className="text-muted-foreground">due {formatDate(task.dueDate)}</span>
                        </p>
                      ))}
                      {group.milestones.length + group.sprints.length + group.tasks.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground">No scheduled items.</p>
                      ) : null}
                    </div>
                  </Panel>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
            Select a project to open its roadmap.
          </div>
        )
      ) : null}

      {/* Intelligence tab */}
      {tab === 'intelligence' ? (
        activeProject !== null ? (
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4" data-testid="intelligence-view">
            <div className="grid gap-3 lg:grid-cols-2">
              <Panel className="p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Gauge size={14} /> Progress (012 section 27)
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" data-testid="progress-bar-track">
                  <div
                    data-testid="progress-bar"
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${progress?.completion ?? 0}%` }}
                  />
                </div>
                <p data-testid="progress-label" className="mt-1.5 text-[11px] text-muted-foreground">
                  {progress
                    ? `${progress.completion}% · tasks ${progress.doneTasks}/${progress.totalTasks} · milestones ${progress.reachedMilestones}/${progress.totalMilestones}`
                    : '…'}
                </p>
              </Panel>
              <Panel className="p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Sparkles size={14} /> Project health (012 section 37)
                </p>
                {health !== null ? (
                  <>
                    <div className="mt-2 flex items-center gap-2">
                      <Badge
                        variant={health.category === 'HEALTHY' ? 'success' : health.category === 'CRITICAL' ? 'destructive' : health.category === 'AT_RISK' ? 'default' : 'secondary'}
                        data-testid="health-category"
                      >
                        {health.category.toLowerCase()}
                      </Badge>
                      <span data-testid="health-score" className="text-sm font-semibold text-foreground">{health.score}/100</span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      completion {health.factors.completionRate}% · blocked {health.factors.blockedWork} · missed {health.factors.missedDeadlines} · risk {health.factors.riskScore}
                    </p>
                  </>
                ) : (
                  <p className="mt-2 text-[11px] text-muted-foreground">…</p>
                )}
              </Panel>
              <Panel className="p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <AlertTriangle size={14} /> Risk findings (012 section 28)
                </p>
                <div className="mt-2 space-y-1" data-testid="risk-findings">
                  {(risk?.findings ?? []).length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">No risks identified.</p>
                  ) : null}
                  {(risk?.findings ?? []).map((finding, index) => (
                    <p key={`${finding.kind}-${index}`} className="flex items-center gap-1.5 text-xs text-foreground">
                      <AlertTriangle size={12} className="text-amber-500" />
                      <Badge variant="outline">{finding.kind.toLowerCase().replace(/_/g, ' ')}</Badge>
                      {finding.detail}
                    </p>
                  ))}
                </div>
              </Panel>
              <Panel className="p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Rocket size={14} /> Sprint velocity (012 section 18)
                </p>
                <div className="mt-2 space-y-1.5" data-testid="sprint-velocity">
                  {sprints.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">No sprints yet.</p>
                  ) : null}
                  {sprints.map((sprint) => (
                    <SprintVelocityRow key={sprint.id} sprintId={sprint.id} name={sprint.name} status={sprint.status} />
                  ))}
                </div>
              </Panel>
              <Panel className="p-3 lg:col-span-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Sparkles size={14} /> Decision log & project memory (012 sections 25-26)
                </p>
                <DecisionForm />
                <div className="mt-2 space-y-1" data-testid="project-memories">
                  {projectMemories.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">No project memories captured yet.</p>
                  ) : null}
                  {projectMemories.map((memory) => (
                    <p key={memory.id} data-testid="project-memory" className="text-xs text-foreground">
                      <Badge variant="outline">{memory.type.toLowerCase()}</Badge>{' '}
                      <span className="font-medium">{memory.title}</span>
                    </p>
                  ))}
                </div>
              </Panel>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
            Select a project to open its intelligence.
          </div>
        )
      ) : null}
    </div>
  );
}

/** The project detail editor + milestones + sprints (Projects tab). */
function ProjectDetail() {
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const projects = useProjectStore((state) => state.projects);
  const milestones = useProjectStore((state) => state.milestones);
  const sprints = useProjectStore((state) => state.sprints);
  const progress = useProjectStore((state) => state.progress);
  const saveProject = useProjectStore((state) => state.saveProject);
  const archiveProject = useProjectStore((state) => state.archiveProject);
  const createMilestone = useProjectStore((state) => state.createMilestone);
  const reachMilestone = useProjectStore((state) => state.reachMilestone);
  const createSprint = useProjectStore((state) => state.createSprint);
  const startSprint = useProjectStore((state) => state.startSprint);
  const completeSprint = useProjectStore((state) => state.completeSprint);

  const project = projects.find((entry) => entry.id === activeProjectId) ?? null;
  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? 'DRAFT');
  const [priority, setPriority] = useState<ProjectPriority>(project?.priority ?? 'MEDIUM');
  const [category, setCategory] = useState<ProjectCategory>(project?.category ?? 'SOFTWARE');
  const [owner, setOwner] = useState(project?.owner ?? '');
  const [milestoneTitle, setMilestoneTitle] = useState('');
  const [milestoneDate, setMilestoneDate] = useState('');
  const [sprintName, setSprintName] = useState('');
  const [sprintStart, setSprintStart] = useState(new Date().toISOString().slice(0, 10));
  const [sprintEnd, setSprintEnd] = useState(new Date(Date.now() + 13 * 86_400_000).toISOString().slice(0, 10));

  useEffect(() => {
    setName(project?.name ?? '');
    setDescription(project?.description ?? '');
    setStatus(project?.status ?? 'DRAFT');
    setPriority(project?.priority ?? 'MEDIUM');
    setCategory(project?.category ?? 'SOFTWARE');
    setOwner(project?.owner ?? '');
  }, [project?.id, project?.name, project?.description, project?.status, project?.priority, project?.category, project?.owner]);

  if (project === null) return null;

  const dirty =
    name !== project.name ||
    description !== project.description ||
    status !== project.status ||
    priority !== project.priority ||
    category !== project.category ||
    owner !== project.owner;

  return (
    <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
      <Panel className="p-3">
        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Project details (012 section 6)</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-muted-foreground">
            Name
            <input
              data-testid="project-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Owner
            <input
              data-testid="project-owner"
              value={owner}
              onChange={(event) => setOwner(event.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Status
            <select
              data-testid="project-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as ProjectStatus)}
              className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              {PROJECT_STATUSES.map((entry) => (
                <option key={entry} value={entry}>{entry.toLowerCase()}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Priority
            <select
              data-testid="project-priority"
              value={priority}
              onChange={(event) => setPriority(event.target.value as ProjectPriority)}
              className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              {PROJECT_PRIORITIES.map((entry) => (
                <option key={entry} value={entry}>{entry.toLowerCase()}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Category
            <select
              data-testid="project-category"
              value={category}
              onChange={(event) => setCategory(event.target.value as ProjectCategory)}
              className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              {PROJECT_CATEGORIES.map((entry) => (
                <option key={entry} value={entry}>{entry.toLowerCase()}</option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <p className="text-[11px] text-muted-foreground">
              {progress ? `${progress.completion}% complete · ${progress.doneTasks}/${progress.totalTasks} tasks` : '…'}
            </p>
          </div>
          <label className="text-xs text-muted-foreground sm:col-span-2">
            Description
            <textarea
              data-testid="project-description"
              value={description}
              rows={2}
              onChange={(event) => setDescription(event.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button
            size="sm"
            data-testid="project-save"
            disabled={!dirty}
            onClick={() =>
              void saveProject(project.id, {
                name: name.trim().length > 0 ? name.trim() : 'Untitled project',
                description,
                status,
                priority,
                category,
                owner,
              })
            }
          >
            <Save size={14} /> Save
          </Button>
          <Button
            size="sm"
            variant="outline"
            data-testid="project-archive"
            onClick={() => void archiveProject(project.id)}
          >
            <Trash2 size={14} /> Archive
          </Button>
        </div>
      </Panel>

      {/* Milestones (012 section 16) */}
      <Panel className="mt-3 p-3">
        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Milestones (012 section 16)</p>
        <div className="mt-2 space-y-1" data-testid="milestone-list">
          {milestones.length === 0 ? <p className="text-[11px] text-muted-foreground">No milestones yet.</p> : null}
          {milestones.map((milestone) => (
            <p key={milestone.id} data-testid="milestone-item" className="flex items-center gap-1.5 text-xs text-foreground">
              <Flag size={12} className="text-amber-500" />
              <span className="font-medium">{milestone.title}</span>
              <span className="text-muted-foreground">{formatDate(milestone.targetDate)}</span>
              <Badge variant={STATUS_VARIANT[milestone.status] ?? 'secondary'}>{milestone.status.toLowerCase()}</Badge>
              {milestone.status !== 'REACHED' ? (
                <button
                  type="button"
                  data-testid="milestone-reach"
                  onClick={() => void reachMilestone(milestone.id)}
                  className="ml-auto rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  Mark reached
                </button>
              ) : null}
            </p>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            data-testid="milestone-title"
            value={milestoneTitle}
            placeholder="Milestone title"
            onChange={(event) => setMilestoneTitle(event.target.value)}
            className="h-7 min-w-40 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <input
            data-testid="milestone-date"
            type="date"
            value={milestoneDate}
            onChange={(event) => setMilestoneDate(event.target.value)}
            className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <Button
            size="sm"
            variant="outline"
            data-testid="milestone-create"
            disabled={milestoneTitle.trim().length === 0}
            onClick={() => {
              void createMilestone({
                title: milestoneTitle.trim(),
                targetDate: milestoneDate.length > 0 ? new Date(milestoneDate).getTime() : null,
              });
              setMilestoneTitle('');
              setMilestoneDate('');
            }}
          >
            <Plus size={12} /> Add milestone
          </Button>
        </div>
      </Panel>

      {/* Sprints (012 section 18) */}
      <Panel className="mt-3 p-3">
        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Sprints (012 section 18)</p>
        <div className="mt-2 space-y-1" data-testid="sprint-list">
          {sprints.length === 0 ? <p className="text-[11px] text-muted-foreground">No sprints yet.</p> : null}
          {sprints.map((sprint) => (
            <p key={sprint.id} data-testid="sprint-item" className="flex items-center gap-1.5 text-xs text-foreground">
              <Rocket size={12} className="text-sky-500" />
              <span className="font-medium">{sprint.name}</span>
              <span className="text-muted-foreground">
                {formatDate(sprint.startDate)} → {formatDate(sprint.endDate)}
              </span>
              <Badge variant={sprint.status === 'ACTIVE' ? 'default' : sprint.status === 'COMPLETED' ? 'success' : 'secondary'}>
                {sprint.status.toLowerCase()}
              </Badge>
              {sprint.status === 'PLANNED' ? (
                <button
                  type="button"
                  data-testid="sprint-start"
                  onClick={() => void startSprint(sprint.id)}
                  className="ml-auto rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  Start
                </button>
              ) : null}
              {sprint.status === 'ACTIVE' ? (
                <button
                  type="button"
                  data-testid="sprint-complete"
                  onClick={() => void completeSprint(sprint.id)}
                  className="ml-auto rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  Complete
                </button>
              ) : null}
            </p>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            data-testid="sprint-name"
            value={sprintName}
            placeholder="Sprint name"
            onChange={(event) => setSprintName(event.target.value)}
            className="h-7 min-w-40 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <input
            data-testid="sprint-start-date"
            type="date"
            value={sprintStart}
            onChange={(event) => setSprintStart(event.target.value)}
            className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <input
            data-testid="sprint-end-date"
            type="date"
            value={sprintEnd}
            onChange={(event) => setSprintEnd(event.target.value)}
            className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <Button
            size="sm"
            variant="outline"
            data-testid="sprint-create"
            disabled={sprintName.trim().length === 0}
            onClick={() => {
              void createSprint({
                name: sprintName.trim(),
                startDate: new Date(sprintStart).getTime(),
                endDate: new Date(sprintEnd).getTime() + 86_399_000,
              });
              setSprintName('');
            }}
          >
            <Plus size={12} /> Add sprint
          </Button>
        </div>
      </Panel>
    </div>
  );
}

/** The active project header for the Board tab + the New Task form. */
function BoardHeader() {
  const projects = useProjectStore((state) => state.projects);
  const activeProjectId = useProjectStore((state) => state.activeProjectId);
  const selectProject = useProjectStore((state) => state.selectProject);
  const createTask = useProjectStore((state) => state.createTask);
  const [title, setTitle] = useState('');
  const project = projects.find((entry) => entry.id === activeProjectId) ?? null;
  if (project === null) return null;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
      <select
        data-testid="board-project"
        value={project.id}
        aria-label="Board project"
        onChange={(event) => void selectProject(event.target.value)}
        className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
      >
        {projects.map((entry) => (
          <option key={entry.id} value={entry.id}>{entry.name}</option>
        ))}
      </select>
      <Badge variant={STATUS_VARIANT[project.status] ?? 'secondary'}>{project.status.toLowerCase()}</Badge>
      <input
        data-testid="task-new-title"
        value={title}
        placeholder="New task title…"
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && title.trim().length > 0) {
            void createTask({ title: title.trim() });
            setTitle('');
          }
        }}
        className="ml-auto h-7 w-64 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
      />
      <Button
        size="sm"
        data-testid="task-new"
        disabled={title.trim().length === 0}
        onClick={() => {
          void createTask({ title: title.trim() });
          setTitle('');
        }}
      >
        <Plus size={12} /> Add task
      </Button>
    </div>
  );
}

/** The selected task's editor: workflow, metadata, dependencies, agent assignments. */
function TaskDetail() {
  const tasks = useProjectStore((state) => state.tasks);
  const activeTaskId = useProjectStore((state) => state.activeTaskId);
  const sprints = useProjectStore((state) => state.sprints);
  const milestones = useProjectStore((state) => state.milestones);
  const dependencies = useProjectStore((state) => state.dependencies);
  const assignments = useProjectStore((state) => state.assignments);
  const saveTask = useProjectStore((state) => state.saveTask);
  const moveTask = useProjectStore((state) => state.moveTask);
  const archiveTask = useProjectStore((state) => state.archiveTask);
  const addDependency = useProjectStore((state) => state.addDependency);
  const removeDependency = useProjectStore((state) => state.removeDependency);
  const assignAgent = useProjectStore((state) => state.assignAgent);
  const removeAssignment = useProjectStore((state) => state.removeAssignment);

  const task = tasks.find((entry) => entry.id === activeTaskId) ?? null;
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'MEDIUM');
  const [type, setType] = useState<TaskType>(task?.type ?? 'FEATURE');
  const [assignee, setAssignee] = useState(task?.assignee ?? '');
  const [estimate, setEstimate] = useState(task?.estimate !== null && task?.estimate !== undefined ? String(task.estimate) : '');
  const [dueDate, setDueDate] = useState(task?.dueDate !== null && task?.dueDate !== undefined ? new Date(task.dueDate).toISOString().slice(0, 10) : '');
  const [sprintId, setSprintId] = useState(task?.sprintId ?? '');
  const [milestoneId, setMilestoneId] = useState(task?.milestoneId ?? '');
  const [dependencyTarget, setDependencyTarget] = useState('');
  const [dependencyType, setDependencyType] = useState<TaskDependencyType>('BLOCKS');
  const [agentId, setAgentId] = useState('');
  const [agentInstructions, setAgentInstructions] = useState('');

  useEffect(() => {
    setTitle(task?.title ?? '');
    setDescription(task?.description ?? '');
    setPriority(task?.priority ?? 'MEDIUM');
    setType(task?.type ?? 'FEATURE');
    setAssignee(task?.assignee ?? '');
    setEstimate(task?.estimate !== null && task?.estimate !== undefined ? String(task.estimate) : '');
    setDueDate(task?.dueDate !== null && task?.dueDate !== undefined ? new Date(task.dueDate).toISOString().slice(0, 10) : '');
    setSprintId(task?.sprintId ?? '');
    setMilestoneId(task?.milestoneId ?? '');
    setDependencyTarget('');
    setAgentId('');
    setAgentInstructions('');
  }, [task?.id, task?.title, task?.description, task?.priority, task?.type, task?.assignee, task?.estimate, task?.dueDate, task?.sprintId, task?.milestoneId]);

  if (task === null) return null;

  const columnIndex = BOARD_COLUMNS.indexOf(task.status);
  const dirty =
    title !== task.title ||
    description !== task.description ||
    priority !== task.priority ||
    type !== task.type ||
    assignee !== task.assignee ||
    (estimate.length > 0 ? Number(estimate) : null) !== task.estimate ||
    (dueDate.length > 0 ? new Date(dueDate).getTime() : null) !== task.dueDate ||
    (sprintId.length > 0 ? sprintId : null) !== task.sprintId ||
    (milestoneId.length > 0 ? milestoneId : null) !== task.milestoneId;

  return (
    <div className="shrink-0 border-t border-border bg-card px-4 py-3" data-testid="task-detail">
      <div className="grid gap-2 lg:grid-cols-4">
        {/* Workflow + metadata */}
        <div className="space-y-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Task (012 sections 10-13)</p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Move task left"
              data-testid="task-move-left"
              disabled={columnIndex <= 0}
              onClick={() => void moveTask(task.id, BOARD_COLUMNS[columnIndex - 1]!)}
              className="rounded border border-border p-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
            >
              <ArrowLeft size={12} />
            </button>
            <select
              data-testid="task-status"
              value={task.status}
              aria-label="Task status"
              onChange={(event) => void moveTask(task.id, event.target.value as TaskStatus)}
              className="h-7 flex-1 rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              {BOARD_COLUMNS.map((status) => (
                <option key={status} value={status}>{status.toLowerCase().replace(/_/g, ' ')}</option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Move task right"
              data-testid="task-move-right"
              disabled={columnIndex >= BOARD_COLUMNS.length - 1}
              onClick={() => void moveTask(task.id, BOARD_COLUMNS[columnIndex + 1]!)}
              className="rounded border border-border p-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
            >
              <ArrowRight size={12} />
            </button>
          </div>
          <input
            data-testid="task-title"
            value={title}
            placeholder="Task title"
            onChange={(event) => setTitle(event.target.value)}
            className="h-7 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <textarea
            data-testid="task-description"
            value={description}
            rows={2}
            placeholder="Description"
            onChange={(event) => setDescription(event.target.value)}
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <select
              data-testid="task-priority"
              value={priority}
              aria-label="Task priority"
              onChange={(event) => setPriority(event.target.value as TaskPriority)}
              className="h-7 rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              {TASK_PRIORITIES.map((entry) => (
                <option key={entry} value={entry}>{entry.toLowerCase()}</option>
              ))}
            </select>
            <select
              data-testid="task-type"
              value={type}
              aria-label="Task type"
              onChange={(event) => setType(event.target.value as TaskType)}
              className="h-7 rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              {TASK_TYPES.map((entry) => (
                <option key={entry} value={entry}>{entry.toLowerCase()}</option>
              ))}
            </select>
            <input
              data-testid="task-assignee"
              value={assignee}
              placeholder="Assignee"
              onChange={(event) => setAssignee(event.target.value)}
              className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
            <input
              data-testid="task-estimate"
              value={estimate}
              placeholder="Estimate (h)"
              inputMode="decimal"
              onChange={(event) => setEstimate(event.target.value)}
              className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
            <input
              data-testid="task-due"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
            <select
              data-testid="task-sprint"
              value={sprintId}
              aria-label="Task sprint"
              onChange={(event) => setSprintId(event.target.value)}
              className="h-7 rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">No sprint</option>
              {sprints.map((sprint) => (
                <option key={sprint.id} value={sprint.id}>{sprint.name}</option>
              ))}
            </select>
            <select
              data-testid="task-milestone"
              value={milestoneId}
              aria-label="Task milestone"
              onChange={(event) => setMilestoneId(event.target.value)}
              className="h-7 col-span-2 rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">No milestone</option>
              {milestones.map((milestone) => (
                <option key={milestone.id} value={milestone.id}>{milestone.title}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              data-testid="task-save"
              disabled={!dirty}
              onClick={() =>
                void saveTask(task.id, {
                  title: title.trim().length > 0 ? title.trim() : 'Untitled task',
                  description,
                  priority,
                  type,
                  assignee,
                  estimate: estimate.trim().length > 0 ? Number(estimate) : null,
                  dueDate: dueDate.length > 0 ? new Date(dueDate).getTime() : null,
                  sprintId: sprintId.length > 0 ? sprintId : null,
                  milestoneId: milestoneId.length > 0 ? milestoneId : null,
                })
              }
            >
              <Save size={12} /> Save
            </Button>
            <Button
              size="sm"
              variant="outline"
              data-testid="task-archive"
              onClick={() => void archiveTask(task.id)}
            >
              <Trash2 size={12} /> Archive
            </Button>
          </div>
        </div>

        {/* Dependencies (012 sections 14-15) */}
        <div className="space-y-2">
          <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <Link2 size={12} /> Dependencies (012 sections 14-15)
          </p>
          <div className="space-y-1" data-testid="dependency-list">
            {dependencies.filter((edge) => edge.sourceTaskId === task.id || edge.targetTaskId === task.id).length === 0 ? (
              <p className="text-[11px] text-muted-foreground">No dependencies.</p>
            ) : null}
            {dependencies
              .filter((edge) => edge.sourceTaskId === task.id || edge.targetTaskId === task.id)
              .map((edge) => {
                const source = tasks.find((entry) => entry.id === edge.sourceTaskId);
                const target = tasks.find((entry) => entry.id === edge.targetTaskId);
                return (
                  <p key={edge.id} data-testid="dependency-item" className="flex items-center gap-1 text-xs text-foreground">
                    <Badge variant="outline">{edge.type.toLowerCase()}</Badge>
                    <span className="truncate">
                      {source?.title ?? edge.sourceTaskId.slice(0, 8)} → {target?.title ?? edge.targetTaskId.slice(0, 8)}
                    </span>
                    <button
                      type="button"
                      aria-label="Remove dependency"
                      data-testid="dependency-remove"
                      onClick={() => void removeDependency(edge.id)}
                      className="ml-auto rounded border border-border px-1 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                    >
                      remove
                    </button>
                  </p>
                );
              })}
          </div>
          <select
            data-testid="dependency-target"
            value={dependencyTarget}
            aria-label="Dependency target task"
            onChange={(event) => setDependencyTarget(event.target.value)}
            className="h-7 w-full rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">Depends on…</option>
            {tasks
              .filter((entry) => entry.id !== task.id)
              .map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.title}</option>
              ))}
          </select>
          <select
            data-testid="dependency-type"
            value={dependencyType}
            aria-label="Dependency type"
            onChange={(event) => setDependencyType(event.target.value as TaskDependencyType)}
            className="h-7 w-full rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          >
            {DEPENDENCY_TYPES.map((entry) => (
              <option key={entry} value={entry}>{entry.toLowerCase()}</option>
            ))}
          </select>
          <Button
            size="sm"
            variant="outline"
            data-testid="dependency-add"
            disabled={dependencyTarget.length === 0}
            onClick={() => {
              void addDependency(dependencyTarget, task.id, dependencyType);
              setDependencyTarget('');
            }}
          >
            <Link2 size={12} /> Link
          </Button>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Cycles over BLOCKS / REQUIRES edges are rejected before they reach storage (012 section 15).
          </p>
        </div>

        {/* Agent assignments (012 sections 22-23) */}
        <div className="space-y-2">
          <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <UserPlus size={12} /> Agent assignments (012 sections 22-23)
          </p>
          <div className="space-y-1" data-testid="assignment-list">
            {assignments.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">No agents assigned.</p>
            ) : null}
            {assignments.map((assignment) => (
              <p key={assignment.id} data-testid="assignment-item" className="flex items-center gap-1 text-xs text-foreground">
                <Badge variant="outline">{assignment.agentId}</Badge>
                <span className="truncate text-muted-foreground">{assignment.instructions}</span>
                <button
                  type="button"
                  aria-label="Remove assignment"
                  data-testid="assignment-remove"
                  onClick={() => void removeAssignment(assignment.id)}
                  className="ml-auto rounded border border-border px-1 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  remove
                </button>
              </p>
            ))}
          </div>
          <input
            data-testid="agent-id"
            value={agentId}
            placeholder="Agent id (e.g. research-agent)"
            onChange={(event) => setAgentId(event.target.value)}
            className="h-7 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <textarea
            data-testid="agent-instructions"
            value={agentInstructions}
            rows={2}
            placeholder="Instructions for the agent"
            onChange={(event) => setAgentInstructions(event.target.value)}
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <Button
            size="sm"
            variant="outline"
            data-testid="agent-assign"
            disabled={agentId.trim().length === 0}
            onClick={() => {
              void assignAgent(task.id, agentId.trim(), agentInstructions.trim());
              setAgentId('');
              setAgentInstructions('');
            }}
          >
            <UserPlus size={12} /> Assign
          </Button>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Agents execute in Phase 10; the assignment engine records the intent now.
          </p>
        </div>

        {/* Readiness (012 sections 14-15) */}
        <div className="space-y-2">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Readiness (012 sections 14-15)</p>
          <ReadinessPanel />
        </div>
      </div>
    </div>
  );
}

/** Whether each task's scheduling dependencies are satisfied. */
function ReadinessPanel() {
  const tasks = useProjectStore((state) => state.tasks);
  const dependencies = useProjectStore((state) => state.dependencies);
  const activeTaskId = useProjectStore((state) => state.activeTaskId);
  const doneIds = new Set(tasks.filter((task) => task.status === 'DONE').map((task) => task.id));
  const scheduling = dependencies.filter((edge) => edge.type === 'BLOCKS' || edge.type === 'REQUIRES');

  return (
    <div className="space-y-1" data-testid="readiness-list">
      {tasks.length === 0 ? <p className="text-[11px] text-muted-foreground">No tasks yet.</p> : null}
      {tasks.slice(0, 8).map((task) => {
        const incoming = scheduling.filter((edge) => edge.targetTaskId === task.id);
        const ready = incoming.every((edge) => doneIds.has(edge.sourceTaskId));
        return (
          <p
            key={task.id}
            className={`flex items-center gap-1 text-xs ${task.id === activeTaskId ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}
          >
            {ready || task.status === 'DONE' ? (
              <CheckCircle2 size={12} className="shrink-0 text-emerald-500" />
            ) : (
              <AlertTriangle size={12} className="shrink-0 text-amber-500" />
            )}
            <span className="truncate">{task.title}</span>
            {incoming.length > 0 ? <Badge variant="outline">{incoming.length} dep</Badge> : null}
          </p>
        );
      })}
    </div>
  );
}

/** One sprint's velocity + burndown summary row (Intelligence tab). */
function SprintVelocityRow({ sprintId, name, status }: { sprintId: string; name: string; status: string }) {
  const [analytics, setAnalytics] = useState<{ velocity: number; doneTasks: number; totalTasks: number } | null>(null);
  const service = useProjectStore((state) => state.service);

  useEffect(() => {
    let cancelled = false;
    void service?.sprintAnalytics(sprintId).then((result) => {
      if (!cancelled && result !== null) {
        setAnalytics({ velocity: result.velocity, doneTasks: result.doneTasks, totalTasks: result.totalTasks });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [service, sprintId, status]);

  return (
    <p data-testid="sprint-velocity-item" className="flex items-center gap-2 text-xs text-foreground">
      <span className="w-28 truncate font-medium">{name}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-sky-500 transition-all"
          style={{
            width: analytics && analytics.totalTasks > 0 ? `${Math.round((analytics.doneTasks / analytics.totalTasks) * 100)}%` : '0%',
          }}
        />
      </span>
      <span className="text-muted-foreground">
        {analytics ? `${analytics.doneTasks}/${analytics.totalTasks} · vel ${analytics.velocity}/d` : '…'}
      </span>
    </p>
  );
}

/** The decision capture form (Intelligence tab; 012 sections 25-26). */
function DecisionForm() {
  const recordDecision = useProjectStore((state) => state.recordDecision);
  const [decision, setDecision] = useState('');
  const [rationale, setRationale] = useState('');

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input
        data-testid="decision-text"
        value={decision}
        placeholder="Decision (e.g. SQLite over Postgres)"
        onChange={(event) => setDecision(event.target.value)}
        className="h-7 min-w-48 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
      />
      <input
        data-testid="decision-rationale"
        value={rationale}
        placeholder="Rationale"
        onChange={(event) => setRationale(event.target.value)}
        className="h-7 min-w-48 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
      />
      <Button
        size="sm"
        variant="outline"
        data-testid="decision-record"
        disabled={decision.trim().length === 0}
        onClick={() => {
          void recordDecision(decision.trim(), rationale.trim().length > 0 ? rationale.trim() : 'no rationale recorded');
          setDecision('');
          setRationale('');
        }}
      >
        <Sparkles size={12} /> Record decision
      </Button>
    </div>
  );
}
