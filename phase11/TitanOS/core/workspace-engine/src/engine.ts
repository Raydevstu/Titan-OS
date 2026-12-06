import type { PanelNode, Workspace, WorkspaceSession } from '@titan/types';
import { workspaceSessionSchema } from '@titan/validation';
import { getLogger } from '@titan/logging';
import { createEmptyPane, useWindowStore, useWorkspaceStore, createTitanId } from '@titan/state';

const log = getLogger('workspace-engine');

/**
 * WorkspaceEngine - session persistence and recovery for workspaces
 * (008 sections 18 + 26). Phase 2 persists sessions through the runtime
 * storage adapter; the Phase 3 persistence layer swaps this repository
 * for SQLite-backed workspace_sessions.
 */
export class WorkspaceEngine {
  constructor(private readonly storage: SessionStorage = new LocalSessionStorage()) {}

  /** Create the default workspace when the registry is empty (first run). */
  ensureDefaultWorkspace(): Workspace {
    const store = useWorkspaceStore.getState();
    const existing = store.workspaces;
    if (existing.length > 0) {
      const current = store.currentWorkspace();
      return current ?? existing[0] as Workspace;
    }
    const workspace = store.createWorkspace('Default Workspace', 'Created on first launch');
    store.switchWorkspace(workspace.id);
    return workspace;
  }

  /** Persist the current window layout as the workspace session. */
  saveSession(workspaceId: string): WorkspaceSession {
    const session = useWindowStore.getState().exportSession(workspaceId);
    this.storage.write(workspaceId, session);
    log.debug('session saved', { workspaceId, savedAt: session.savedAt });
    return session;
  }

  /**
   * Load and validate a persisted session. Corrupted sessions are
   * discarded (fail-safe: empty layout, never a crash).
   */
  loadSession(workspaceId: string): { session: WorkspaceSession | null; restored: boolean } {
    const raw = this.storage.read(workspaceId);
    if (!raw) {
      return { session: null, restored: false };
    }
    const parsed = workspaceSessionSchema.safeParse(raw);
    if (!parsed.success) {
      log.warn('persisted session failed validation; starting fresh', {
        workspaceId,
        issues: parsed.error.issues.length,
      });
      this.storage.clear(workspaceId);
      return { session: null, restored: false };
    }
    const session = parsed.data as WorkspaceSession;
    return { session, restored: true };
  }

  /** Hydrate the window store from a session (crash recovery). */
  restoreSession(workspaceId: string): boolean {
    const { session, restored } = this.loadSession(workspaceId);
    if (session) {
      useWindowStore.getState().hydrateSession(session);
    } else {
      useWindowStore
        .getState()
        .hydrateSession({
          workspaceId,
          root: createEmptyPane(createTitanId('pane')),
          floatingWindows: [],
          focusedPaneId: null,
          savedAt: Date.now(),
        });
    }
    return restored;
  }

  clearSession(workspaceId: string): void {
    this.storage.clear(workspaceId);
  }

  /** Empty layout used when a workspace has no tabs. */
  static emptyLayout(): PanelNode {
    return createEmptyPane(createTitanId('pane'));
  }
}

/** Session storage contract (localStorage today, SQLite in Phase 3). */
export interface SessionStorage {
  read(workspaceId: string): unknown;
  write(workspaceId: string, session: WorkspaceSession): void;
  clear(workspaceId: string): void;
}

export class LocalSessionStorage implements SessionStorage {
  private key(workspaceId: string): string {
    return `titan.session.${workspaceId}`;
  }

  read(workspaceId: string): unknown {
    try {
      const raw = localStorage.getItem(this.key(workspaceId));
      return raw ? (JSON.parse(raw) as unknown) : null;
    } catch (error) {
      log.warn('session read failed', { workspaceId, error: String(error) });
      return null;
    }
  }

  write(workspaceId: string, session: WorkspaceSession): void {
    try {
      localStorage.setItem(this.key(workspaceId), JSON.stringify(session));
    } catch (error) {
      log.error('session write failed', { workspaceId, error: String(error) });
    }
  }

  clear(workspaceId: string): void {
    try {
      localStorage.removeItem(this.key(workspaceId));
    } catch (error) {
      log.warn('session clear failed', { workspaceId, error: String(error) });
    }
  }
}
