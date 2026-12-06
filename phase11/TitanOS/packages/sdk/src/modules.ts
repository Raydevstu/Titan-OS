import type {
  AgentArtifact,
  AgentAssignment,
  AgentDefinition,
  AgentPriority,
  AgentRun,
  AgentRunStatus,
  AgentSnapshot,
  AgentStep,
  AgentSystemStats,
  Milestone,
  Project,
  ProjectCategory,
  ProjectHealthReport,
  ProjectPriority,
  ProjectStatus,
  Roadmap,
  RoadmapGranularity,
  Sprint,
  Task,
  TaskDependency,
  TaskDependencyType,
  TaskPriority,
  TaskStatus,
  TaskType,
} from '@titan/types';
import type {
  EventBusLike,
  Insight,
  InstallStage,
  LogEntry,
  LogLevel,
  MarketplaceInstall,
  MarketplaceListing,
  MarketplaceQuery,
  MarketplaceRating,
  MarketplaceRatingSummary,
  MarketplaceUpdateCheck,
  MarketplaceValidationReport,
  Memory,
  MemoryEngineStats,
  MemoryGraphEdge,
  MemoryGraphNode,
  MemoryRelationshipType,
  MemoryRetention,
  MemorySearchHit,
  MemorySearchMode,
  MemoryType,
  ModuleLoggerShim,
  MonitoringSample,
  Note,
  NoteFormat,
  NoteVersion,
  NotificationInput,
  PluginCategory,
  PluginRuntimeMetrics,
  PluginState,
  PluginTrustLevel,
  SecurityScanReport,
  TitanPackage,
  TitanPackageManifest,
  RegisteredApp,
  RuntimeMode,
  SystemHealth,
  TitanEvent,
  TitanNotification,
  TitanPermission,
  Unsubscribe,
  Workspace,
  WorkspaceSummary,
  DashboardSummary,
  WidgetDescriptor,
  WidgetInstanceInfo,
  DashboardTemplateDescriptor,
} from './module-types';

/**
 * Module contracts exposed through TitanAPI (015 section 16).
 * The shell runtime registers concrete implementations at boot.
 */

export interface TitanEventsModule extends EventBusLike {
  /** Wildcard subscription: receives every event flowing through the bus. */
  subscribeAll(handler: (event: TitanEvent) => void): Unsubscribe;
}

export interface TitanNotificationsModule {
  create(input: NotificationInput): TitanNotification;
  list(): readonly TitanNotification[];
  markRead(id: string): void;
  markAllRead(): void;
  clear(): void;
  unreadCount(): number;
}

export interface TitanWorkspacesModule {
  list(): Promise<readonly WorkspaceSummary[]>;
  create(name: string, description?: string): Promise<Workspace>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<{ ok: boolean; error?: string }>;
  switchTo(id: string): Promise<{ ok: boolean; error?: string }>;
  current(): Promise<Workspace | null>;
}

/** Plugin summary surfaced by the plugin manager (Phase 4, 003 sections 9, 16). */
export interface InstalledPluginSummary {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly category: PluginCategory;
  readonly state: PluginState;
  readonly enabled: boolean;
  readonly trust: PluginTrustLevel;
  readonly permissions: readonly TitanPermission[];
  readonly description: string;
  readonly metrics: PluginRuntimeMetrics | null;
}

/** One installable plugin discovered from a source (003 section 22). */
export interface PluginSourceSummary {
  readonly id: string;
  readonly label: string;
  readonly pluginIds: readonly string[];
}

/** Operation result used by the plugin manager module (Phase 4). */
export interface PluginOperationResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface TitanPluginsModule {
  listApps(): readonly RegisteredApp[];
  getApp(appId: string): RegisteredApp | undefined;
  isAppOpen(appId: string): boolean;
  /** Phase 4 plugin manager surface. */
  list(): readonly InstalledPluginSummary[];
  get(pluginId: string): InstalledPluginSummary | undefined;
  install(pluginId: string): Promise<PluginOperationResult>;
  load(pluginId: string): Promise<PluginOperationResult>;
  unload(pluginId: string): Promise<PluginOperationResult>;
  enable(pluginId: string): Promise<PluginOperationResult>;
  disable(pluginId: string): Promise<PluginOperationResult>;
  uninstall(pluginId: string): Promise<PluginOperationResult>;
  sources(): readonly PluginSourceSummary[];
}

export interface TitanShellModule {
  getVersion(): string;
  getMode(): RuntimeMode;
  getStatus(): string;
  isInitialized(): boolean;
}

