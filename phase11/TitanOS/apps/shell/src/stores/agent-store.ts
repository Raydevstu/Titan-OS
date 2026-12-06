import { create } from 'zustand';
import type {
  AgentArtifact,
  AgentPriority,
  AgentRun,
  AgentSnapshot,
  AgentStep,
  AgentSystemStats,
} from '@titan/types';
import type { SupervisorEvent } from '@titan/core-agent-system';
import type { AgentServiceRuntime } from '../services/agent-service';

/**
 * agentStore - the reactive surface for the Agents app (016 Phase 10:
 * Agent Registry, Supervisor, Task Router, Context Builder, Agent
 * Runtime; gate: Agent Delegation Works). Delegations and toggles go
 * through the agent service (supervisor + Phase 10 repository); the
 * store mirrors the roster, the run history, the live run console
 * (steps + artifacts) and the system stats. Supervisor events drive
 * debounced refreshes so the console streams while runs execute.
 */
export interface AgentState {
  readonly snapshots: readonly AgentSnapshot[];
  readonly runs: readonly AgentRun[];
  readonly stats: AgentSystemStats | null;
  readonly loaded: boolean;
  readonly error: string | null;
  /** Wired by refresh(); drives the mutations. */
  readonly service: AgentServiceRuntime | null;
  readonly activeRunId: string | null;
  readonly activeSteps: readonly AgentStep[];
  readonly activeArtifacts: readonly AgentArtifact[];
  /** Delegation composer state. */
  readonly objective: string;
  /** '' = auto-route through the Task Router. */
  readonly agentId: string;
  readonly priority: AgentPriority;
  readonly delegating: boolean;
  refresh(service: AgentServiceRuntime): Promise<void>;
  /** Live console hook: debounced refresh on supervisor transitions. */
  handleSupervisorEvent(event: SupervisorEvent): void;
  setObjective(objective: string): void;
  setAgentSelection(agentId: string): void;
  setPriority(priority: AgentPriority): void;
  delegate(): Promise<{ ok: boolean; runId: string | null; reason: string } | null>;
  cancel(runId: string): Promise<void>;
  toggleAgent(agentId: string, enabled: boolean): Promise<void>;
  selectRun(runId: string | null): Promise<void>;
  reset(): void;
}

/** Debounce window for event-driven refreshes (ms). */
const REFRESH_DEBOUNCE_MS = 80;

export const useAgentStore = create<AgentState>()((set, get) => {
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleRefresh = (): void => {
    const service = get().service;
    if (!service) return;
    if (refreshTimer !== null) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      void get().refresh(service);
    }, REFRESH_DEBOUNCE_MS);
  };

  return {
    snapshots: [],
    runs: [],
    stats: null,
    loaded: false,
    error: null,
    service: null,
    activeRunId: null,
    activeSteps: [],
    activeArtifacts: [],
    objective: '',
    agentId: '',
    priority: 'NORMAL',
    delegating: false,

    refresh: async (service) => {
      try {
        const [snapshots, runs, stats] = await Promise.all([
          service.snapshots(),
          service.listRuns({ limit: 100 }),
          service.stats(),
        ]);
        const activeRunId = get().activeRunId;
        const stillExists = activeRunId !== null && runs.some((run) => run.id === activeRunId);
        const nextActive = stillExists ? activeRunId : (runs[0]?.id ?? null);
        const [steps, artifacts] = nextActive
          ? await Promise.all([service.listSteps(nextActive), service.listArtifacts(nextActive)])
          : [[], []];
        set({
          snapshots,
          runs,
          stats,
          loaded: true,
          service,
          error: null,
          activeRunId: nextActive,
          activeSteps: steps,
          activeArtifacts: artifacts,
        });
      } catch (error) {
        set({ loaded: true, service, error: error instanceof Error ? error.message : String(error) });
      }
    },

    handleSupervisorEvent: () => {
      scheduleRefresh();
    },

    setObjective: (objective) => set({ objective }),
    setAgentSelection: (agentId) => set({ agentId }),
    setPriority: (priority) => set({ priority }),

    delegate: async () => {
      const service = get().service;
      const { objective, agentId, priority } = get();
      if (!service || objective.trim().length === 0) return null;
      set({ delegating: true, error: null });
      try {
        const outcome = await service.delegate(objective.trim(), {
          priority,
          ...(agentId !== '' ? { agentId } : {}),
        });
        if (!outcome.ok) {
          set({ delegating: false, error: outcome.reason });
          return outcome;
        }
        set({
          delegating: false,
          objective: '',
          activeRunId: outcome.runId,
        });
        await get().refresh(service);
        return outcome;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        set({ delegating: false, error: message });
        return null;
      }
    },

    cancel: async (runId) => {
      const service = get().service;
      if (!service) return;
      await service.cancel(runId);
      await get().refresh(service);
    },

    toggleAgent: async (agentId, enabled) => {
      const service = get().service;
      if (!service) return;
      await service.setEnabled(agentId, enabled);
      await get().refresh(service);
    },

    selectRun: async (runId) => {
      const service = get().service;
      if (!service || runId === null) {
        set({ activeRunId: null, activeSteps: [], activeArtifacts: [] });
        return;
      }
      const [steps, artifacts] = await Promise.all([
        service.listSteps(runId),
        service.listArtifacts(runId),
      ]);
      set({ activeRunId: runId, activeSteps: steps, activeArtifacts: artifacts });
    },

    reset: () => {
      if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
      set({
        snapshots: [],
        runs: [],
        stats: null,
        loaded: false,
        error: null,
        service: null,
        activeRunId: null,
        activeSteps: [],
        activeArtifacts: [],
        objective: '',
        agentId: '',
        priority: 'NORMAL',
        delegating: false,
      });
    },
  };
});
