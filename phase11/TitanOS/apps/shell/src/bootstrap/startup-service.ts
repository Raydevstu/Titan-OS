import { ShellRuntime } from '@titan/core-shell';
import { getEventBus } from '@titan/core-event-bus';
import { installTitanAPIGlobal } from '@titan/sdk';
import { useSettingsStore, useShellStore, useWindowStore } from '@titan/state';
import { createJSONStorage } from 'zustand/middleware';
import { getLogger } from '@titan/logging';
import { appLifecycle, appRegistry } from '../host/app-registry';
import { registerSystemApps } from '../host/system-apps';
import { initCommandService } from '../services/command-service';
import { registerSdkModules } from '../services/sdk-modules';
import { searchService } from '../services/search-service';
import { shellService } from '../services/shell-service';
import { notificationService } from '../services/notification-service';
import { layoutService, publishLayoutSaved } from '../services/layout-service';
import { workspaceService } from '../services/workspace-service';
import { windowService } from '../services/window-service';
import { getShellDatabase, runDatabaseHealthCheck } from '../services/database-service';
import { initPluginService } from '../services/plugin-service';
import { initMonitoringService } from '../services/monitoring-service';
import { initDashboardService } from '../services/dashboard-service';
import { initNotesService } from '../services/notes-service';
import { initStickyNotesService } from '../services/sticky-notes-service';
import { initMemoryService } from '../services/memory-service';
import { initProjectService } from '../services/project-service';
import { initAgentService } from '../services/agent-service';
import { initMarketplaceService } from '../services/marketplace-service';

const log = getLogger('startup-service');

export interface StartupResult {
  readonly runtimeMode: 'web' | 'desktop';
  readonly restoredSession: boolean;
  readonly stageDurations: Readonly<Record<string, number>>;
}

/**
 * StartupService - the fixed startup sequence (008 section 3):
 * runtime -> settings -> event bus -> app registry -> workspace ->
 * session restore -> ready. Tauri/Rust/database stages activate with the
 * desktop + persistence phases; in web runtime they resolve immediately.
 */
export class StartupService {
  readonly runtime: ShellRuntime;

  constructor() {
    this.runtime = new ShellRuntime({ bus: getEventBus(), version: useShellStore.getState().version });
    // Lifecycle events flow onto the shared bus for observability surfaces.
    appLifecycle.onTransition((type, payload) => {
      getEventBus().publish(type, payload, { source: 'app-host' });
    });
  }