/** Monitoring module surface (Phase 5, 009 sections 33-34). Read-only stream access. */
export interface TitanMonitoringModule {
  /** Latest validated sample, or null before the first tick. */
  getSnapshot(): MonitoringSample | null;
  /** Newest-first history, up to `limit` samples. */
  getHistory(limit?: number): readonly MonitoringSample[];
  /** Latest system health score (009 section 33). */
  getHealth(): SystemHealth | null;
  /** True while the sampling loop runs. */
  isRunning(): boolean;
  /** Sampling interval in milliseconds (009 section 7). */
  getIntervalMs(): number;
  /** Collector identity: 'desktop-sysinfo' | 'web-runtime'. */
  getSource(): string;
}

export interface TitanLoggingModule {
  setLevel(level: LogLevel): void;
  getLevel(): LogLevel;
  recent(count?: number): readonly LogEntry[];
}

/** Dashboard module surface (Phase 6, 011 sections 4-8, 22-23, 27, 32). */
export interface TitanDashboardModule {
  /** Every dashboard with its widget count, newest first. */
  list(): readonly DashboardSummary[];
  /** One dashboard summary, or null when unknown. */
  get(dashboardId: string): DashboardSummary | null;
  /** The session's active dashboard. */
  active(): DashboardSummary | null;
  /** Registered widget types (the installable catalog, 011 section 8). */
  listWidgetTypes(): readonly WidgetDescriptor[];
  /** Built-in dashboard templates (011 section 23). */
  listTemplates(): readonly DashboardTemplateDescriptor[];
  /** Live runtime snapshots of the active dashboard's widgets. */
  widgetSnapshots(): readonly WidgetInstanceInfo[];
  /** Create an empty dashboard. */
  createDashboard(name: string, description?: string): Promise<DashboardSummary | null>;
  /** Instantiate a built-in template as a new dashboard. */
  applyTemplate(templateId: string): Promise<DashboardSummary | null>;
  /** Place a widget on a dashboard (011 section 21). */
  addWidget(
    dashboardId: string,
    widgetType: string,
    options?: { size?: { w: number; h: number }; refreshPolicy?: string; config?: unknown },
  ): Promise<{ ok: boolean; widgetId?: string; error?: string }>;
  /** Remove a placed widget. */
  removeWidget(dashboardId: string, widgetId: string): Promise<{ ok: boolean; error?: string }>;
  /** Export a dashboard as a JSON document string (011 section 32). */
  exportDashboard(dashboardId: string): Promise<string | null>;
  /** Aggregate refresh statistics (011 section 38). */
  refreshStats(): { activeWidgets: number; totalRefreshes: number; averageRefreshMs: number } | null;
}

/** Notes module surface (Phase 7, 003 section 18: TitanAPI.notes). */
export interface TitanNotesModule {
  /** Live notes, newest first. */
  list(): Promise<readonly Note[]>;
  /** One note, or null when unknown or soft-deleted. */
  get(noteId: string): Promise<Note | null>;
  /** Create a note (id generated by the shell). */
  create(input: { title: string; format?: NoteFormat; content?: string }): Promise<Note | null>;
  /** Patch a note (title / content / format / tags). */
  update(
    noteId: string,
    patch: { title?: string; content?: string; format?: NoteFormat; tags?: readonly string[] },
  ): Promise<Note | null>;
  /** Soft-delete a note. */
  remove(noteId: string): Promise<{ ok: boolean; error?: string }>;
  /** Restore a soft-deleted note. */
  restore(noteId: string): Promise<Note | null>;
  /** Full-text search over live notes (SQLite FTS5). */
  search(query: string): Promise<readonly Note[]>;
  /** Version history of a note, oldest first. */
  versions(noteId: string): Promise<readonly NoteVersion[]>;
}

/** Memory module surface (Phase 8, 010 sections 34-35: TitanAPI.memory). */
export interface TitanMemoryModule {
  /** Live memories, newest first. */
  list(): Promise<readonly Memory[]>;
  /** One memory by id, or null when unknown (any state). */
  get(memoryId: string): Promise<Memory | null>;
  /** Capture a memory (id generated by the shell; engine embeds + indexes). */
  create(input: {
    title: string;
    content: string;
    type?: MemoryType;
    retention?: MemoryRetention;
    importance?: number;
    tags?: readonly string[];
    pinned?: boolean;
  }): Promise<Memory | null>;
  /** Patch a memory; content changes re-embed and re-index. */
  update(
    memoryId: string,
    patch: { title?: string; content?: string; type?: MemoryType; retention?: MemoryRetention; importance?: number; pinned?: boolean; tags?: readonly string[] },
  ): Promise<Memory | null>;
  /** Archive a memory (soft delete; MEMORY_ARCHIVED). */
  remove(memoryId: string): Promise<{ ok: boolean; error?: string }>;
  /** Semantic / keyword / hybrid / graph search (010 section 26). */
  search(query: string, mode?: MemorySearchMode): Promise<readonly MemorySearchHit[]>;
  /** Link two memories into the knowledge graph (010 section 15). */
  link(
    sourceId: string,
    targetId: string,
    type: MemoryRelationshipType,
    strength?: number,
  ): Promise<{ ok: boolean; error?: string }>;
  /** Knowledge-graph snapshot (nodes + edges). */
  graph(): Promise<{ nodes: readonly MemoryGraphNode[]; links: readonly MemoryGraphEdge[] } | null>;
  /** Run one reflection pass (010 sections 22-24) and return the insights. */
  reflect(): Promise<readonly Insight[]>;
  /** Engine telemetry (010 section 37). */
  stats(): Promise<MemoryEngineStats | null>;
}

