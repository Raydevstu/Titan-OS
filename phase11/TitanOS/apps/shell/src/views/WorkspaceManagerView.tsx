import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Input, Panel, PanelHeader } from '@titan/ui';
import { useWorkspace } from '../providers/workspace-provider';

/**
 * WorkspaceManagerView - create, rename, switch and delete workspaces
 * (002 section 7 Workspace / 008 section 9). Deleting the active
 * workspace falls back to the next remaining workspace; at least one
 * workspace must always exist.
 */
export function WorkspaceManagerView() {
  const { current, workspaces, switchWorkspace, createWorkspace, renameWorkspace, deleteWorkspace } =
    useWorkspace();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  function submitCreate(): void {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError('Enter a workspace name first.');
      return;
    }
    const result = createWorkspace(trimmed);
    if (!result.ok) {
      setError(result.error ?? 'Failed to create workspace');
      return;
    }
    setName('');
    setError(null);
  }

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <header>
          <h1 className="text-lg font-semibold tracking-tight">Workspace Manager</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Each workspace keeps its own open apps, panel layout and session.
          </p>
        </header>

        <Panel>
          <PanelHeader title="Create workspace" description="Unlimited workspaces per user (001 section 7)" />
          <div className="flex items-center gap-2 px-4 py-3">
            <Input
              aria-label="New workspace name"
              placeholder="Workspace name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submitCreate();
              }}
            />
            <Button onClick={submitCreate} size="sm" className="shrink-0">
              <Plus size={14} /> Create
            </Button>
          </div>
          {error ? <p className="px-4 pb-3 text-xs text-destructive">{error}</p> : null}
        </Panel>

        <Panel>
          <PanelHeader title="Workspaces" description={`${workspaces.length} registered`} />
          <ul className="divide-y divide-border">
            {workspaces.map((workspace) => {
              const active = workspace.id === current?.id;
              return (
                <li key={workspace.id} className="flex items-center gap-3 px-4 py-3">
                  {renamingId === workspace.id ? (
                    <>
                      <Input
                        aria-label="Rename workspace"
                        value={renameValue}
                        autoFocus
                        onChange={(event) => setRenameValue(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            renameWorkspace(workspace.id, renameValue);
                            setRenamingId(null);
                          }
                          if (event.key === 'Escape') setRenamingId(null);
                        }}
                        className="h-8"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          renameWorkspace(workspace.id, renameValue);
                          setRenamingId(null);
                        }}
                      >
                        Save
                      </Button>
                    </>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 truncate text-sm font-medium">
                          {workspace.name}
                          {active ? <Badge>Current</Badge> : null}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          Created {new Date(workspace.createdAt).toLocaleDateString()} · theme {workspace.theme}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setRenamingId(workspace.id);
                            setRenameValue(workspace.name);
                          }}
                          disabled={active}
                        >
                          Rename
                        </Button>
                        <Button
                          size="sm"
                          variant={active ? 'secondary' : 'default'}
                          onClick={() => switchWorkspace(workspace.id)}
                          disabled={active}
                        >
                          {active ? 'Active' : 'Switch'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete ${workspace.name}`}
                          disabled={workspaces.length <= 1}
                          onClick={() => {
                            const result = deleteWorkspace(workspace.id);
                            if (!result.ok) {
                              setError(result.error ?? 'Delete failed');
                            }
                          }}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>

        <p className="pb-2 text-[11px] text-muted-foreground">
          Sessions autosave to this device and restore on restart (crash recovery, 001 section 17).
          SQLite-backed workspace persistence ships with Phase 3.
        </p>
      </div>
    </div>
  );
}
