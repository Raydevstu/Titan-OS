/**
 * WorkspaceRepository - workspace CRUD, layout storage, workspace
 * sessions and recovery (007 section 21).
 *
 * Session methods are synchronous on purpose: both SQLite drivers are
 * synchronous engines, and the SessionStorage swap point (core
 * workspace-engine) is a synchronous contract. The workspace registry
 * itself is validated with workspaceSchema before touching SQL.
 */
import type { PanelNode, Workspace, WorkspaceSession } from '@titan/types';
import { workspaceSchema } from '@titan/validation';
import type { DatabaseClient } from '../client';
import type { AuditSink } from './audit';
import { MemoryCache } from '../cache/memory-cache';
import type { SqlRow } from '../provider/driver';

export interface WorkspacePatch {
  readonly name?: string;
  readonly description?: string;
  readonly theme?: string;
}

const WORKSPACE_COLUMNS =
  'id, name, description, theme, layout_state, dashboard_state, is_default, created_at, updated_at';

export class WorkspaceRepository {
  private readonly layoutCache = new MemoryCache<unknown>({ maxEntries: 64, ttlMs: 120_000 });
  private readonly sessionCache = new MemoryCache<unknown>({ maxEntries: 64, ttlMs: 120_000 });

  constructor(
    private readonly client: DatabaseClient,
    private readonly audit: AuditSink,
  ) {}

  /** Create a workspace row from a validated domain object. */
  createWorkspace(workspace: Workspace): Workspace {
    const validated = workspaceSchema.parse(workspace);
    this.client.withTransaction(['workspaces'], () => {
      this.client.run(
        `INSERT INTO workspaces (${WORKSPACE_COLUMNS})
         VALUES (?, ?, ?, ?, NULL, NULL, 0, ?, ?)`,
        [
          validated.id,
          validated.name,
          validated.description,
          validated.theme,
          validated.createdAt,
          validated.updatedAt,
        ],
      );
    });
    this.audit.record({
      entity: 'workspace',
      entityId: validated.id,
      action: 'CREATE',
      timestamp: Date.now(),
    });
    return validated;
  }

  /** Fetch one workspace, or null. */
  getWorkspace(id: string): Workspace | null {
    const row = this.client.get(
      `SELECT ${WORKSPACE_COLUMNS} FROM workspaces WHERE id = ?`,
      [id],
    );
    return row ? mapWorkspaceRow(row) : null;
  }

  /** All workspaces ordered by creation time. */
  listWorkspaces(): Workspace[] {
    const rows = this.client.all(
      `SELECT ${WORKSPACE_COLUMNS} FROM workspaces ORDER BY created_at ASC`,
    );
    return rows.map((row) => mapWorkspaceRow(row));
  }