/** Projects module surface (Phase 9, 012 sections 6-9: TitanAPI.projects). */
export interface TitanProjectsModule {
  /** Live projects, newest first. */
  list(): Promise<readonly Project[]>;
  /** One project, or null when unknown or archived. */
  get(projectId: string): Promise<Project | null>;
  /** Create a project (id generated by the shell). */
  create(input: {
    name: string;
    description?: string;
    status?: ProjectStatus;
    priority?: ProjectPriority;
    category?: ProjectCategory;
    owner?: string;
  }): Promise<Project | null>;
  /** Patch a project (name / description / status / priority / category / owner). */
  update(
    projectId: string,
    patch: {
      name?: string;
      description?: string;
      status?: ProjectStatus;
      priority?: ProjectPriority;
      category?: ProjectCategory;
      owner?: string;
    },
  ): Promise<Project | null>;
  /** Archive a project (soft delete). */
  remove(projectId: string): Promise<{ ok: boolean; error?: string }>;
  /** Full-text search over live projects (SQLite FTS5). */
  search(query: string): Promise<readonly Project[]>;
  /** Project health report (012 section 37). */
  health(projectId: string): Promise<ProjectHealthReport | null>;
  /** Roadmap timeline groups (012 section 17). */
  roadmap(projectId: string, granularity?: RoadmapGranularity): Promise<Roadmap | null>;
}

/** Tasks module surface (Phase 9, 012 sections 10-15, 19: TitanAPI.tasks). */
export interface TitanTasksModule {
  /** Live tasks of a project (all when projectId is null), board-ordered. */
  list(projectId?: string): Promise<readonly Task[]>;
  /** One task, or null when unknown or archived. */
  get(taskId: string): Promise<Task | null>;
  /** Create a task (id generated by the shell; positioned at the column end). */
  create(input: {
    projectId: string;
    title: string;
    description?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    type?: TaskType;
    assignee?: string;
    dueDate?: number | null;
  }): Promise<Task | null>;
  /** Patch a task; status changes reposition at the new column's end. */
  update(
    taskId: string,
    patch: {
      title?: string;
      description?: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      type?: TaskType;
      assignee?: string;
      dueDate?: number | null;
      sprintId?: string | null;
      milestoneId?: string | null;
    },
  ): Promise<Task | null>;
  /** Move a task through the Kanban workflow (TASK_COMPLETED on DONE). */
  move(taskId: string, status: TaskStatus): Promise<Task | null>;
  /** Archive a task (soft delete). */
  remove(taskId: string): Promise<{ ok: boolean; error?: string }>;
  /** Full-text search over live tasks (SQLite FTS5). */
  search(query: string): Promise<readonly Task[]>;
  /** Dependency edges of a project (012 sections 14-15). */
  dependencies(projectId: string): Promise<readonly TaskDependency[]>;
  /** Link two tasks; cyclic BLOCKS/REQUIRES edges are rejected. */
  link(sourceTaskId: string, targetTaskId: string, type: TaskDependencyType): Promise<{ ok: boolean; error?: string }>;
  /** Agent assignments recorded against a task (012 sections 22-23). */
  assignments(taskId: string): Promise<readonly AgentAssignment[]>;
  /** Assign an agent to a task with instructions. */
  assign(taskId: string, agentId: string, instructions: string): Promise<{ ok: boolean; error?: string }>;
  /** A project's milestones (012 section 16). */
  milestones(projectId: string): Promise<readonly Milestone[]>;
  /** A project's sprints (012 section 18). */
  sprints(projectId: string): Promise<readonly Sprint[]>;
}