  async start(): Promise<StartupResult> {
    const shell = useShellStore.getState();
    this.runtime.start();

    // Stage 1: runtime + logging
    shell.setStage('runtime', 'detecting runtime');
    const runtimeMode = shellService.detectMode();
    log.info('runtime detected', { mode: runtimeMode });
    shell.setStage('logging', 'logging online');
    this.runtime.advance('initialize');

    // Stage 2: database (008 section 3: Initialize Database -> Load
    // Settings). SQLite opens, migrations run, the SessionStorage swap
    // point receives the SQLite-backed storage and the settingsStore
    // persistence moves from localStorage to the encrypted settings
    // table (007 sections 21, 36). Failure degrades to the Phase 2
    // localStorage storages - the shell never bricks on persistence.
    shell.setStage('database', 'opening database');
    const database = await getShellDatabase();
    if (database) {
      workspaceService.attachDatabase(database);
      useSettingsStore.persist.setOptions({
        storage: createJSONStorage(() => database.stateStorage),
      });
      await useSettingsStore.persist.rehydrate();
      await workspaceService.hydrateFromDatabase();
      await runDatabaseHealthCheck();
      this.runtime.advance('validate');
    } else {
      notificationService.create({
        title: 'Database unavailable',
        description:
          'Working from browser storage; sessions and settings are not persisted to SQLite this run.',
        type: 'warning',
        source: 'startup-service',
      });
    }

    // Stage 3: settings (settingsStore rehydrated from SQLite above)
    shell.setStage('settings', 'settings loaded');
    this.runtime.advance('validate');

    // Stage 4: event bus + SDK gateway
    shell.setStage('event-bus', 'event bus online');
    registerSdkModules(getEventBus());
    installTitanAPIGlobal();

    // Stage 5: application registry (system apps first)
    shell.setStage('apps', 'registering system apps');
    registerSystemApps(appRegistry);
    initCommandService();
    searchService.init();

    // Stage 6: plugin framework (008 section 3: Initialize Plugin
    // Registry). The loader discovers bundled plugins, reconciles with
    // persisted state and registers plugin apps into the same registry
    // - before the workspace so plugin apps render with the layout.
    shell.setStage('plugins', 'loading plugins');
    try {
      await initPluginService();
    } catch (error) {
      notificationService.create({
        title: 'Plugin framework unavailable',
        description: 'System applications keep running; plugins were not loaded this session.',
        type: 'warning',
        source: 'startup-service',
      });
      log.warn('plugin framework failed to boot', { error: String(error) });
    }

    // Stage 7: monitoring platform (009 spec, Phase 5): the collector
    // for the runtime starts the 1-second sampling loop, streams the
    // canonical events and persists history. Failure degrades - the
    // shell keeps running without the live metrics.
    shell.setStage('monitoring', 'starting monitoring');
    try {
      await initMonitoringService();
    } catch (error) {
      notificationService.create({
        title: 'Monitoring unavailable',
        description: 'Live metrics are not streaming this session.',
        type: 'warning',
        source: 'startup-service',
      });
      log.warn('monitoring pipeline failed to boot', { error: String(error) });
    }

    // Stage 8: dashboard platform (011 spec, Phase 6): the widget
    // registry receives the system widgets, the manager restores the
    // persisted dashboards (or applies the System Operations template
    // on first boot) and the runtime starts its refresh schedulers.
    // Failure degrades - the shell keeps running without dashboards.
    shell.setStage('dashboards', 'loading dashboards');
    try {
      await initDashboardService();
    } catch (error) {
      notificationService.create({
        title: 'Dashboard unavailable',
        description: 'Widgets were not loaded this session.',
        type: 'warning',
        source: 'startup-service',
      });
      log.warn('dashboard platform failed to boot', { error: String(error) });
    }

    // Stage 9: productivity apps data (Phase 7, 016): the notes and
    // sticky-notes services resolve their ports over the Phase 3
    // repositories and preload the note list + sticky board so both
    // apps open instantly. Failure degrades - the apps keep running
    // on in-session fallback ports.
    shell.setStage('productivity', 'loading notes');
    try {
      await initNotesService();
      await initStickyNotesService();
    } catch (error) {
      notificationService.create({
        title: 'Productivity apps degraded',
        description: 'Notes and stickies run in-memory this session; they will not persist.',
        type: 'warning',
        source: 'startup-service',
      });
      log.warn('productivity services failed to boot', { error: String(error) });
    }

    // Stage 10: memory engine (Phase 8, 010 / 016): the agentic memory
    // platform resolves its swap points (SQLite repository + SQLite or
    // Qdrant vector store), prepares embeddings and wires note capture.
    // Failure degrades - the shell keeps running without the memory app.
    shell.setStage('memory', 'starting memory engine');
    try {
      await initMemoryService();
    } catch (error) {
      notificationService.create({
        title: 'Memory engine unavailable',
        description: 'The memory engine is not running this session.',
        type: 'warning',
        source: 'startup-service',
      });
      log.warn('memory platform failed to boot', { error: String(error) });
    }

    // Stage 11: project engine (Phase 9, 012 / 016): the work
    // orchestration platform resolves its ProjectDataPort over the
    // Phase 9 repositories and preloads the workspace so the Projects
    // app opens instantly. Failure degrades - the shell keeps running
    // without the project workspace.
    shell.setStage('projects', 'loading projects');
    try {
      await initProjectService();
    } catch (error) {
      notificationService.create({
        title: 'Project engine unavailable',
        description: 'Projects run in-memory this session; they will not persist.',
        type: 'warning',
        source: 'startup-service',
      });
      log.warn('project platform failed to boot', { error: String(error) });
    }

    // Stage 12: agent system (016 Phase 10): the Agent Registry seeds
    // the four initial agents (Research / Builder / Memory / Monitoring)
    // over the Phase 10 repository, the Supervisor wires its Task Router,
    // Context Builder and Runtime to the live platform services, and
    // the run history restores into the store. Failure degrades - the
    // shell keeps running without the agent platform.
    shell.setStage('agents', 'starting agent system');
    try {
      await initAgentService();
    } catch (error) {
      notificationService.create({
        title: 'Agent system unavailable',
        description: 'Delegation is not available this session.',
        type: 'warning',
        source: 'startup-service',
      });
      log.warn('agent platform failed to boot', { error: String(error) });
    }

    // Stage 13: marketplace platform (016 Phase 11): the package
    // registry loads the bundled catalog + persisted developer
    // publications, ratings restore and every persisted install
    // re-activates through the live platform (apps through the plugin
    // loader, themes, agents, widgets, templates, connectors). Failure
    // degrades - the shell keeps running without the marketplace.
    shell.setStage('marketplace', 'opening marketplace');
    try {
      await initMarketplaceService();
    } catch (error) {
      notificationService.create({
        title: 'Marketplace unavailable',
        description: 'Package installs are not available this session.',
        type: 'warning',
        source: 'startup-service',
      });
      log.warn('marketplace platform failed to boot', { error: String(error) });
    }

    // Stage 14: workspace engine
    shell.setStage('workspace', 'loading workspace');
    const workspace = workspaceService.engine.ensureDefaultWorkspace();

    // Stage 14: session restore (crash recovery, 008 section 26)
    shell.setStage('session', 'restoring session');
    const restored = workspaceService.engine.restoreSession(workspace.id);
    this.runtime.reportRecovery(restored);
    this.runtime.advance('recover');

    // Fresh workspaces used to boot into an empty pane; open Welcome so first-run
    // users land on the guided entry point instead of a blank screen.
    if (!restored && useWindowStore.getState().totalTabs() === 0) {
      windowService.openApp({ appId: 'titan.welcome' });
    }

    // Stage 15: autosave wiring + ready
    layoutService.init();
    publishLayoutSaved(workspace.id);

    this.runtime.markReady();
    shell.markReady(runtimeMode);
    notificationService.create({
      title: restored ? 'Session restored' : 'Workspace ready',
      description: restored
        ? `Workspace "${workspace.name}" restored from your last session.`
        : `Workspace "${workspace.name}" is ready.`,
      type: 'system',
      source: 'startup-service',
    });
    log.info('shell ready', { runtimeMode, restored, workspaceId: workspace.id });

    const stageDurations: Record<string, number> = {};
    for (const record of this.runtime.getStageRecords()) {
      stageDurations[record.stage] = (stageDurations[record.stage] ?? 0) + record.durationMs;
    }
    return { runtimeMode, restoredSession: restored, stageDurations };
  }
}
