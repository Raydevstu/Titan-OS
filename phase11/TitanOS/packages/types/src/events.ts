import type { EpochMs, TitanId, Unsubscribe } from './common';

/** Event priority model (005-Event-Bus-and-IPC-Spec section 7). */
export type EventPriority = 'low' | 'normal' | 'high' | 'critical';

/** Canonical TitanOS event envelope (005-Event-Bus-and-IPC-Spec section 5). */
export interface TitanEvent<TPayload = unknown> {
  readonly id: TitanId;
  readonly type: string;
  readonly source: string;
  readonly timestamp: EpochMs;
  readonly version: number;
  readonly priority: EventPriority;
  readonly payload: TPayload;
}

export type EventHandler<TPayload = unknown> = (event: TitanEvent<TPayload>) => void;

/** Names of every event TitanOS publishes in Phases 2-10 (005 spec, event catalog). */
export const KNOWN_EVENT_TYPES = [
  // system
  'SYSTEM_STARTING',
  'SYSTEM_READY',
  'SYSTEM_SHUTDOWN',
  'SYSTEM_ERROR',
  'SYSTEM_RECOVERY',
  // workspace
  'WORKSPACE_CREATED',
  'WORKSPACE_LOADED',
  'WORKSPACE_RENAMED',
  'WORKSPACE_DELETED',
  'WORKSPACE_CHANGED',
  'LAYOUT_UPDATED',
  // app / window
  'APP_INSTALLED',
  'APP_OPENED',
  'APP_CLOSED',
  'APP_SUSPENDED',
  'APP_RESUMED',
  'APP_CRASHED',
  'WINDOW_CREATED',
  'WINDOW_DESTROYED',
  'WINDOW_FOCUSED',
  'WINDOW_RESTORED',
  // plugin
  'PLUGIN_INSTALLED',
  'PLUGIN_LOADED',
  'PLUGIN_ACTIVATED',
  'PLUGIN_DISABLED',
  'PLUGIN_UNINSTALLED',
  'PLUGIN_UNLOADED',
  'PLUGIN_FAILED',
  'PLUGIN_PERMISSION_DENIED',
  // notes (Phase 7)
  'NOTE_CREATED',
  'NOTE_UPDATED',
  'NOTE_DELETED',
  'NOTE_VERSION_CREATED',
  // projects / tasks (Phase 9, 012 section 34)
  'PROJECT_CREATED',
  'PROJECT_UPDATED',
  'TASK_CREATED',
  'TASK_UPDATED',
  'TASK_COMPLETED',
  'TASK_ARCHIVED',
  'MILESTONE_CREATED',
  'MILESTONE_REACHED',
  'SPRINT_STARTED',
  'SPRINT_COMPLETED',
  // monitoring (Phase 5)
  'CPU_UPDATED',
  'RAM_UPDATED',
  'DISK_UPDATED',
  'GPU_UPDATED',
  'PROCESS_UPDATED',
  // dashboard (Phase 6)
  'DASHBOARD_CREATED',
  'DASHBOARD_UPDATED',
  'WIDGET_CREATED',
  'WIDGET_UPDATED',
  'LAYOUT_CHANGED',
  'DASHBOARD_EXPORTED',
  // benchmark (Phase 6+)
  'BENCHMARK_STARTED',
  'BENCHMARK_PROGRESS',
  'BENCHMARK_COMPLETED',
  'BENCHMARK_FAILED',
  // ai / memory (Phase 8, 10)
  'PROMPT_SENT',
  'PROMPT_COMPLETED',
  'AGENT_STARTED',
  'AGENT_STOPPED',
  'MEMORY_STORED',
  // agent system (016 Phase 10)
  'AGENT_DELEGATED',
  'AGENT_RUN_COMPLETED',
  'AGENT_RUN_FAILED',
  'AGENT_RUN_CANCELLED',
  'AGENT_STEP_RECORDED',
  'AGENT_ARTIFACT_CREATED',
  // memory engine (010 section 35, Phase 8)
  'MEMORY_CREATED',
  'MEMORY_UPDATED',
  'MEMORY_LINKED',
  'MEMORY_ARCHIVED',
  'INSIGHT_CREATED',
  'REFLECTION_COMPLETED',
  // database (Phase 3 persistence layer)
  'DATABASE_MIGRATED',
  'DATABASE_HEALTH',
  'DATABASE_BACKUP_CREATED',
  'DATABASE_ERROR',
  // shell ui
  'NOTIFICATION_CREATED',
  'SEARCH_STARTED',
  'COMMAND_EXECUTED',
] as const;

export type KnownEventType = (typeof KNOWN_EVENT_TYPES)[number];

