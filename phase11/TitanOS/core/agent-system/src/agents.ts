import type {
  AgentDefinition,
  AgentPriority,
  MemorySearchHit,
  Project,
  Task,
  TaskPriority,
} from '@titan/types';
import type { AgentExecution } from './runtime';

/**
 * The four initial agents (016-MVP-Implementation-Roadmap Phase 10:
 * Research, Builder, Memory, Monitoring). Every agent performs REAL
 * platform actions through the AgentToolkitPort: the Research agent
 * queries the memory engine / notes / tasks, the Builder agent creates
 * and readies real work items, the Memory agent captures + links real
 * memories and triggers reflection, the Monitoring agent samples the
 * live health pipeline. No simulated outputs.
 */

/** Task priority matching the delegation priority ladder. */
const PRIORITY_TO_TASK: Readonly<Record<AgentPriority, TaskPriority>> = {
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  NORMAL: 'MEDIUM',
  LOW: 'LOW',
};

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** Factory: the built-in registry definitions (timestamps from the caller). */
export function builtInAgents(now: number): readonly AgentDefinition[] {
  return [
    {
      id: 'titan.agent.research',
      name: 'Research Agent',
      description:
        'Investigates an objective across the memory engine, notes and tasks, then files a research summary artifact.',
      capabilities: ['RESEARCH'],
      model: 'deterministic-planner-v1',
      systemPrompt:
        'You are the Research Agent. Decompose the objective, query every knowledge source, correlate the findings and report a research summary artifact.',
      maxConcurrentRuns: 2,
      enabled: true,
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'titan.agent.builder',
      name: 'Builder Agent',
      description:
        'Turns an objective into work: creates a real task in the target project (or a fresh one) and moves it to READY on the Kanban board.',
      capabilities: ['BUILD'],
      model: 'deterministic-planner-v1',
      systemPrompt:
        'You are the Builder Agent. Resolve the target project, create the work item, move it to READY and verify the outcome.',
      maxConcurrentRuns: 2,
      enabled: true,
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'titan.agent.memory',
      name: 'Memory Agent',
      description:
        'Captures the objective into the agentic memory engine, links it into the knowledge graph and runs a reflection pass.',
      capabilities: ['MEMORY'],
      model: 'deterministic-planner-v1',
      systemPrompt:
        'You are the Memory Agent. Find related memories, capture the objective, link the graph and reflect.',
      maxConcurrentRuns: 2,
      enabled: true,
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'titan.agent.monitoring',
      name: 'Monitoring Agent',
      description:
        'Samples the live system health, computes metric trends from the monitoring history and files a health report.',
      capabilities: ['MONITORING'],
      model: 'deterministic-planner-v1',
      systemPrompt:
        'You are the Monitoring Agent. Sample health, collect history, flag risk factors and report a health artifact.',
      maxConcurrentRuns: 2,
      enabled: true,
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

// -------------------------------------------------------------------
// Research Agent
// -------------------------------------------------------------------

export const researchExecution: AgentExecution = async (emit, env) => {
  const { goal, toolkit } = env;
  const terms = goal.objective
    .toLowerCase()
    .split(/[^a-z0-9+#.-]+/)
    .filter((token) => token.length >= 3)
    .slice(0, 8);
  const query = terms.join(' ') || goal.objective;

  await emit.plan(
    'Decompose the objective',
    `Investigate "${truncate(goal.objective, 80)}" across memories, notes and tasks; keywords: ${terms.join(', ') || '(whole objective)'}.`,
  );

  const memoryHits = await emit.act(
    'Search the memory engine',
    `Semantic recall for "${truncate(query, 60)}"`,
    () => toolkit.searchMemories(query, 8),
  );

  const noteHits = await emit.act(
    'Search notes',
    `Full-text notes for "${truncate(query, 60)}"`,
    () => toolkit.searchNotes(query, 5),
  );

  const taskHits = await emit.act(
    'Search tasks',
    `Work items for "${truncate(query, 60)}"`,
    () => toolkit.searchTasks(query, 5),
  );

  await emit.observe(
    'Correlate the findings',
    `${memoryHits.length + noteHits.length + taskHits.length} source(s) across the three stores`,
  );

  await emit.report(
    'File the research summary',
    `${memoryHits.length} memories · ${noteHits.length} notes · ${taskHits.length} tasks`,
    {
      kind: 'RESEARCH_SUMMARY',
      title: `Research: ${truncate(goal.objective, 90)}`,
      content: JSON.stringify(
        {
          objective: goal.objective,
          query,
          memories: memoryHits.map((hit) => ({
            id: hit.memory.id,
            title: hit.memory.title,
            type: hit.memory.type,
            score: Number(hit.score.toFixed(3)),
          })),
          notes: noteHits.map((note) => ({ id: note.id, title: note.title })),
          tasks: taskHits.map((task) => ({
            id: task.id,
            title: task.title,
            status: task.status,
            projectId: task.projectId,
          })),
        },
        null,
        2,
      ),
    },
  );

  return `Research complete: ${memoryHits.length} memories, ${noteHits.length} notes and ${taskHits.length} tasks found for "${truncate(goal.objective, 60)}".`;
};

// -------------------------------------------------------------------
// Builder Agent
// -------------------------------------------------------------------

export const builderExecution: AgentExecution = async (emit, env) => {
  const { goal, toolkit } = env;

  await emit.plan(
    'Resolve the target project',
    goal.projectId
      ? 'The goal pins a project; create the work item there.'
      : 'No pinned project; use the first ACTIVE project, or create "Agent Workspace".',
  );

  const chosen = await emit.act(
    'Resolve the target project',
    'Project that receives the work item',
    async (): Promise<Project> => {
      const projects = await toolkit.listProjects(100);
      const pinned = goal.projectId ? projects.find((entry) => entry.id === goal.projectId) : null;
      const active = projects.find((entry) => entry.status === 'ACTIVE');
      const existing = pinned ?? active;
      if (existing) return existing;
      const created = await toolkit.createProject({
        name: 'Agent Workspace',
        description: 'Created by the Builder agent for delegated work.',
      });
      if (!created) {
        throw new Error('no project available and the workspace project could not be created');
      }
      return created;
    },
  );

  const createdTask = await emit.act(
    'Create the work item',
    `Task in "${chosen.name}" for "${truncate(goal.objective, 70)}"`,
    async (): Promise<Task> => {
      const task = await toolkit.createTask({
        projectId: chosen.id,
        title: truncate(goal.objective, 200),
        description: 'Delegated to the Builder agent (016 Phase 10).',
        priority: PRIORITY_TO_TASK[goal.priority],
      });
      if (!task) throw new Error('task creation was rejected by the project engine');
      return task;
    },
  );

  const movedTask = await emit.act(
    'Move the task to READY',
    `Kanban: ${createdTask.status} -> READY`,
    async (): Promise<Task> => {
      const moved = await toolkit.moveTask(createdTask.id, 'READY');
      if (!moved) throw new Error('the task could not be moved on the board');
      return moved;
    },
  );

  const verified = await emit.observe(
    'Verify the work item',
    'Read the task back from the project engine',
    async () => toolkit.getTask(movedTask.id),
  );

  await emit.report('File the build outcome', `Task ${createdTask.id} in project ${chosen.name}`, {
    kind: 'TASK_OUTCOME',
    title: `Built: ${truncate(goal.objective, 90)}`,
    content: JSON.stringify(
      {
        projectId: chosen.id,
        projectName: chosen.name,
        taskId: createdTask.id,
        taskTitle: createdTask.title,
        status: verified?.status ?? movedTask.status,
      },
      null,
      2,
    ),
  });

  return `Created task "${truncate(createdTask.title, 60)}" in project "${chosen.name}" and moved it to ${verified?.status ?? movedTask.status}.`;
};

// -------------------------------------------------------------------
// Memory Agent
// -------------------------------------------------------------------

export const memoryExecution: AgentExecution = async (emit, env) => {
  const { goal, toolkit } = env;

  await emit.plan(
    'Plan the capture',
    'Find related memories, capture the objective, link the knowledge graph and reflect.',
  );

  const related = await emit.act(
    'Find related memories',
    `Semantic recall for "${truncate(goal.objective, 60)}"`,
    () => toolkit.searchMemories(goal.objective, 5),
  );

  const captured = await emit.act(
    'Capture the memory',
    'OBSERVATION of the delegated objective',
    async () => {
      const memory = await toolkit.captureMemory({
        title: truncate(goal.objective, 120),
        content: goal.objective,
        type: 'OBSERVATION',
        tags: ['agent', 'delegated'],
      });
      if (!memory) throw new Error('the memory engine rejected the capture');
      return memory;
    },
  );

  const topRelated = related.length > 0 ? (related[0] as MemorySearchHit) : null;
  const linkedTo =
    topRelated !== null
      ? await emit.act('Link the knowledge graph', 'RELATED_TO the top related memory', async () => {
          const link = await toolkit.linkMemories(captured.id, topRelated.memory.id, 'RELATED_TO');
          if (!link) throw new Error('the graph link was rejected');
          return topRelated.memory.id;
        })
      : null;

  const insights = await emit.observe('Reflect on the graph', 'Run a reflection pass', () =>
    toolkit.reflect(),
  );

  await emit.report(
    'File the memory snapshot',
    `Memory ${captured.id} (+${linkedTo !== null ? 1 : 0} link(s), ${insights.length} insight(s))`,
    {
      kind: 'MEMORY_SNAPSHOT',
      title: `Remembered: ${truncate(goal.objective, 90)}`,
      content: JSON.stringify(
        {
          memoryId: captured.id,
          title: truncate(goal.objective, 120),
          linkedTo,
          relatedFound: related.length,
          insights: insights.map((insight) => ({
            id: insight.id,
            kind: insight.kind,
            title: insight.title,
          })),
        },
        null,
        2,
      ),
    },
  );

  return `Captured the objective (${linkedTo !== null ? 1 : 0} link(s), ${insights.length} insight(s) from reflection).`;
};

// -------------------------------------------------------------------
// Monitoring Agent
// -------------------------------------------------------------------

export const monitoringExecution: AgentExecution = async (emit, env) => {
  const { goal, toolkit } = env;

  await emit.plan(
    'Plan the health sweep',
    'Sample the live health score, collect metric history, flag risk factors and report.',
  );

  const health = await emit.act('Sample system health', 'Live health from the monitoring engine', async () => {
    const sampled = await toolkit.healthSnapshot();
    if (!sampled) throw new Error('the monitoring pipeline is not running');
    return sampled;
  });
  const healthLine = `score ${health.score} (${health.status})`;

  const history = await emit.act(
    'Collect metric history',
    'Recent samples from the monitoring pipeline',
    () => toolkit.monitoringHistory(30),
  );

  const cpuValues = history
    .map((sample) => sample.cpu.usagePercent)
    .filter((value): value is number => typeof value === 'number');
  const cpuAverage =
    cpuValues.length > 0
      ? Math.round((cpuValues.reduce((sum, value) => sum + value, 0) / cpuValues.length) * 10) / 10
      : null;
  const ramValues = history
    .map((sample) =>
      sample.memory.usageMb !== null && sample.memory.totalMb
        ? (sample.memory.usageMb / sample.memory.totalMb) * 100
        : null,
    )
    .filter((value): value is number => typeof value === 'number');
  const ramAverage =
    ramValues.length > 0
      ? Math.round((ramValues.reduce((sum, value) => sum + value, 0) / ramValues.length) * 10) / 10
      : null;

  const flagged = await emit.observe('Flag risk factors', 'Health factors at warn / critical', () =>
    health.factors.filter((factor) => factor.score < 70),
  );
  const findings =
    flagged.length > 0 ? flagged.map((factor) => `${factor.label} ${factor.score}`).join(', ') : 'none';

  await emit.report(
    'File the health report',
    `${healthLine}${findings !== 'none' ? `; attention: ${findings}` : ''}`,
    {
      kind: 'HEALTH_REPORT',
      title: `Health: ${truncate(goal.objective, 60)} — ${healthLine}`,
      content: JSON.stringify(
        {
          health: {
            score: health.score,
            status: health.status,
            evaluatedAt: health.evaluatedAt,
          },
          samples: history.length,
          cpuAveragePercent: cpuAverage,
          ramAveragePercent: ramAverage,
          factors: health.factors.map((factor) => ({
            label: factor.label,
            score: factor.score,
            detail: factor.detail,
          })),
        },
        null,
        2,
      ),
    },
  );

  return `System health ${health.score} (${health.status}); ${flagged.length === 0 ? 'no factors need attention' : `attention: ${findings}`}.`;
};

/** All built-in executions keyed by agent id. */
export function builtInExecutions(): Readonly<Record<string, AgentExecution>> {
  return {
    'titan.agent.research': researchExecution,
    'titan.agent.builder': builderExecution,
    'titan.agent.memory': memoryExecution,
    'titan.agent.monitoring': monitoringExecution,
  };
}
