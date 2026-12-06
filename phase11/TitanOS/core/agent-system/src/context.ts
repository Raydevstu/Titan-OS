import type {
  AgentContextBundle,
  AgentGoal,
  AgentToolkitPort,
  TitanId,
} from '@titan/types';

/**
 * ContextBuilder - assembles what an agent sees when a run starts
 * (016-MVP-Implementation-Roadmap Phase 10: Context Builder; 010
 * sections 28-29 for the memory slice). Given the goal and the
 * toolkit, it pulls the relevant memories (ranked), notes, tasks and
 * the workspace's projects, plus the live health digest, into one
 * bundle. Everything comes from the live platform - no fabrication.
 */

/** Context sources the builder reads (the toolkit plus a project fetch). */
export interface ContextSources extends AgentToolkitPort {
  getProject(projectId: TitanId): Promise<{ id: TitanId; name: string; status: string } | null>;
}

/** Keywords extracted from an objective (stop-word filtered, ordered). */
export function objectiveKeywords(objective: string): readonly string[] {
  const STOP_WORDS = new Set([
    'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'is',
    'are', 'be', 'this', 'that', 'it', 'at', 'by', 'as', 'my', 'our', 'me',
    'please', 'about', 'into', 'from', 'what', 'how', 'why', 'any', 'all',
  ]);
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const raw of objective.toLowerCase().split(/[^a-z0-9+#.-]+/)) {
    if (raw.length < 3 || STOP_WORDS.has(raw)) continue;
    if (seen.has(raw)) continue;
    seen.add(raw);
    keywords.push(raw);
  }
  return keywords;
}

export class ContextBuilder {
  /**
   * Assemble the context bundle for a run. Failures of individual
   * sources degrade to empty slices (the run proceeds; context is an
   * accelerator, not a dependency).
   */
  async build(goal: AgentGoal, sources: ContextSources): Promise<AgentContextBundle> {
    const query = objectiveKeywords(goal.objective).join(' ') || goal.objective;
    const pinnedProjectId = goal.projectId ?? null;

    const [memoryHits, notes, tasks, projects, health] = await Promise.all([
      sources.searchMemories(query, 5).catch(() => []),
      sources.searchNotes(query, 3).catch(() => []),
      sources.searchTasks(query, 5).catch(() => []),
      pinnedProjectId !== null
        ? (async () => {
            const focused = await sources.getProject(pinnedProjectId).catch(() => null);
            const rest = await sources.listProjects(4).catch(() => []);
            const seen = new Set<string>();
            return [focused, ...rest].filter((project): project is NonNullable<typeof project> => {
              if (!project || seen.has(project.id)) return false;
              seen.add(project.id);
              return true;
            });
          })()
        : sources.listProjects(5).catch(() => []),
      sources.healthSnapshot().catch(() => null),
    ]);

    return {
      goalId: goal.id,
      objective: goal.objective,
      memories: memoryHits.slice(0, 5).map((hit) => ({
        id: hit.memory.id,
        title: hit.memory.title,
        type: hit.memory.type,
        score: hit.score,
      })),
      notes: notes.slice(0, 3).map((note) => ({ id: note.id, title: note.title })),
      tasks: tasks.slice(0, 5).map((task) => ({
        id: task.id,
        projectId: task.projectId,
        title: task.title,
        status: task.status,
      })),
      projects: projects.slice(0, 5).map((project) => ({
        id: project.id,
        name: project.name,
        status: project.status as AgentContextBundle['projects'][number]['status'],
      })),
      health: health ? `health ${health.score} (${health.status.toUpperCase()})` : null,
      builtAt: Date.now(),
    };
  }

  /** One-line digest of the bundle (persisted on the run). */
  digest(bundle: AgentContextBundle): string {
    const parts = [
      `${bundle.memories.length} memories`,
      `${bundle.notes.length} notes`,
      `${bundle.tasks.length} tasks`,
      `${bundle.projects.length} projects`,
    ];
    if (bundle.health !== null) parts.push(bundle.health);
    return parts.join(' · ');
  }
}
