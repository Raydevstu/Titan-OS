import type { AgentCapability, AgentDefinition } from '@titan/types';
import type { AgentRegistry } from './registry';

/**
 * TaskRouter - decides which agent receives a delegation (016-MVP-
 * Implementation-Roadmap Phase 10: Task Router).
 *
 * Scoring model (deterministic, explainable):
 *  - an explicit preferred agent gets +5 (the user's pick wins ties)
 *  - +3 per capability the objective's keywords imply the agent has
 *  - -1 per active run on that agent (load balancing)
 *  - disabled agents and agents at their maxConcurrentRuns are skipped
 * The highest score wins; ties break on registration order so routing
 * is reproducible.
 */

/** Objective keywords implying each capability domain. */
export const CAPABILITY_KEYWORDS: Readonly<Record<AgentCapability, readonly string[]>> = {
  RESEARCH: [
    'research', 'find', 'investigate', 'analyze', 'gather', 'study', 'explore',
    'summarize', 'survey', 'what is', 'look up', 'search',
  ],
  BUILD: [
    'build', 'create', 'implement', 'fix', 'add', 'write', 'develop', 'make',
    'refactor', 'ship', 'construct', 'assemble', 'prepare',
  ],
  MEMORY: [
    'remember', 'store', 'capture', 'memorize', 'link', 'recall', 'note down',
    'save this', 'retain', 'record',
  ],
  MONITORING: [
    'monitor', 'watch', 'health', 'track', 'observe', 'alert', 'status',
    'check system', 'diagnose', 'sample',
  ],
};

/** Explicit-agent preference bonus. */
export const PREFERRED_AGENT_BONUS = 5;

/** Score per matching capability keyword domain. */
export const CAPABILITY_MATCH_SCORE = 3;

/** Load-balancing penalty per active run. */
export const ACTIVE_RUN_PENALTY = 1;

/** Capability domains implied by the objective text (keyword scan). */
export function inferCapabilities(objective: string): readonly AgentCapability[] {
  const haystack = objective.toLowerCase();
  const matches: { capability: AgentCapability; hits: number }[] = [];
  for (const [capability, keywords] of Object.entries(CAPABILITY_KEYWORDS) as [
    AgentCapability,
    readonly string[],
  ][]) {
    let hits = 0;
    for (const keyword of keywords) {
      if (haystack.includes(keyword)) hits += 1;
    }
    if (hits > 0) matches.push({ capability, hits });
  }
  return matches
    .sort((a, b) => b.hits - a.hits || a.capability.localeCompare(b.capability))
    .map((match) => match.capability);
}

/** Routing decision with the full score table (observable + testable). */
export interface RouteOutcome {
  readonly ok: boolean;
  readonly agentId: string | null;
  readonly reason: string;
  readonly scores: readonly { readonly agentId: string; readonly score: number }[];
}

/** Active runs per agent id (the load snapshot). */
export type RouterLoad = ReadonlyMap<string, number>;

export class TaskRouter {
  constructor(private readonly registry: AgentRegistry) {}

  /**
   * Route an objective to an agent. When the objective implies specific
   * capabilities, only specialists in those capabilities are eligible;
   * the explicit preferred agent (the user's pick) bypasses the gate but
   * still respects enablement and capacity. Generic objectives fall
   * back to every enabled agent so the least-loaded one wins.
   */
  route(objective: string, load: RouterLoad, preferredAgentId?: string): RouteOutcome {
    const enabled = this.registry.listEnabled();
    if (enabled.length === 0) {
      return { ok: false, agentId: null, reason: 'no agents are enabled', scores: [] };
    }

    const inferred = inferCapabilities(objective);
    const candidates: { agent: AgentDefinition; score: number }[] = [];
    let capabilityEligible = 0;
    for (const agent of enabled) {
      const active = load.get(agent.id) ?? 0;
      const preferred = preferredAgentId !== undefined && preferredAgentId === agent.id;
      const matches =
        inferred.length === 0 ||
        preferred ||
        agent.capabilities.some((cap) => inferred.includes(cap));
      if (!matches) continue;
      capabilityEligible += 1;
      if (active >= agent.maxConcurrentRuns) {
        continue; // at capacity; never over-schedule an agent
      }
      let score = -active * ACTIVE_RUN_PENALTY;
      if (preferred) {
        score += PREFERRED_AGENT_BONUS;
      }
      if (inferred.length > 0) {
        score += agent.capabilities.filter((cap) => inferred.includes(cap)).length * CAPABILITY_MATCH_SCORE;
      } else {
        // Generic objective: every candidate stays in play at the base
        // score so the least-loaded agent wins.
        score += 1;
      }
      candidates.push({ agent, score });
    }

    if (candidates.length === 0) {
      if (capabilityEligible === 0) {
        return {
          ok: false,
          agentId: null,
          reason: `no enabled agent provides the ${inferred.join('/')} capability`,
          scores: [],
        };
      }
      return {
        ok: false,
        agentId: null,
        reason: 'every enabled agent is at its concurrency limit',
        scores: [],
      };
    }

    const ranked = candidates.sort(
      (a, b) => b.score - a.score || a.agent.id.localeCompare(b.agent.id),
    );
    const winner = ranked[0];
    if (!winner) {
      return { ok: false, agentId: null, reason: 'ranking produced no winner', scores: [] };
    }
    const inferredNote =
      inferred.length > 0 ? `capabilities ${inferred.join('/')}` : 'least-loaded fallback';
    return {
      ok: true,
      agentId: winner.agent.id,
      reason: `${winner.agent.name} won (${inferredNote}; score ${winner.score})`,
      scores: ranked.map((entry) => ({ agentId: entry.agent.id, score: entry.score })),
    };
  }
}
