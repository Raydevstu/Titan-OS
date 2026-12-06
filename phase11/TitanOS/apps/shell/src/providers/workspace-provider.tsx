import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import type { Workspace, WorkspaceSummary } from '@titan/types';
import { listTabs, useWindowStore, useWorkspaceStore } from '@titan/state';
import { workspaceService } from '../services/workspace-service';

interface WorkspaceContextValue {
  current: Workspace | null;
  workspaces: readonly Workspace[];
  summaries: readonly WorkspaceSummary[];
  switchWorkspace: (id: string) => void;
  createWorkspace: (name: string, description?: string) => { ok: boolean; error?: string };
  renameWorkspace: (id: string, name: string) => void;
  deleteWorkspace: (id: string) => { ok: boolean; error?: string };
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/**
 * WorkspaceProvider - reactive workspace access for the shell surface
 * (008 section 5 WorkspaceProvider). Actions delegate to workspace-service,
 * which persists sessions on every switch.
 */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const workspaces = useWorkspaceStore((state) => state.workspaces);
  const currentWorkspaceId = useWorkspaceStore((state) => state.currentWorkspaceId);
  const root = useWindowStore((state) => state.root);

  const current = useMemo(
    () => workspaces.find((workspace) => workspace.id === currentWorkspaceId) ?? null,
    [workspaces, currentWorkspaceId],
  );

  const summaries = useMemo<readonly WorkspaceSummary[]>(() => {
    const openCount = new Map<string, number>();
    for (const tab of listTabs(root)) {
      openCount.set(tab.appId, (openCount.get(tab.appId) ?? 0) + 1);
    }
    return workspaces.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      openAppCount: workspace.id === currentWorkspaceId ? openCount.size : 0,
      updatedAt: workspace.updatedAt,
    }));
  }, [workspaces, currentWorkspaceId, root]);

  const switchWorkspace = useCallback((id: string) => {
    workspaceService.switchWorkspace(id);
  }, []);

  const createWorkspace = useCallback((name: string, description?: string) => {
    return workspaceService.createWorkspace(name, description);
  }, []);

  const renameWorkspace = useCallback((id: string, name: string) => {
    workspaceService.renameWorkspace(id, name);
  }, []);

  const deleteWorkspace = useCallback((id: string) => {
    return workspaceService.deleteWorkspace(id);
  }, []);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      current,
      workspaces,
      summaries,
      switchWorkspace,
      createWorkspace,
      renameWorkspace,
      deleteWorkspace,
    }),
    [current, workspaces, summaries, switchWorkspace, createWorkspace, renameWorkspace, deleteWorkspace],
  );

  return (
    <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return context;
}