/** Agents module surface (016 Phase 10: TitanAPI.agents — Agent Registry, Supervisor, Task Router, Context Builder, Agent Runtime). */
export interface TitanAgentsModule {
  /** The registry + live availability snapshot of every agent. */
  snapshots(): Promise<readonly AgentSnapshot[]>;
  /** One agent definition, or null when unknown. */
  get(agentId: string): Promise<AgentDefinition | null>;
  /** Toggle availability; persists through the AgentDataPort. */
  setEnabled(agentId: string, enabled: boolean): Promise<AgentDefinition | null>;
  /** Delegate a goal to the routed (or pinned) agent; returns the run id. */
  delegate(
    objective: string,
    options?: { priority?: AgentPriority; agentId?: string; projectId?: string | null },
  ): Promise<{ ok: boolean; runId?: string; agentId?: string; reason: string }>;
  /** Cancel a PENDING or RUNNING run. */
  cancel(runId: string): Promise<boolean>;
  /** Run history, newest first. */
  listRuns(
    filter?: { agentId?: string; status?: AgentRunStatus; limit?: number },
  ): Promise<readonly AgentRun[]>;
  /** One run, or null when unknown. */
  run(runId: string): Promise<AgentRun | null>;
  /** The run's PLAN / ACT / OBSERVE / REPORT phases, in order. */
  steps(runId: string): Promise<readonly AgentStep[]>;
  /** The run's durable outputs. */
  artifacts(runId: string): Promise<readonly AgentArtifact[]>;
  /** Aggregate system stats (null before the platform boots). */
  stats(): Promise<AgentSystemStats | null>;
}

/**
 * Marketplace module surface (016 Phase 11: TitanAPI.marketplace —
 * Package Registry, Install Workflow, Updates, Ratings; 014 section 34:
 * search / install / update / remove / publish).
 */
export interface TitanMarketplaceModule {
  /** Search + filter the package registry (014 section 10-11). */
  search(query: MarketplaceQuery): Promise<readonly MarketplaceListing[]>;
  /** One listing, or null when unknown. */
  listing(packageId: string): Promise<MarketplaceListing | null>;
  /** Most popular listings (the browse default order). */
  popular(): Promise<readonly MarketplaceListing[]>;
  /** Install a registry package (optionally pinning a version). */
  install(
    packageId: string,
    options?: { version?: string },
  ): Promise<{ ok: boolean; stage?: InstallStage; reason: string }>;
  /** Import + install an external .titanpkg envelope (the Phase 11 gate). */
  importPackage(raw: unknown): Promise<{ ok: boolean; stage?: InstallStage; reason: string }>;
  /** Remove an installed package (deactivates it through the platform). */
  remove(packageId: string): Promise<{ ok: boolean; reason: string }>;
  /** Update an installed package to a registry version (rollback retained). */
  update(packageId: string): Promise<{ ok: boolean; reason: string }>;
  /** Roll an installed package back to its retained previous version. */
  rollback(packageId: string): Promise<{ ok: boolean; reason: string }>;
  /** Update checks for every installed package. */
  checkUpdates(): Promise<readonly MarketplaceUpdateCheck[]>;
  /** Every persisted install record. */
  installed(): Promise<readonly MarketplaceInstall[]>;
  /** One install record, or null. */
  getInstalled(packageId: string): Promise<MarketplaceInstall | null>;
  /** Rate a package 1-5 stars with an optional review (014 section 24). */
  rate(
    packageId: string,
    stars: number,
    comment?: string,
  ): Promise<{ ok: boolean; reason: string }>;
  /** A package's ratings + aggregate summary. */
  ratings(
    packageId: string,
  ): Promise<{ ratings: readonly MarketplaceRating[]; summary: MarketplaceRatingSummary }>;
  /** Validate + scan a package envelope without installing (preflight). */
  preflight(raw: unknown): Promise<{
    ok: boolean;
    validation: MarketplaceValidationReport;
    scan: SecurityScanReport;
  }>;
  /** Publish a package through the developer console (014 sections 22-23). */
  publish(input: {
    manifest: TitanPackageManifest;
    asset: TitanPackage['asset'];
    documentation: string;
  }): Promise<{ ok: boolean; packageId?: string; reason: string }>;
}

/** Factory: events module backed by any EventBusLike instance. */
export function createEventsModule(bus: EventBusLike): TitanEventsModule {
  return {
    publish: (type, payload, options) => bus.publish(type, payload, options),
    subscribe: (type, handler) => bus.subscribe(type, handler),
    unsubscribe: (type, handler) => bus.unsubscribe(type, handler),
    replay: (count) => bus.replay(count),
    subscribeAll(handler) {
      return bus.subscribe('*', handler);
    },
  };
}

/** Factory: logging module backed by a logger service shim. */
export function createLoggingModule(shim: ModuleLoggerShim): TitanLoggingModule {
  return {
    setLevel: (level) => shim.setLevel(level),
    getLevel: () => shim.getLevel(),
    recent: (count) => shim.recent(count),
  };
}

export type { ModuleLoggerShim };
