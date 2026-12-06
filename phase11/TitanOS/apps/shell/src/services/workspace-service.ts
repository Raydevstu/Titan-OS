import { useWorkspaceStore } from '@titan/state';
import { getLogger } from '@titan/logging';
import { getEventBus } from '@titan/core-event-bus';
import { WorkspaceEngine } from '@titan/core-workspace-engine';
import type { ShellDatabase } from './database-service';

const log = getLogger('workspace-service');

/**
 * workspace-service - workspace lifecycle orchestration (008 section 24).
 * Switching saves the outgoing session and restores the incoming one,
 * which is what makes "Switch Workspace" and crash recovery work.
 *
 * Phase 3 (007 section 21): attachDatabase() swaps the engine's
 * SessionStorage from localStorage to the SQLite-backed
 * workspace_sessions table, hydrates the registry from the database
 * and write-throughs store mutations via the bus (WORKSPACE_CREATED /
 * RENAMED / DELETED events).
 */
export const workspaceService = {
  engine: new WorkspaceEngine(),
  repository: null as ShellDatabase['workspaces'] | null,
  unsubscribeWrites: null as (() => void) | null,

  /**
   * Swap the persistence layer: the engine switches to the
   * SQLite-backed SessionStorage (the Phase 3 swap point) and
   * workspace mutations write through to the repository.
   */
  attachDatabase(database: ShellDatabase): void {
    if (this.repository === database.workspaces) return;
    this.detachDatabase();
    this.repository = database.workspaces;
    // THE SWAP POINT (008 sections 18 + 26): the engine's storage
    // contract is unchanged; only the implementation changes.
    this.engine = new WorkspaceEngine(database.sessionStorage);
    this.unsubscribeWrites = subscribeWriteThrough(database);
    log.info('workspace persistence attached to SQLite');
  },

  /**
   * Load the workspace registry from the database. First run migrates
   * localStorage-era workspaces into SQLite (upgrade path); later runs
   * trust the database as the source of truth.
   */
  hydrateFromDatabase(): number {
    if (!this.repository) return 0;
    const store = useWorkspaceStore.getState();
    const stored = this.repository.listWorkspaces();
    if (stored.length > 0) {
      useWorkspaceStore.setState({
        workspaces: stored,
        currentWorkspaceId: stored.some((workspace) => workspace.id === store.currentWorkspaceId)
          ? store.currentWorkspaceId
          : stored[0]!.id,
      });
      log.info('workspace registry hydrated from database', { count: stored.length });
      return stored.length;
    }
    if (store.workspaces.length > 0) {
      for (const workspace of store.workspaces) {
        this.repository.createWorkspace(workspace);
      }
      log.info('workspace registry migrated to database', { count: store.workspaces.length });
    }
    return store.workspaces.length;
  },

  /** Detach database persistence (tests). */
  detachDatabase(): void {
    this.unsubscribeWrites?.();
    this.unsubscribeWrites = null;
    if (this.repository) {
      this.repository = null;
      this.engine = new WorkspaceEngine();
      log.info('workspace persistence detached');
    }
  },

  createWorkspace(name: string, description?: string): { ok: boolean; error?: string } {
    try {
      // Save the outgoing workspace session before switching to the new
      // workspace so nothing is lost on creation (008 section 18).
      const outgoing = useWorkspaceStore.getState().currentWorkspace();
      if (outgoing) {
        this.engine.saveSession(outgoing.id);
      }
      const workspace = useWorkspaceStore.getState().createWorkspace(name, description);
      // Start the new workspace from a clean layout.
      this.engine.restoreSession(workspace.id);
      useWorkspaceStore.getState().switchWorkspace(workspace.id);
      log.info('workspace created', { workspaceId: workspace.id, name });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  },

  renameWorkspace(id: string, name: string): void {
    useWorkspaceStore.getState().renameWorkspace(id, name);
  },

  switchWorkspace(id: string): { ok: boolean; error?: string } {
    const store = useWorkspaceStore.getState();
    const current = store.currentWorkspace();
    if (current) {
      this.engine.saveSession(current.id);
    }
    const result = store.switchWorkspace(id);
    if (!result.ok) {
      return result;
    }
    const restored = this.engine.restoreSession(id);
    log.info('workspace switched', { workspaceId: id, restored });
    return { ok: true };
  },

  deleteWorkspace(id: string): { ok: boolean; error?: string } {
    const current = useWorkspaceStore.getState().currentWorkspace();
    if (current && current.id === id) {
      this.engine.saveSession(id);
    }
    const result = useWorkspaceStore.getState().deleteWorkspace(id);
    if (result.ok) {
      this.engine.clearSession(id);
      const next = useWorkspaceStore.getState().currentWorkspace();
      if (next) {
        this.engine.restoreSession(next.id);
      }
    }
    return result;
  },
};

/**
 * Write-through: store-originated WORKSPACE_* bus events become
 * repository writes, keeping SQLite in sync without the components
 * knowing anything about persistence (007 section 2 DATABASE RULES).
 */
function subscribeWriteThrough(database: ShellDatabase): () => void {
  const bus = getEventBus();
  const unsubs = [
    bus.subscribe<{ workspaceId: string; name: string }>('WORKSPACE_CREATED', (event) => {
      try {
        const workspace = useWorkspaceStore
          .getState()
          .workspaces.find((candidate) => candidate.id === event.payload.workspaceId);
        if (workspace) {
          database.workspaces.createWorkspace(workspace);
        }
      } catch (error) {
        log.error('workspace write-through failed', {
          workspaceId: event.payload.workspaceId,
          error: String(error),
        });
      }
    }),
    bus.subscribe<{ workspaceId: string; name: string }>('WORKSPACE_RENAMED', (event) => {
      try {
        database.workspaces.updateWorkspace(event.payload.workspaceId, {
          name: event.payload.name,
        });
      } catch (error) {
        log.error('workspace rename write-through failed', {
          workspaceId: event.payload.workspaceId,
          error: String(error),
        });
      }
    }),
    bus.subscribe<{ workspaceId: string }>('WORKSPACE_DELETED', (event) => {
      try {
        // Sessions cascade via foreign key (004 section 6).
        database.workspaces.deleteWorkspace(event.payload.workspaceId);
      } catch (error) {
        log.error('workspace delete write-through failed', {
          workspaceId: event.payload.workspaceId,
          error: String(error),
        });
      }
    }),
  ];
  return () => unsubs.forEach((unsubscribe) => unsubscribe());
}
