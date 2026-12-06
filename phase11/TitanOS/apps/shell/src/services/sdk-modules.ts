import type { EventBus } from '@titan/events';
import type {
  AgentArtifact,
  AgentAssignment,
  AgentDefinition,
  InstallStage,
  MarketplaceInstall,
  MarketplaceListing,
  MarketplaceQuery,
  MarketplaceRating,
  MarketplaceRatingSummary,
  MarketplaceUpdateCheck,
  MarketplaceValidationReport,
  AgentPriority,
  AgentRun,
  AgentRunStatus,
  AgentSnapshot,
  AgentStep,
  AgentSystemStats,
  BoardColumn,
  DashboardSummary,
  DashboardTemplateDescriptor,
  EventHandler,
  Insight,
  Memory,
  MemoryEngineStats,
  MemoryGraphEdge,
  MemoryGraphNode,
  MemoryRelationshipType,
  MemoryRetention,
  MemorySearchHit,
  MemorySearchMode,
  MemoryType,
  Milestone,
  Note,
  NoteFormat,
  NoteVersion,
  Project,
  ProjectCategory,
  ProjectHealthReport,
  ProjectPriority,
  ProjectStatus,
  RefreshPolicy,
  RegisteredApp,
  Roadmap,
  RoadmapGranularity,
  SecurityScanReport,
  Sprint,
  Task,
  TaskDependency,
  TaskDependencyType,
  TaskPriority,
  TaskStatus,
  TaskType,
  TitanNotification,
  TitanPackageAsset,
  TitanPackageManifest,
  WidgetDescriptor,
  WidgetInstanceInfo,
} from '@titan/types';
import { useShellStore, useWindowStore, useWorkspaceStore } from '@titan/state';
import {
  createLoggingModule,
  registerTitanModule,
  titanModuleRegistry,
  type TitanLoggingModule,
  type TitanShellModule,
} from '@titan/sdk';
import { DASHBOARD_TEMPLATES } from '@titan/core-dashboard-engine';
import { loggerService } from '@titan/logging';
import { appRegistry } from '../host/app-registry';
import { notificationService } from './notification-service';
import { getMonitoringEngine } from './monitoring-service';
import { getPluginService } from './plugin-service';
import { getDashboardService } from './dashboard-service';
import { getNotesService } from './notes-service';
import { getMemoryService } from './memory-service';
import { getProjectService } from './project-service';
import { getAgentService } from './agent-service';
import { getMarketplaceService } from './marketplace-service';
import { useDashboardStore } from '../stores/dashboard-store';

/**
 * SDK module bindings for TitanAPI (015 section 16). The module
 * factories below are shared with the Phase 4 plugin sandbox: plugins
 * receive the same module objects (events get a metered wrapper)
 * rather than raw services (003 section 17).
 */
export function registerSdkModules(bus: EventBus): void {
  registerOnce('events', createEventsModuleFor(bus));
  registerOnce('notifications', createNotificationsModule(bus));
  registerOnce('workspaces', createWorkspacesModule());
  registerOnce('plugins', createPluginsManagerModule());
  registerOnce('monitoring', createMonitoringModule());
  registerOnce('dashboards', createDashboardModule());
  registerOnce('notes', createNotesModule());
  registerOnce('memory', createMemoryModule());
  registerOnce('projects', createProjectsModule());
  registerOnce('tasks', createTasksModule());
  registerOnce('agents', createAgentsModule());
  registerOnce('marketplace', createMarketplaceModule());
  const shellModule: TitanShellModule = createShellModule();
  registerOnce('shell', shellModule);

  const logging: TitanLoggingModule = createLoggingModule({
    setLevel: (level) => loggerService.setLevel(level),
    getLevel: () => loggerService.getLevel(),
    recent: (count) => loggerService.recentEntries(count),
  });
  registerOnce('logging', logging);
}

/** Events module backed by the shared bus (the sandbox adds metering). */
export function createEventsModuleFor(bus: EventBus) {
  return {
    publish: (type: string, payload: unknown, options?: { source?: string }) =>
      bus.publish(type, payload, options),
    subscribe: (type: string, handler: EventHandler) => bus.subscribe(type, handler),
    unsubscribe: (type: string, handler: EventHandler) => bus.unsubscribe(type, handler),
    replay: (count: number) => bus.replay(count),
    subscribeAll: (handler: EventHandler) => bus.subscribe('*', handler),
  };
}

