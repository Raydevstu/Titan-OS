import { beforeEach, describe, expect, it } from 'vitest';
import { useWorkspaceStore, useWindowStore } from '@titan/state';
import type { RegisteredApp, WorkspaceSession } from '@titan/types';
import { LocalSessionStorage, WorkspaceEngine } from './engine';

const welcome: RegisteredApp = {
  id: 'titan.welcome',
  name: 'Welcome',
  version: '0.2.0',
  icon: 'home',
  category: 'system',
  entry: 'welcome',
  permissions: [],
  description: 'Welcome view',
  openable: true,
};

describe('WorkspaceEngine', () => {
  let engine: WorkspaceEngine;

  beforeEach(() => {
    localStorage.clear();
    useWorkspaceStore.setState({ workspaces: [], currentWorkspaceId: null });
    useWindowStore.setState({
      root: { id: 'p-engine', type: 'pane', tabs: [], activeTabId: null },
      floatingWindows: [],
      focusedPaneId: 'p-engine',
      zOrder: [],
      activeWindowId: null,
    });
    engine = new WorkspaceEngine(new LocalSessionStorage());
  });

  it('creates the default workspace on first run', () => {
    const workspace = engine.ensureDefaultWorkspace();
    expect(workspace.name).toBe('Default Workspace');
    expect(useWorkspaceStore.getState().currentWorkspaceId).toBe(workspace.id);
    // second call is a no-op
    const again = engine.ensureDefaultWorkspace();
    expect(again.id).toBe(workspace.id);
    expect(useWorkspaceStore.getState().workspaces).toHaveLength(1);
  });

  it('saves, validates and restores sessions round-trip', () => {
    const workspace = engine.ensureDefaultWorkspace();
    useWindowStore.getState().openApp(welcome);
    useWindowStore.getState().openApp(welcome, { mode: 'floating' });

    const saved: WorkspaceSession = engine.saveSession(workspace.id);
    const savedRoot = saved.root;
    expect(savedRoot !== null && savedRoot.type === 'pane' ? savedRoot.tabs : null).toHaveLength(1);
    expect(saved.floatingWindows).toHaveLength(1);

    // wipe the runtime layout, then restore
    useWindowStore.setState({
      root: { id: 'p-fresh', type: 'pane', tabs: [], activeTabId: null },
      floatingWindows: [],
      zOrder: [],
      activeWindowId: null,
      focusedPaneId: 'p-fresh',
    });
    const restored = engine.restoreSession(workspace.id);
    expect(restored).toBe(true);
    const restoredRoot = useWindowStore.getState().root;
    expect(restoredRoot.type === 'pane' ? restoredRoot.tabs : null).toHaveLength(1);
    expect(useWindowStore.getState().floatingWindows).toHaveLength(1);
  });

  it('discards corrupted sessions and starts fresh', () => {
    const workspace = engine.ensureDefaultWorkspace();
    localStorage.setItem(`titan.session.${workspace.id}`, '{not json at all');
    const restored = engine.restoreSession(workspace.id);
    expect(restored).toBe(false);
    const freshRoot = useWindowStore.getState().root;
    expect(freshRoot.type === 'pane' ? freshRoot.tabs : null).toHaveLength(0);

    // structurally invalid but parseable sessions are rejected too
    localStorage.setItem(
      `titan.session.${workspace.id}`,
      JSON.stringify({ workspaceId: workspace.id, root: { type: 'nonsense' } }),
    );
    expect(engine.loadSession(workspace.id).restored).toBe(false);
  });

  it('clears sessions on demand', () => {
    const workspace = engine.ensureDefaultWorkspace();
    engine.saveSession(workspace.id);
    engine.clearSession(workspace.id);
    expect(engine.loadSession(workspace.id).session).toBeNull();
  });
});