  /** Update editable workspace fields. */
  updateWorkspace(id: string, patch: WorkspacePatch): Workspace | null {
    const current = this.getWorkspace(id);
    if (!current) return null;
    const next = workspaceSchema.parse({ ...current, ...patch, updatedAt: Date.now() });
    this.client.withTransaction(['workspaces'], () => {
      this.client.run(
        `UPDATE workspaces
         SET name = ?, description = ?, theme = ?, updated_at = ?
         WHERE id = ?`,
        [next.name, next.description, next.theme, next.updatedAt, id],
      );
    });
    this.audit.record({
      entity: 'workspace',
      entityId: id,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
    return next;
  }

  /**
   * Delete a workspace; workspace_sessions rows cascade via foreign key
   * (004 section 6) and cached state is dropped with them.
   */
  deleteWorkspace(id: string): void {
    this.client.withTransaction(['workspaces', 'workspace_sessions'], () => {
      this.client.run('DELETE FROM workspaces WHERE id = ?', [id]);
    });
    this.layoutCache.delete(id);
    this.sessionCache.delete(id);
    this.audit.record({
      entity: 'workspace',
      entityId: id,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  /** Persist a workspace-level layout document (007 section 21). */
  saveLayout(workspaceId: string, layout: unknown): void {
    this.client.withTransaction(['workspaces'], () => {
      this.client.run(
        `UPDATE workspaces SET layout_state = ?, updated_at = ? WHERE id = ?`,
        [JSON.stringify(layout), Date.now(), workspaceId],
      );
    });
    this.layoutCache.set(workspaceId, layout);
  }

  /** Restore a workspace-level layout document (007 section 21). */
  restoreLayout(workspaceId: string): unknown | null {
    const cached = this.layoutCache.get(workspaceId);
    if (cached !== null) return cached;
    const row = this.client.get('SELECT layout_state FROM workspaces WHERE id = ?', [workspaceId]);
    if (!row || row.layout_state === null) return null;
    try {
      const layout = JSON.parse(String(row.layout_state)) as unknown;
      this.layoutCache.set(workspaceId, layout);
      return layout;
    } catch {
      return null;
    }
  }

  // ---- workspace_sessions (crash recovery, 004 section 6) ----

  /**
   * Persist the current session of a workspace (upsert keyed by
   * workspace_id). Synchronous: the SessionStorage swap point and the
   * layout autosave path call it directly.
   */
  saveSession(workspaceId: string, session: WorkspaceSession): void {
    const { openedApps, activeTabs } = summarizeSession(session);
    const rowId = this.client.get(
      'SELECT id FROM workspace_sessions WHERE workspace_id = ?',
      [workspaceId],
    );
    const id = rowId ? String(rowId.id) : `session:${workspaceId}`;
    this.client.withTransaction(['workspace_sessions'], () => {
      this.client.run(
        `INSERT INTO workspace_sessions (id, workspace_id, opened_apps, active_tabs, layout_state, last_accessed)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (workspace_id) DO UPDATE SET
           opened_apps = excluded.opened_apps,
           active_tabs = excluded.active_tabs,
           layout_state = excluded.layout_state,
           last_accessed = excluded.last_accessed`,
        [
          id,
          workspaceId,
          JSON.stringify(openedApps),
          JSON.stringify(activeTabs),
          JSON.stringify(session),
          session.savedAt,
        ],
      );
    });
    this.sessionCache.set(workspaceId, session);
    this.audit.record({
      entity: 'workspace_session',
      entityId: workspaceId,
      action: 'UPDATE',
      timestamp: Date.now(),
    });
  }

  /** Read and parse a persisted session; null when none exists. */
  readSession(workspaceId: string): unknown | null {
    const cached = this.sessionCache.get(workspaceId);
    if (cached !== null) return cached;
    const row = this.client.get(
      'SELECT layout_state FROM workspace_sessions WHERE workspace_id = ?',
      [workspaceId],
    );
    if (!row || row.layout_state === null) return null;
    try {
      const session = JSON.parse(String(row.layout_state)) as unknown;
      this.sessionCache.set(workspaceId, session);
      return session;
    } catch {
      return null;
    }
  }

  /** Drop a workspace's persisted session (007 section 21 recovery reset). */
  clearSession(workspaceId: string): void {
    this.client.withTransaction(['workspace_sessions'], () => {
      this.client.run('DELETE FROM workspace_sessions WHERE workspace_id = ?', [workspaceId]);
    });
    this.sessionCache.delete(workspaceId);
    this.audit.record({
      entity: 'workspace_session',
      entityId: workspaceId,
      action: 'DELETE',
      timestamp: Date.now(),
    });
  }

  /** Last-accessed timestamp of a persisted session (recovery UI). */
  sessionLastAccessed(workspaceId: string): number | null {
    const row = this.client.get(
      'SELECT last_accessed FROM workspace_sessions WHERE workspace_id = ?',
      [workspaceId],
    );
    return row ? Number(row.last_accessed) : null;
  }

  /** Drop cached rows (tests, imports). */
  clearCache(): void {
    this.layoutCache.clear();
    this.sessionCache.clear();
  }
}

function mapWorkspaceRow(row: SqlRow): Workspace {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ''),
    theme: String(row.theme ?? 'titan-dark'),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

/** Derive opened_apps / active_tabs summaries from a session tree. */
function summarizeSession(session: WorkspaceSession): {
  openedApps: string[];
  activeTabs: string[];
} {
  const openedApps = new Set<string>();
  const activeTabs: string[] = [];
  walkPanels(session.root, (pane) => {
    for (const tab of pane.tabs) {
      openedApps.add(tab.appId);
      if (pane.activeTabId === tab.id) {
        activeTabs.push(tab.id);
      }
    }
  });
  for (const floating of session.floatingWindows) {
    openedApps.add(floating.appId);
    activeTabs.push(floating.id);
  }
  return { openedApps: [...openedApps], activeTabs };
}

function walkPanels(node: PanelNode | null, visit: (pane: Extract<PanelNode, { type: 'pane' }>) => void): void {
  if (!node) return;
  if (node.type === 'pane') {
    visit(node);
    return;
  }
  for (const child of node.children) {
    walkPanels(child, visit);
  }
}