/** Notifications module backed by the notification service and the bus. */
export function createNotificationsModule(bus?: EventBus) {
  return {
    create: (input: {
      title: string;
      description: string;
      type: TitanNotification['type'];
      source: string;
    }) => {
      const notification = notificationService.create(input);
      bus?.publish('NOTIFICATION_CREATED', notification, { source: 'notification-center' });
      return notification;
    },
    list: () => notificationService.list(),
    markRead: (id: string) => notificationService.markRead(id),
    markAllRead: () => notificationService.markAllRead(),
    clear: () => notificationService.clear(),
    unreadCount: () => notificationService.unreadCount(),
  };
}

/** Workspaces module backed by the workspace store. */
export function createWorkspacesModule() {
  return {
    async list() {
      const { workspaces } = useWorkspaceStore.getState();
      return workspaces.map((workspace) => ({
        id: workspace.id,
        name: workspace.name,
        openAppCount: 0,
        updatedAt: workspace.updatedAt,
      }));
    },
    async create(name: string, description?: string) {
      return useWorkspaceStore.getState().createWorkspace(name, description);
    },
    async rename(id: string, name: string) {
      useWorkspaceStore.getState().renameWorkspace(id, name);
    },
    async remove(id: string) {
      return useWorkspaceStore.getState().deleteWorkspace(id);
    },
    async switchTo(id: string) {
      return useWorkspaceStore.getState().switchWorkspace(id);
    },
    async current() {
      return useWorkspaceStore.getState().currentWorkspace();
    },
  };
}

/** Shell module backed by the shell store. */
export function createShellModule(): TitanShellModule {
  return {
    getVersion: () => useShellStore.getState().version,
    getMode: () => useShellStore.getState().mode,
    getStatus: () => useShellStore.getState().status,
    isInitialized: () => useShellStore.getState().initialized,
  };
}

/** Read-only app listing shared by TitanAPI.plugins and the sandbox. */
export function createAppsModule() {
  return {
    listApps: (): readonly RegisteredApp[] => appRegistry.list(),
    getApp: (appId: string) => appRegistry.get(appId),
    isAppOpen: (appId: string) => useWindowStore.getState().isAppOpen(appId),
  };
}

/**
 * Full plugin manager module for TitanAPI.plugins (003 sections 8-9):
 * app listing plus lifecycle operations resolved lazily through the
 * plugin service so boot order never matters.
 */
export function createPluginsManagerModule() {
  return {
    ...createAppsModule(),
    list: () => getPluginService()?.list() ?? [],
    get: (pluginId: string) => getPluginService()?.get(pluginId),
    install: (pluginId: string) => requirePluginService(pluginId, 'install'),
    load: (pluginId: string) => requirePluginService(pluginId, 'load'),
    unload: (pluginId: string) => requirePluginService(pluginId, 'unload'),
    enable: (pluginId: string) => requirePluginService(pluginId, 'enable'),
    disable: (pluginId: string) => requirePluginService(pluginId, 'disable'),
    uninstall: (pluginId: string) => requirePluginService(pluginId, 'uninstall'),
    sources: () => getPluginService()?.sources() ?? [],
  };
}

/** Re-boot safe registration: skips modules already registered in this process. */
function registerOnce<T>(name: string, module: T): void {
  if (titanModuleRegistry.has(name)) return;
  registerTitanModule(name, module);
}

/**
 * Monitoring module (Phase 5, 009): read-only stream access over the
 * monitoring engine; resolves lazily so boot order never matters.
 * Plugin access is gated by the monitoring.read permission in the
 * plugin sandbox (003 section 16 / 009 section 38).
 */
