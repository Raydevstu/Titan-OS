import { useState } from 'react';
import {
  Bot,
  CheckCircle2,
  CircleSlash,
  Cpu,
  FileJson,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Square,
} from 'lucide-react';
import type {
  AgentArtifact,
  AgentPriority,
  AgentRun,
  AgentRunStatus,
  AgentSnapshot,
  AgentStep,
} from '@titan/types';
import { Badge, Button, Panel, PanelHeader } from '@titan/ui';
import { useAgentStore } from '../stores/agent-store';

/**
 * AgentsView - the Agent System app (016 Phase 10: Agent Registry,
 * Supervisor, Task Router, Context Builder, Agent Runtime; gate:
 * Agent Delegation Works). Roster tab: the agent registry with live
 * availability and enable toggles. Delegate tab: the goal composer
 * plus the live run console streaming PLAN / ACT / OBSERVE / REPORT
 * steps and artifacts. Runs tab: the persisted run history with step
 * and artifact inspectors. All writes flow through the agent store ->
 * agent service -> supervisor -> Phase 10 repository (007 section 2).
 */

type Tab = 'roster' | 'delegate' | 'runs';

const PRIORITIES: readonly AgentPriority[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'];

const STATUS_TONE: Readonly<Record<AgentRunStatus, string>> = {
  PENDING: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  RUNNING: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
  SUCCEEDED: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  FAILED: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
  CANCELLED: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-400',
};

const STEP_ICON: Readonly<Record<AgentStep['kind'], string>> = {
  PLAN: '▤',
  ACT: '▶',
  OBSERVE: '◎',
  REPORT: '▣',
};

function formatDuration(run: AgentRun): string {
  if (run.startedAt === null || run.completedAt === null) return '—';
  return `${Math.max(1, Math.round((run.completedAt - run.startedAt) / 100) / 10)}s`;
}

function formatTime(epoch: number | null): string {
  return epoch === null ? '—' : new Date(epoch).toLocaleTimeString();
}

/** Render an artifact body per kind (JSON payloads are real run output). */
function ArtifactBody({ artifact }: { artifact: AgentArtifact }) {
  let pretty = artifact.content;
  try {
    pretty = JSON.stringify(JSON.parse(artifact.content), null, 2);
  } catch {
    // Keep the raw string when it is not JSON.
  }
  return (
    <pre className="scrollbar-thin max-h-56 overflow-auto rounded-md bg-muted/60 p-3 text-[11px] leading-relaxed">
      {pretty}
    </pre>
  );
}

function StepRow({ step }: { step: AgentStep }) {
  return (
    <li className="flex items-start gap-2.5 py-1" data-testid="agent-step">
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-semibold ${
          step.status === 'FAILED'
            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
            : 'bg-primary/10 text-primary'
        }`}
        aria-label={`${step.kind} step`}
      >
        {STEP_ICON[step.kind]}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium" data-testid="agent-step-title">
          {step.title}
        </p>
        {step.detail.length > 0 && (
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{step.detail}</p>
        )}
      </div>
      <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground">
        #{step.seq}
      </span>
    </li>
  );
}

function AgentCard({
  snapshot,
  onToggle,
}: {
  snapshot: AgentSnapshot;
  onToggle: (enabled: boolean) => void;
}) {
  const { agent, status, activeRuns, queuedRuns, completedRuns, failedRuns } = snapshot;
  const busy = status === 'BUSY';
  const disabled = status === 'DISABLED';
  return (
    <Panel className="p-4" data-testid="agent-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Bot size={15} className="shrink-0 text-primary" />
            <span className="truncate">{agent.name}</span>
          </p>
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{agent.description}</p>
        </div>
        <Badge
          variant={disabled ? 'secondary' : busy ? 'default' : 'outline'}
          data-testid="agent-status"
        >
          {status}
        </Badge>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {agent.capabilities.map((capability) => (
          <Badge key={capability} variant="outline" className="text-[10px]">
            {capability}
          </Badge>
        ))}
        <Badge variant="outline" className="text-[10px] text-muted-foreground">
          <Cpu size={10} className="mr-1" />
          {agent.model}
        </Badge>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span data-testid="agent-counts">
          {activeRuns} active · {queuedRuns} queued · {completedRuns} done · {failedRuns} failed
        </span>
        <Button
          size="sm"
          variant={disabled ? 'default' : 'outline'}
          onClick={() => onToggle(!agent.enabled)}
          data-testid="agent-toggle"
        >
          {disabled ? <CircleSlash size={13} className="mr-1" /> : <CheckCircle2 size={13} className="mr-1" />}
          {disabled ? 'Enable' : 'Disable'}
        </Button>
      </div>
    </Panel>
  );
}

export function AgentsView() {
  const snapshots = useAgentStore((state) => state.snapshots);
  const runs = useAgentStore((state) => state.runs);
  const stats = useAgentStore((state) => state.stats);
  const loaded = useAgentStore((state) => state.loaded);
  const error = useAgentStore((state) => state.error);
  const activeRunId = useAgentStore((state) => state.activeRunId);
  const activeSteps = useAgentStore((state) => state.activeSteps);
  const activeArtifacts = useAgentStore((state) => state.activeArtifacts);
  const objective = useAgentStore((state) => state.objective);
  const agentId = useAgentStore((state) => state.agentId);
  const priority = useAgentStore((state) => state.priority);
  const delegating = useAgentStore((state) => state.delegating);
  const setObjective = useAgentStore((state) => state.setObjective);
  const setAgentSelection = useAgentStore((state) => state.setAgentSelection);
  const setPriority = useAgentStore((state) => state.setPriority);
  const delegate = useAgentStore((state) => state.delegate);
  const cancel = useAgentStore((state) => state.cancel);
  const toggleAgent = useAgentStore((state) => state.toggleAgent);
  const selectRun = useAgentStore((state) => state.selectRun);
  const refresh = useAgentStore((state) => state.refresh);
  const service = useAgentStore((state) => state.service);

  const [tab, setTab] = useState<Tab>('delegate');

  const activeRun = runs.find((run) => run.id === activeRunId) ?? null;
  const running = activeRun?.status === 'RUNNING';

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5" data-testid="agents-view">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Sparkles size={18} /> Agents
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {stats
                ? `${stats.agents} agents · ${stats.enabledAgents} enabled · ${stats.totalRuns} runs · ${stats.artifacts} artifacts`
                : 'Agent delegation platform (016 Phase 10)'}
            </p>
          </div>
          <Badge variant="outline" data-testid="agent-stats">
            {stats ? `${stats.activeRuns} active · ${stats.queuedRuns} queued` : 'not started'}
          </Badge>
        </header>

        <nav className="flex gap-1 rounded-lg bg-muted/60 p-1" role="tablist" aria-label="Agent views">
          {(
            [
              ['delegate', 'Delegate'],
              ['roster', 'Roster'],
              ['runs', 'Runs'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === key ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
              data-testid={`agent-tab-${key}`}
            >
              {label}
            </button>
          ))}
        </nav>

        {error && (
          <p className="rounded-md bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400" data-testid="agent-error">
            {error}
          </p>
        )}

        {tab === 'roster' && (
          <section className="flex flex-col gap-3">
            {snapshots.map((snapshot) => (
              <AgentCard
                key={snapshot.agent.id}
                snapshot={snapshot}
                onToggle={(enabled) => void toggleAgent(snapshot.agent.id, enabled)}
              />
            ))}
            {loaded && snapshots.length === 0 && (
              <Panel>
                <PanelHeader
                  title="No agents registered"
                  description="The agent platform boots during the agents startup stage."
                />
              </Panel>
            )}
          </section>
        )}

        {tab === 'delegate' && (
          <section className="flex flex-col gap-3">
            <Panel className="p-4">
              <PanelHeader
                title="Delegate a goal"
                description="The Task Router picks the right agent unless you pin one."
              />
              <div className="mt-3 flex flex-col gap-2.5">
                <textarea
                  value={objective}
                  onChange={(event) => setObjective(event.target.value)}
                  placeholder="e.g. Research the Aurora launch timeline, then report what you find"
                  rows={2}
                  className="w-full resize-none rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                  data-testid="agent-objective"
                />
                <div className="flex flex-wrap gap-2">
                  <select
                    value={agentId}
                    onChange={(event) => setAgentSelection(event.target.value)}
                    className="rounded-md border bg-background px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                    aria-label="Agent selection"
                    data-testid="agent-select"
                  >
                    <option value="">Auto-route (Task Router)</option>
                    {snapshots.map((snapshot) => (
                      <option key={snapshot.agent.id} value={snapshot.agent.id}>
                        {snapshot.agent.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={priority}
                    onChange={(event) => setPriority(event.target.value as AgentPriority)}
                    className="rounded-md border bg-background px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-ring"
                    aria-label="Priority"
                    data-testid="agent-priority"
                  >
                    {PRIORITIES.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                  <Button
                    onClick={() => void delegate()}
                    disabled={delegating || objective.trim().length === 0}
                    className="ml-auto"
                    data-testid="agent-delegate"
                  >
                    <Play size={13} className="mr-1" />
                    {delegating ? 'Delegating…' : 'Delegate'}
                  </Button>
                  {activeRun && running && (
                    <Button
                      variant="outline"
                      onClick={() => void cancel(activeRun.id)}
                      data-testid="agent-cancel"
                    >
                      <Square size={13} className="mr-1" />
                      Cancel run
                    </Button>
                  )}
                </div>
              </div>
            </Panel>

            <Panel className="p-4">
              <PanelHeader
                title={activeRun ? `Run console — ${activeRun.objective}` : 'Run console'}
                description={
                  activeRun
                    ? `${activeRun.agentId} · ${activeRun.status} · ${activeRun.contextSummary || 'no context'}`
                    : 'Delegate a goal to watch the runtime stream its phases.'
                }
              />
              {activeRun && (
                <div className="mt-2 flex items-center gap-2">
                  <Badge className={STATUS_TONE[activeRun.status]} data-testid="agent-run-status">
                    {activeRun.status}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    started {formatTime(activeRun.startedAt)} · {formatDuration(activeRun)}
                  </span>
                  {activeRun.resultSummary.length > 0 && (
                    <span className="ml-auto max-w-[24rem] truncate text-xs" data-testid="agent-run-result">
                      {activeRun.resultSummary}
                    </span>
                  )}
                </div>
              )}
              <ol className="mt-3 flex flex-col" data-testid="agent-steps">
                {activeSteps.map((step) => (
                  <StepRow key={step.id} step={step} />
                ))}
              </ol>
              {activeSteps.length === 0 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  No phases recorded yet — steps appear here as the agent runs.
                </p>
              )}
              {activeArtifacts.length > 0 && (
                <div className="mt-4 flex flex-col gap-3" data-testid="agent-artifacts">
                  {activeArtifacts.map((artifact) => (
                    <div key={artifact.id} data-testid="agent-artifact">
                      <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                        <FileJson size={12} className="text-primary" />
                        {artifact.title}
                        <Badge variant="outline" className="text-[10px]">
                          {artifact.kind}
                        </Badge>
                      </p>
                      <ArtifactBody artifact={artifact} />
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </section>
        )}

        {tab === 'runs' && (
          <section className="flex flex-col gap-3">
            <Panel className="p-0">
              <div className="flex items-center justify-between px-4 pt-4">
                <PanelHeader title="Run history" description="Every delegation, persisted with its steps and artifacts." />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => service && void refresh(service)}
                  data-testid="agent-refresh"
                >
                  <RefreshCw size={13} className="mr-1" />
                  Refresh
                </Button>
              </div>
              <div className="flex flex-col px-4 pb-4 pt-2">
                {runs.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No runs yet — delegate a goal from the Delegate tab.
                  </p>
                ) : (
                  runs.map((run) => (
                    <button
                      key={run.id}
                      onClick={() => void selectRun(run.id)}
                      className={`flex items-center gap-3 rounded-md px-3 py-2 text-left transition-colors hover:bg-muted/60 ${
                        run.id === activeRunId ? 'bg-muted/70' : ''
                      }`}
                      data-testid="agent-run"
                    >
                      <Badge className={STATUS_TONE[run.status]}>{run.status}</Badge>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{run.objective}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {run.agentId} · {run.priority} · {formatTime(run.createdAt)}
                        </p>
                      </div>
                      <Search size={13} className="shrink-0 text-muted-foreground" />
                    </button>
                  ))
                )}
              </div>
            </Panel>

            {activeRun && (
              <Panel className="p-4">
                <PanelHeader
                  title={activeRun.objective}
                  description={`${activeRun.agentId} · ${activeRun.status} · ${formatDuration(activeRun)}`}
                />
                {activeRun.error !== null && (
                  <p className="mt-2 rounded-md bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                    {activeRun.error}
                  </p>
                )}
                <ol className="mt-3 flex flex-col">
                  {activeSteps.map((step) => (
                    <StepRow key={step.id} step={step} />
                  ))}
                </ol>
                {activeArtifacts.length > 0 && (
                  <div className="mt-4 flex flex-col gap-3">
                    {activeArtifacts.map((artifact) => (
                      <div key={artifact.id}>
                        <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                          <FileJson size={12} className="text-primary" />
                          {artifact.title}
                          <Badge variant="outline" className="text-[10px]">
                            {artifact.kind}
                          </Badge>
                        </p>
                        <ArtifactBody artifact={artifact} />
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