/** Default priority routing (005 section 7). */
export const DEFAULT_EVENT_PRIORITIES: Readonly<Record<KnownEventType, EventPriority>> = {
  SYSTEM_STARTING: 'high',
  SYSTEM_READY: 'high',
  SYSTEM_SHUTDOWN: 'critical',
  SYSTEM_ERROR: 'critical',
  // Routine boot-time session recovery marker — not a failure. Downgraded from
  // 'critical' (was flooding the console with SYSTEM_RECOVERY alerts on web runtime).
  SYSTEM_RECOVERY: 'normal',
  WORKSPACE_CREATED: 'normal',
  WORKSPACE_LOADED: 'normal',
  WORKSPACE_RENAMED: 'normal',
  WORKSPACE_DELETED: 'normal',
  WORKSPACE_CHANGED: 'normal',
  LAYOUT_UPDATED: 'low',
  APP_INSTALLED: 'normal',
  APP_OPENED: 'normal',
  APP_CLOSED: 'normal',
  APP_SUSPENDED: 'low',
  APP_RESUMED: 'low',
  APP_CRASHED: 'high',
  WINDOW_CREATED: 'normal',
  WINDOW_DESTROYED: 'normal',
  WINDOW_FOCUSED: 'low',
  WINDOW_RESTORED: 'normal',
  PLUGIN_INSTALLED: 'normal',
  PLUGIN_LOADED: 'normal',
  PLUGIN_ACTIVATED: 'normal',
  PLUGIN_DISABLED: 'normal',
  PLUGIN_UNINSTALLED: 'normal',
  PLUGIN_UNLOADED: 'normal',
  PLUGIN_FAILED: 'high',
  PLUGIN_PERMISSION_DENIED: 'low',
  NOTE_CREATED: 'normal',
  NOTE_UPDATED: 'normal',
  NOTE_DELETED: 'normal',
  NOTE_VERSION_CREATED: 'low',
  PROJECT_CREATED: 'normal',
  PROJECT_UPDATED: 'normal',
  TASK_CREATED: 'normal',
  TASK_UPDATED: 'normal',
  TASK_COMPLETED: 'normal',
  TASK_ARCHIVED: 'low',
  MILESTONE_CREATED: 'normal',
  MILESTONE_REACHED: 'normal',
  SPRINT_STARTED: 'normal',
  SPRINT_COMPLETED: 'normal',
  CPU_UPDATED: 'low',
  RAM_UPDATED: 'low',
  DISK_UPDATED: 'low',
  GPU_UPDATED: 'low',
  PROCESS_UPDATED: 'low',
  DASHBOARD_CREATED: 'normal',
  DASHBOARD_UPDATED: 'normal',
  WIDGET_CREATED: 'normal',
  WIDGET_UPDATED: 'normal',
  LAYOUT_CHANGED: 'low',
  DASHBOARD_EXPORTED: 'low',
  BENCHMARK_STARTED: 'normal',
  BENCHMARK_PROGRESS: 'low',
  BENCHMARK_COMPLETED: 'normal',
  BENCHMARK_FAILED: 'high',
  PROMPT_SENT: 'normal',
  PROMPT_COMPLETED: 'normal',
  AGENT_STARTED: 'normal',
  AGENT_STOPPED: 'normal',
  AGENT_DELEGATED: 'normal',
  AGENT_RUN_COMPLETED: 'normal',
  AGENT_RUN_FAILED: 'high',
  AGENT_RUN_CANCELLED: 'low',
  AGENT_STEP_RECORDED: 'low',
  AGENT_ARTIFACT_CREATED: 'normal',
  MEMORY_STORED: 'normal',
  MEMORY_CREATED: 'normal',
  MEMORY_UPDATED: 'normal',
  MEMORY_LINKED: 'normal',
  MEMORY_ARCHIVED: 'low',
  INSIGHT_CREATED: 'normal',
  REFLECTION_COMPLETED: 'low',
  NOTIFICATION_CREATED: 'normal',
  SEARCH_STARTED: 'low',
  COMMAND_EXECUTED: 'low',
  DATABASE_MIGRATED: 'normal',
  DATABASE_HEALTH: 'normal',
  DATABASE_BACKUP_CREATED: 'low',
  DATABASE_ERROR: 'high',
};

/** Bus statistics surfaced to observability (005 section 26). */
export interface EventBusStats {
  readonly published: number;
  readonly delivered: number;
  readonly deadLettered: number;
  readonly subscriberCount: number;
}

/** Minimal bus contract shared by the SDK and the runtime singleton. */
export interface EventBusLike {
  publish<TPayload>(type: string, payload: TPayload, options?: PublishOptions): TitanEvent<TPayload>;
  subscribe<TPayload>(type: string, handler: EventHandler<TPayload>): Unsubscribe;
  unsubscribe<TPayload>(type: string, handler: EventHandler<TPayload>): void;
  replay(count: number): readonly TitanEvent[];
}

export interface PublishOptions {
  readonly source?: string;
  readonly priority?: EventPriority;
  readonly version?: number;
}