export function createMonitoringModule() {
  return {
    getSnapshot: () => getMonitoringEngine()?.latest() ?? null,
    getHistory: (limit?: number) => getMonitoringEngine()?.history(limit) ?? [],
    getHealth: () => getMonitoringEngine()?.currentHealth() ?? null,
    isRunning: () => getMonitoringEngine()?.running ?? false,
    getIntervalMs: () => getMonitoringEngine()?.stats().intervalMs ?? 0,
    getSource: () => getMonitoringEngine()?.stats().source ?? 'unavailable',
  };
}

/**
 * Dashboard module (Phase 6, 011): read + write surface over the
 * dashboard manager and widget runtime; resolves lazily so boot
 * order never matters. Plugin access is gated by the dashboard.create
 * permission in the plugin sandbox (011 section 31 spirit).
 */
export function createDashboardModule() {
  return {
    list: (): readonly DashboardSummary[] => [...useDashboardStore.getState().dashboards],
    get: (dashboardId: string): DashboardSummary | null =>
      useDashboardStore.getState().dashboards.find((entry) => entry.id === dashboardId) ?? null,
    active: (): DashboardSummary | null => {
      const { dashboards, activeDashboardId } = useDashboardStore.getState();
      return dashboards.find((entry) => entry.id === activeDashboardId) ?? null;
    },
    listWidgetTypes: (): readonly WidgetDescriptor[] =>
      getDashboardService()?.registry.list() ?? useDashboardStore.getState().widgetTypes,
    listTemplates: (): readonly DashboardTemplateDescriptor[] => DASHBOARD_TEMPLATES,
    widgetSnapshots: (): readonly WidgetInstanceInfo[] =>
      useDashboardStore.getState().widgets,
    createDashboard: async (name: string, description?: string) => {
      const service = getDashboardService();
      if (!service) return null;
      const created = await service.manager.createDashboard(name, description);
      await useDashboardStore.getState().refreshFromManager(service.manager, created.id);
      return created;
    },
    applyTemplate: async (templateId: string) => {
      const service = getDashboardService();
      if (!service) return null;
      const created = await service.manager.applyTemplate(templateId);
      await useDashboardStore.getState().refreshFromManager(service.manager, created.id);
      return created;
    },
    addWidget: async (
      dashboardId: string,
      widgetType: string,
      options?: { size?: { w: number; h: number }; refreshPolicy?: string; config?: unknown },
    ) => {
      const service = getDashboardService();
      if (!service) {
        return { ok: false, error: 'Dashboard platform not initialized' };
      }
      try {
        const placed = await service.manager.addWidget(dashboardId, widgetType, {
          ...(options?.size !== undefined ? { size: options.size } : {}),
          ...(options?.refreshPolicy !== undefined
            ? { refreshPolicy: options.refreshPolicy as RefreshPolicy }
            : {}),
          ...(options?.config !== undefined ? { config: options.config } : {}),
        });
        await useDashboardStore.getState().refreshFromManager(service.manager, dashboardId);
        return { ok: true, widgetId: placed.id };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    removeWidget: async (dashboardId: string, widgetId: string) => {
      const service = getDashboardService();
      if (!service) {
        return { ok: false, error: 'Dashboard platform not initialized' };
      }
      const removed = await service.manager.removeWidget(dashboardId, widgetId);
      if (!removed) return { ok: false, error: `Widget "${widgetId}" does not exist` };
      await useDashboardStore.getState().refreshFromManager(service.manager, dashboardId);
      return { ok: true };
    },
    exportDashboard: async (dashboardId: string) =>
      (await getDashboardService()?.manager.exportDashboard(dashboardId)) ?? null,
    refreshStats: () => getDashboardService()?.runtime.stats() ?? null,
  };
}

/**
 * Notes module (Phase 7, 003 section 18: TitanAPI.notes): the note
 * surface over the notes service - the same Phase 3 NoteRepository the
 * Notepad app uses. Resolves lazily so boot order never matters;
 * plugin access is gated on the notes.read permission in the sandbox
 * (003 sections 16-18).
 */
export function createNotesModule() {
  return {
    list: async (): Promise<readonly Note[]> => (await withNotes((service) => service.listNotes())) ?? [],
    get: (noteId: string): Promise<Note | null> =>
      withNotes((service) => service.getNote(noteId)),
    create: async (input: {
      title: string;
      format?: NoteFormat;
      content?: string;
    }): Promise<Note | null> => {
      const service = getNotesService();
      if (!service) return null;
      try {
        return await service.createNote({
          title: input.title,
          format: input.format ?? 'TXT',
          content: input.content ?? '',
        });
      } catch {
        return null;
      }
    },
    update: async (
      noteId: string,
      patch: { title?: string; content?: string; format?: NoteFormat; tags?: readonly string[] },
    ): Promise<Note | null> => {
      const service = getNotesService();
      if (!service) return null;
      try {
        return await service.saveNote(noteId, patch);
      } catch {
        return null;
      }
    },
    remove: async (noteId: string): Promise<{ ok: boolean; error?: string }> => {
      const service = getNotesService();
      if (!service) {
        return { ok: false, error: 'Notes platform not initialized' };
      }
      try {
        await service.deleteNote(noteId);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    restore: (noteId: string): Promise<Note | null> =>
      withNotes((service) => service.restoreNote(noteId)),
    search: async (query: string): Promise<readonly Note[]> =>
      (await withNotes((service) => service.searchNotes(query))) ?? [],
    versions: async (noteId: string): Promise<readonly NoteVersion[]> =>
      (await withNotes((service) => service.getVersions(noteId))) ?? [],
  };
}

/** Resolve a read against the running notes service (null without boot). */
async function withNotes<T>(
  read: (service: NonNullable<ReturnType<typeof getNotesService>>) => Promise<T>,
): Promise<T | null> {
  const service = getNotesService();
  if (!service) return null;
  try {
    return await read(service);
  } catch {
    return null;
  }
}

/**
 * Memory module (Phase 8, 010 section 34: TitanAPI.memory): the
 * memory surface over the memory service - the same engine and Phase 8
 * MemoryRepository the Memory app uses. Resolves lazily so boot order
 * never matters; plugin access is gated on the memory.read permission
 * in the sandbox (003 sections 16-18).
 */
export function createMemoryModule() {
  return {
    list: async (): Promise<readonly Memory[]> =>
      (await withMemory((service) => service.listMemories())) ?? [],
    get: async (memoryId: string): Promise<Memory | null> => {
      const memory = await withMemory((service) => service.getMemory(memoryId));
      // Archived (soft-deleted) memories are absent from the module
      // surface, mirroring TitanAPI.notes.
      return memory && memory.deletedAt === null ? memory : null;
    },
    create: async (input: {
      title: string;
      content: string;
      type?: MemoryType;
      retention?: MemoryRetention;
      importance?: number;
      tags?: readonly string[];
      pinned?: boolean;
    }): Promise<Memory | null> => {
      const service = getMemoryService();
      if (!service) return null;
      try {
        return await service.createMemory(input);
      } catch {
        return null;
      }
    },
    update: async (
      memoryId: string,
      patch: {
        title?: string;
        content?: string;
        type?: MemoryType;
        retention?: MemoryRetention;
        importance?: number;
        pinned?: boolean;
        tags?: readonly string[];
      },
    ): Promise<Memory | null> => {
      const service = getMemoryService();
      if (!service) return null;
      try {
        return await service.saveMemory(memoryId, patch);
      } catch {
        return null;
      }
    },
    remove: async (memoryId: string): Promise<{ ok: boolean; error?: string }> => {
      const service = getMemoryService();
      if (!service) {
        return { ok: false, error: 'Memory platform not initialized' };
      }
      try {
        await service.archiveMemory(memoryId);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    search: async (query: string, mode?: MemorySearchMode): Promise<readonly MemorySearchHit[]> =>
      (await withMemory((service) => service.searchMemories(query, mode ?? 'SEMANTIC', 20))) ?? [],
    link: async (
      sourceId: string,
      targetId: string,
      type: MemoryRelationshipType,
      strength?: number,
    ): Promise<{ ok: boolean; error?: string }> => {
      const service = getMemoryService();
      if (!service) {
        return { ok: false, error: 'Memory platform not initialized' };
      }
      const link = await service.linkMemories(sourceId, targetId, type, strength);
      return link
        ? { ok: true }
        : { ok: false, error: 'Link rejected (unknown memory or duplicate edge)' };
    },
    graph: async (): Promise<{
      nodes: readonly MemoryGraphNode[];
      links: readonly MemoryGraphEdge[];
    } | null> => withMemory((service) => service.graphSnapshot()),
    reflect: async (): Promise<readonly Insight[]> =>
      (await withMemory((service) => service.runReflection())) ?? [],
    stats: async (): Promise<MemoryEngineStats | null> =>
      withMemory((service) => service.stats()),
  };
}

/** Resolve a read against the running memory service (null without boot). */
async function withMemory<T>(
  read: (service: NonNullable<ReturnType<typeof getMemoryService>>) => Promise<T>,
): Promise<T | null> {
  const service = getMemoryService();
  if (!service) return null;
  try {
    return await read(service);
  } catch {
    return null;
  }
}

/**
 * Projects module (Phase 9, 012 sections 6-9: TitanAPI.projects): the
 * project surface over the project service - the same engine and
 * Phase 9 repositories the Projects app uses. Resolves lazily so
 * boot order never matters; plugin access is gated on the
 * projects.read permission in the sandbox (003 sections 16-18).
 */
export function createProjectsModule() {
  return {
    list: async (): Promise<readonly Project[]> =>
      (await withProjects((service) => service.listProjects())) ?? [],
    get: (projectId: string): Promise<Project | null> =>
      withProjects((service) => service.getProject(projectId)),
    create: async (input: {
      name: string;
      description?: string;
      status?: ProjectStatus;
      priority?: ProjectPriority;
      category?: ProjectCategory;
      owner?: string;
    }): Promise<Project | null> => {
      const service = getProjectService();
      if (!service) return null;
      try {
        return await service.createProject(input);
      } catch {
        return null;
      }
    },
    update: async (
      projectId: string,
      patch: {
        name?: string;
        description?: string;
        status?: ProjectStatus;
        priority?: ProjectPriority;
        category?: ProjectCategory;
        owner?: string;
      },
    ): Promise<Project | null> => {
      const service = getProjectService();
      if (!service) return null;
      try {
        return await service.saveProject(projectId, patch);
      } catch {
        return null;
      }
    },
    remove: async (projectId: string): Promise<{ ok: boolean; error?: string }> => {
      const service = getProjectService();
      if (!service) {
        return { ok: false, error: 'Project platform not initialized' };
      }
      try {
        await service.archiveProject(projectId);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    search: async (query: string): Promise<readonly Project[]> =>
      (await withProjects((service) => service.searchProjects(query))) ?? [],
    health: (projectId: string): Promise<ProjectHealthReport | null> =>
      withProjects((service) => service.health(projectId)),
    roadmap: (projectId: string, granularity?: RoadmapGranularity): Promise<Roadmap | null> =>
      withProjects((service) => service.roadmap(projectId, granularity ?? 'MONTHLY')),
  };
}

/**
 * Tasks module (Phase 9, 012 sections 10-15, 19: TitanAPI.tasks): the
 * work surface over the project service. Resolves lazily so boot
 * order never matters; plugin access is gated on the tasks.read
 * permission in the sandbox (003 sections 16-18).
 */
export function createTasksModule() {
  return {
    list: async (projectId?: string): Promise<readonly Task[]> =>
      (await withProjects((service) =>
        projectId !== undefined && projectId !== null
          ? service.listTasks(projectId)
          : service.listAllTasks(),
      )) ?? [],
    get: (taskId: string): Promise<Task | null> =>
      withProjects((service) => service.getTask(taskId)),
    create: async (input: {
      projectId: string;
      title: string;
      description?: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      type?: TaskType;
      assignee?: string;
      dueDate?: number | null;
    }): Promise<Task | null> => {
      const service = getProjectService();
      if (!service) return null;
      try {
        return await service.createTask(input);
      } catch {
        return null;
      }
    },
    update: async (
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
    ): Promise<Task | null> => {
      const service = getProjectService();
      if (!service) return null;
      try {
        return await service.saveTask(taskId, patch);
      } catch {
        return null;
      }
    },
    move: async (taskId: string, status: TaskStatus): Promise<Task | null> => {
      const service = getProjectService();
      if (!service) return null;
      try {
        return await service.moveTask(taskId, status);
      } catch {
        return null;
      }
    },
    remove: async (taskId: string): Promise<{ ok: boolean; error?: string }> => {
      const service = getProjectService();
      if (!service) {
        return { ok: false, error: 'Project platform not initialized' };
      }
      try {
        await service.archiveTask(taskId);
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    search: async (query: string): Promise<readonly Task[]> =>
      (await withProjects((service) => service.searchTasks(query))) ?? [],
    dependencies: async (projectId: string): Promise<readonly TaskDependency[]> =>
      (await withProjects((service) => service.listDependencies(projectId))) ?? [],
    link: async (
      sourceTaskId: string,
      targetTaskId: string,
      type: TaskDependencyType,
    ): Promise<{ ok: boolean; error?: string }> => {
      const service = getProjectService();
      if (!service) {
        return { ok: false, error: 'Project platform not initialized' };
      }
      const edge = await service.addDependency(sourceTaskId, targetTaskId, type);
      return edge
        ? { ok: true }
        : { ok: false, error: 'Link rejected (cycle, duplicate or unknown task)' };
    },
    assignments: async (taskId: string): Promise<readonly AgentAssignment[]> =>
      (await withProjects((service) => service.listAssignments(taskId))) ?? [],
    assign: async (
      taskId: string,
      agentId: string,
      instructions: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      const service = getProjectService();
      if (!service) {
        return { ok: false, error: 'Project platform not initialized' };
      }
      const assignment = await service.assignAgent(taskId, agentId, instructions);
      return assignment
        ? { ok: true }
        : { ok: false, error: 'Assignment rejected (unknown task or duplicate agent)' };
    },
    milestones: async (projectId: string): Promise<readonly Milestone[]> =>
      (await withProjects((service) => service.listMilestones(projectId))) ?? [],
    sprints: async (projectId: string): Promise<readonly Sprint[]> =>
      (await withProjects((service) => service.listSprints(projectId))) ?? [],
  };
}

/** Resolve a read against the running project service (null without boot). */
async function withProjects<T>(
  read: (service: NonNullable<ReturnType<typeof getProjectService>>) => Promise<T>,
): Promise<T | null> {
  const service = getProjectService();
  if (!service) return null;
  try {
    return await read(service);
  } catch {
    return null;
  }
}

/**
 * Agents module (016 Phase 10: TitanAPI.agents): the registry /
 * delegation surface over the agent service - the same Supervisor,
 * Task Router and Phase 10 AgentRepository the Agents app uses.
 * Resolves lazily so boot order never matters; plugin access is gated
 * on the agents.read / agents.delegate permissions in the sandbox
 * (003 sections 16-18).
 */
export function createAgentsModule() {
  return {
    snapshots: (): Promise<readonly AgentSnapshot[]> =>
      (async () => getAgentService()?.snapshots() ?? [])(),
    get: (agentId: string): Promise<AgentDefinition | null> =>
      (async () => getAgentService()?.getAgent(agentId) ?? null)(),
    setEnabled: (agentId: string, enabled: boolean): Promise<AgentDefinition | null> =>
      (async () => getAgentService()?.setEnabled(agentId, enabled) ?? null)(),
    delegate: async (
      objective: string,
      options?: { priority?: AgentPriority; agentId?: string; projectId?: string | null },
    ): Promise<{ ok: boolean; runId?: string; agentId?: string; reason: string }> => {
      const service = getAgentService();
      if (!service) {
        return { ok: false, reason: 'Agent platform not initialized' };
      }
      const outcome = await service.delegate(objective, options);
      return {
        ok: outcome.ok,
        reason: outcome.reason,
        ...(outcome.runId !== null ? { runId: outcome.runId } : {}),
        ...(outcome.agentId !== null ? { agentId: outcome.agentId } : {}),
      };
    },
    cancel: (runId: string): Promise<boolean> =>
      (async () => getAgentService()?.cancel(runId) ?? false)(),
    listRuns: (
      filter?: { agentId?: string; status?: AgentRunStatus; limit?: number },
    ): Promise<readonly AgentRun[]> =>
      (async () => getAgentService()?.listRuns(filter) ?? [])(),
    run: (runId: string): Promise<AgentRun | null> =>
      (async () => getAgentService()?.getRun(runId) ?? null)(),
    steps: (runId: string): Promise<readonly AgentStep[]> =>
      (async () => getAgentService()?.listSteps(runId) ?? [])(),
    artifacts: (runId: string): Promise<readonly AgentArtifact[]> =>
      (async () => getAgentService()?.listArtifacts(runId) ?? [])(),
    stats: (): Promise<AgentSystemStats | null> =>
      (async () => getAgentService()?.stats() ?? null)(),
  };
}

/* Board columns are exposed through the tasks module surface types. */
export type { BoardColumn };

/** Guarded access to the plugin service for TitanAPI.plugins operations. */
function requirePluginService(
  pluginId: string,
  operation: 'install' | 'load' | 'unload' | 'enable' | 'disable' | 'uninstall',
): Promise<{ ok: boolean; error?: string }> {
  const service = getPluginService();
  if (!service) {
    return Promise.resolve({
      ok: false,
      error: `Plugin framework not initialized; cannot ${operation} "${pluginId}"`,
    });
  }
  return service[operation](pluginId);
}


/**
 * Marketplace module (016 Phase 11: TitanAPI.marketplace — Package
 * Registry, Install Workflow, Updates, Ratings; 014 section 34).
 * Resolves the service lazily so boot order never matters; the module
 * is registered for app-level TitanAPI consumers (the sandbox does not
 * expose marketplace operations to plugins).
 */
export function createMarketplaceModule() {
  const requireService = () => {
    const service = getMarketplaceService();
    if (!service) throw new Error('Marketplace platform not initialized');
    return service;
  };
  return {
    search: (query: MarketplaceQuery): Promise<readonly MarketplaceListing[]> =>
      requireService().search(query),
    listing: (packageId: string): Promise<MarketplaceListing | null> =>
      (async () => requireService().listing(packageId))(),
    popular: (): Promise<readonly MarketplaceListing[]> =>
      (async () => requireService().popular())(),
    install: (
      packageId: string,
      options?: { version?: string },
    ): Promise<{ ok: boolean; stage?: InstallStage; reason: string }> =>
      requireService().install(packageId, { ...options, permissionsApproved: true }),
    importPackage: (raw: unknown): Promise<{ ok: boolean; stage?: InstallStage; reason: string }> =>
      requireService().importPackage(raw, { permissionsApproved: true }),
    remove: (packageId: string): Promise<{ ok: boolean; reason: string }> =>
      requireService().remove(packageId),
    update: (packageId: string): Promise<{ ok: boolean; reason: string }> =>
      requireService().update(packageId, { permissionsApproved: true }),
    rollback: (packageId: string): Promise<{ ok: boolean; reason: string }> =>
      requireService().rollback(packageId),
    checkUpdates: (): Promise<readonly MarketplaceUpdateCheck[]> =>
      requireService().checkUpdates(),
    installed: (): Promise<readonly MarketplaceInstall[]> => requireService().installed(),
    getInstalled: (packageId: string): Promise<MarketplaceInstall | null> =>
      requireService().getInstalled(packageId),
    rate: (
      packageId: string,
      stars: number,
      comment?: string,
    ): Promise<{ ok: boolean; reason: string }> =>
      requireService().rate(packageId, stars, comment ?? ''),
    ratings: (
      packageId: string,
    ): Promise<{ ratings: readonly MarketplaceRating[]; summary: MarketplaceRatingSummary }> =>
      requireService().ratingsFor(packageId),
    preflight: (raw: unknown): Promise<{
      ok: boolean;
      validation: MarketplaceValidationReport;
      scan: SecurityScanReport;
    }> => requireService().preflight(raw),
    publish: (input: {
      manifest: TitanPackageManifest;
      asset: TitanPackageAsset | null;
      documentation: string;
    }): Promise<{ ok: boolean; packageId?: string; reason: string }> =>
      requireService().publish(input),
  };
}
