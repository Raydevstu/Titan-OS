import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Workspace } from '@titan/types';
import { publishStateEvent } from './events-bridge';
import { createTitanId } from './id';

export interface WorkspaceState {
  workspaces: readonly Workspace[];
  currentWorkspaceId: string | null;
  createWorkspace: (name: string, description?: string) => Workspace;
  renameWorkspace: (id: string, name: string) => void;
  deleteWorkspace: (id: string) => { ok: boolean; error?: string };
  switchWorkspace: (id: string) => { ok: boolean; error?: string };
  currentWorkspace: () => Workspace | null;
}

/**
 * workspaceStore - workspace registry + switching (008 section 9).
 * Session layout persistence per workspace is orchestrated by the shell's
 * workspace-service, which reacts to WORKSPACE_CHANGED events.
 */
export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      workspaces: [],
      currentWorkspaceId: null,
      createWorkspace: (name, description = '') => {
        const trimmed = name.trim();
        if (trimmed.length === 0) {
          throw new Error('Workspace name must not be empty');
        }
        const workspace: Workspace = {
          id: createTitanId('ws'),
          name: trimmed,
          description,
          theme: 'titan-dark',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        set((state) => ({ workspaces: [...state.workspaces, workspace] }));
        publishStateEvent('WORKSPACE_CREATED', { workspaceId: workspace.id, name }, { source: 'workspace-store' });
        return workspace;
      },
      renameWorkspace: (id, name) => {
        const trimmed = name.trim();
        if (trimmed.length === 0) return;
        set((state) => ({
          workspaces: state.workspaces.map((workspace) =>
            workspace.id === id ? { ...workspace, name: trimmed, updatedAt: Date.now() } : workspace,
          ),
        }));
        publishStateEvent('WORKSPACE_RENAMED', { workspaceId: id, name: trimmed }, { source: 'workspace-store' });
      },
      deleteWorkspace: (id) => {
        const { workspaces, currentWorkspaceId } = get();
        if (!workspaces.some((workspace) => workspace.id === id)) {
          return { ok: false, error: 'Unknown workspace' };
        }
        if (workspaces.length <= 1) {
          return { ok: false, error: 'At least one workspace must remain' };
        }
        const remaining = workspaces.filter((workspace) => workspace.id !== id);
        const nextCurrent =
          currentWorkspaceId === id ? (remaining[0]?.id ?? null) : currentWorkspaceId;
        set({ workspaces: remaining, currentWorkspaceId: nextCurrent });
        publishStateEvent('WORKSPACE_DELETED', { workspaceId: id }, { source: 'workspace-store' });
        if (currentWorkspaceId === id && nextCurrent) {
          publishStateEvent('WORKSPACE_CHANGED', { workspaceId: nextCurrent }, { source: 'workspace-store' });
        }
        return { ok: true };
      },
      switchWorkspace: (id) => {
        const { workspaces } = get();
        if (!workspaces.some((workspace) => workspace.id === id)) {
          return { ok: false, error: 'Unknown workspace' };
        }
        set({ currentWorkspaceId: id });
        publishStateEvent(
          'WORKSPACE_CHANGED',
          { workspaceId: id },
          { source: 'workspace-store' },
        );
        publishStateEvent(
          'WORKSPACE_LOADED',
          { workspaceId: id },
          { source: 'workspace-store' },
        );
        return { ok: true };
      },
      currentWorkspace: () => {
        const { workspaces, currentWorkspaceId } = get();
        return workspaces.find((workspace) => workspace.id === currentWorkspaceId) ?? null;
      },
    }),
    {
      name: 'titan.workspaces',
      version: 1,
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
