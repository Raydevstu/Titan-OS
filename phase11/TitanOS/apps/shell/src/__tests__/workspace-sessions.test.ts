import { describe, expect, it } from 'vitest';
import { useWindowStore, useWorkspaceStore } from '@titan/state';
import { layoutService } from '../services/layout-service';
import { windowService } from '../services/window-service';
import { workspaceService } from '../services/workspace-service';
import { prepareShellRuntime, resetShellState } from '../test/harness';

/** Tabs of the current root pane (root is a pane in these tests). */
function tabsInRoot() {
  const root = useWindowStore.getState().root;
  return root.type === 'pane' ? root.tabs : [];
}

/**
 * Workspace switching + session persistence integration
 * (008 sections 9, 18, 26; Phase 2 acceptance: "Layout Persists").
 */
describe('workspace sessions', () => {
  it('saves the outgoing session and restores the incoming one when switching', async () => {
    await resetShellState();
    prepareShellRuntime();

    const alpha = workspaceService.createWorkspace('Alpha');
    expect(alpha.ok).toBe(true);
    const alphaId = useWorkspaceStore.getState().workspaces.find((w) => w.name === 'Alpha')?.id;
    expect(alphaId).toBeDefined();
    windowService.openApp({ appId: 'titan.welcome' });
    windowService.openApp({ appId: 'titan.app-catalog' });
    expect(tabsInRoot()).toHaveLength(2);

    // switching persists Alpha's layout...
    const beta = workspaceService.createWorkspace('Beta');
    expect(beta.ok).toBe(true);
    expect(tabsInRoot()).toHaveLength(0);

    // ...and restores it when switching back
    workspaceService.switchWorkspace(alphaId!);
    expect(tabsInRoot()).toHaveLength(2);
    expect(tabsInRoot().map((tab) => tab.appId)).toEqual(['titan.welcome', 'titan.app-catalog']);

    // Beta session is empty and independent
    const betaId = useWorkspaceStore.getState().workspaces.find((w) => w.name === 'Beta')?.id;
    workspaceService.switchWorkspace(betaId!);
    expect(tabsInRoot()).toHaveLength(0);
  });

  it('autosaves the session on layout changes (debounced flush)', async () => {
    await resetShellState();
    prepareShellRuntime();
    layoutService.dispose();

    const workspace = useWorkspaceStore.getState().createWorkspace('Autosave');
    useWorkspaceStore.getState().switchWorkspace(workspace.id);
    layoutService.init();

    windowService.openApp({ appId: 'titan.welcome' });
    layoutService.flush();

    const saved = localStorage.getItem(`titan.session.${workspace.id}`);
    expect(saved).not.toBeNull();
    const parsed = JSON.parse(saved ?? '{}') as { root?: { tabs?: unknown[] } };
    expect(parsed.root?.tabs).toHaveLength(1);
  });

  it('guards deletion: at least one workspace remains', async () => {
    await resetShellState();
    prepareShellRuntime();

    workspaceService.createWorkspace('Alpha');
    workspaceService.createWorkspace('Beta');
    expect(useWorkspaceStore.getState().workspaces).toHaveLength(2);

    const alphaId = useWorkspaceStore.getState().workspaces.find((w) => w.name === 'Alpha')?.id;
    const result = workspaceService.deleteWorkspace(alphaId!);
    expect(result.ok).toBe(true);
    expect(useWorkspaceStore.getState().workspaces).toHaveLength(1);
  });
});
