import { beforeEach, describe, expect, it } from 'vitest';
import type { RegisteredApp } from '@titan/types';
import { usePluginStore } from './plugin-store';
import { useShellStore } from './shell-store';
import { useSettingsStore } from './settings-store';
import { useWindowStore } from './window-store';
import { useWorkspaceStore } from './workspace-store';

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

const settings: RegisteredApp = { ...welcome, id: 'titan.settings', name: 'Settings', icon: 'settings' };

/** Narrow the root tree to a pane for direct assertions in these tests. */
function asPane(node: import('@titan/types').PanelNode): import('@titan/types').PaneNode {
  if (node.type !== 'pane') throw new Error(`expected pane root, got ${node.type}`);
  return node;
}

describe('windowStore', () => {
  beforeEach(() => {
    useWindowStore.setState({
      root: { id: 'p-root', type: 'pane', tabs: [], activeTabId: null },
      floatingWindows: [],
      focusedPaneId: 'p-root',
      zOrder: [],
      activeWindowId: null,
    });
  });

  it('opens apps as embedded tabs and tracks active tab', () => {
    const store = useWindowStore.getState();
    store.openApp(welcome);
    store.openApp(settings);
    const state = useWindowStore.getState();
    const root = asPane(state.root);
    expect(root.tabs).toHaveLength(2);
    expect(root.activeTabId).toBe(root.tabs[1]?.id);
    expect(state.focusedPaneId).toBe('p-root');
    expect(useWindowStore.getState().isAppOpen('titan.welcome')).toBe(true);
  });

  it('closes tabs and keeps remaining tabs intact', () => {
    const store = useWindowStore.getState();
    store.openApp(welcome);
    store.openApp(settings);
    const rootAfterOpen = useWindowStore.getState().root;
    const firstTabId = asPane(rootAfterOpen).tabs[0]?.id ?? '';
    useWindowStore.getState().closeTab('p-root', firstTabId);
    const state = useWindowStore.getState();
    const root = asPane(state.root);
    expect(root.tabs).toHaveLength(1);
    expect(root.tabs[0]?.appId).toBe('titan.settings');
    expect(root.activeTabId).toBe(root.tabs[0]?.id);
  });

  it('splits panes and moves the active tab into the new pane', () => {
    useWindowStore.getState().openApp(welcome);
    useWindowStore.getState().splitPane('p-root', 'row', true);
    const state = useWindowStore.getState();
    expect(state.root.type).toBe('split');
    if (state.root.type === 'split') {
      expect(state.root.direction).toBe('row');
      expect(state.root.children).toHaveLength(2);
      expect(state.root.children[1]?.type).toBe('pane');
      const newPane = state.root.children[1];
      expect(newPane && newPane.type === 'pane' ? newPane.tabs.length : 0).toBe(1);
    }
    expect(useWindowStore.getState().totalTabs()).toBe(1);
  });

  it('manages floating windows: open, focus, move, resize, pin, close', () => {
    const windowId = useWindowStore.getState().openApp(welcome, { mode: 'floating' });
    expect(useWindowStore.getState().floatingWindows).toHaveLength(1);

    const second = useWindowStore.getState().openApp(settings, { mode: 'floating' });
    useWindowStore.getState().focusWindow(windowId);
    expect(useWindowStore.getState().activeWindowId).toBe(windowId);
    expect(useWindowStore.getState().zOrder.at(-1)).toBe(windowId);

    useWindowStore.getState().moveWindow(windowId, 40, 60);
    const win = useWindowStore.getState().floatingWindows.find((w) => w.id === windowId);
    expect(win?.bounds.x).toBe(40);
    expect(win?.bounds.y).toBe(60);

    useWindowStore.getState().resizeWindow(windowId, { x: 1, y: 1, width: 800, height: 600 });
    useWindowStore.getState().togglePinWindow(windowId);
    const updated = useWindowStore.getState().floatingWindows.find((w) => w.id === windowId);
    expect(updated?.bounds.width).toBe(800);
    expect(updated?.isPinned).toBe(true);

    useWindowStore.getState().maximizeWindow(second);
    useWindowStore.getState().restoreWindow(second);
    expect(
      useWindowStore.getState().floatingWindows.find((w) => w.id === second)?.isMaximized,
    ).toBe(false);

    useWindowStore.getState().closeWindow(windowId);
    expect(useWindowStore.getState().floatingWindows).toHaveLength(1);
    expect(useWindowStore.getState().floatingWindows[0]?.id).toBe(second);
  });

  it('exports and rehydrates sessions (crash recovery)', () => {
    useWindowStore.getState().openApp(welcome);
    const floatingId = useWindowStore.getState().openApp(settings, { mode: 'floating' });
    const session = useWindowStore.getState().exportSession('ws-1');
    expect(session.workspaceId).toBe('ws-1');
    expect(asPane(session.root ?? { id: 'none', type: 'pane', tabs: [], activeTabId: null }).tabs).toHaveLength(1);
    expect(session.floatingWindows).toHaveLength(1);
    expect(session.savedAt).toBeGreaterThan(0);

    useWindowStore.setState({
      root: { id: 'p-fresh', type: 'pane', tabs: [], activeTabId: null },
      floatingWindows: [],
      zOrder: [],
      activeWindowId: null,
      focusedPaneId: 'p-fresh',
    });
    useWindowStore.getState().hydrateSession(session);
    const restored = useWindowStore.getState();
    expect(asPane(restored.root).tabs).toHaveLength(1);
    expect(restored.floatingWindows[0]?.id).toBe(floatingId);
  });
});

describe('workspaceStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useWorkspaceStore.setState({ workspaces: [], currentWorkspaceId: null });
  });

  it('creates, renames, switches and guards deletion', () => {
    const a = useWorkspaceStore.getState().createWorkspace('Alpha');
    const b = useWorkspaceStore.getState().createWorkspace('Beta');
    expect(useWorkspaceStore.getState().workspaces).toHaveLength(2);

    useWorkspaceStore.getState().renameWorkspace(b.id, 'Beta Prime');
    expect(useWorkspaceStore.getState().workspaces[1]?.name).toBe('Beta Prime');

    useWorkspaceStore.getState().switchWorkspace(a.id);
    expect(useWorkspaceStore.getState().currentWorkspace()?.name).toBe('Alpha');
    expect(useWorkspaceStore.getState().switchWorkspace('missing').ok).toBe(false);

    expect(useWorkspaceStore.getState().deleteWorkspace('missing').ok).toBe(false);
    useWorkspaceStore.getState().switchWorkspace(b.id);
    // deleting the current workspace falls back to the remaining one
    const result = useWorkspaceStore.getState().deleteWorkspace(b.id);
    expect(result.ok).toBe(true);
    expect(useWorkspaceStore.getState().currentWorkspaceId).toBe(a.id);
    // last workspace cannot be deleted
    expect(useWorkspaceStore.getState().deleteWorkspace(a.id).ok).toBe(false);
  });

  it('rejects empty names', () => {
    expect(() => useWorkspaceStore.getState().createWorkspace('   ')).toThrow();
  });
});

describe('settingsStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useSettingsStore.setState({ settings: useSettingsStore.getState().settings });
  });

  it('updates partial settings and persists to localStorage', () => {
    useSettingsStore.getState().updateSettings({ themeMode: 'dark', dockVisible: false });
    const settings = useSettingsStore.getState().settings;
    expect(settings.themeMode).toBe('dark');
    expect(settings.dockVisible).toBe(false);
    expect(settings.autosaveIntervalMs).toBe(500);
    const persisted = JSON.parse(localStorage.getItem('titan.settings') ?? '{}');
    expect(persisted.state.settings.themeMode).toBe('dark');

    useSettingsStore.getState().resetSettings();
    expect(useSettingsStore.getState().settings.dockVisible).toBe(true);
  });
});

describe('shellStore + pluginStore', () => {
  it('tracks boot stages and runtime mode', () => {
    const store = useShellStore.getState();
    store.setStage('event-bus');
    expect(useShellStore.getState().bootStage).toBe('event-bus');
    useShellStore.getState().markReady('web');
    expect(useShellStore.getState().initialized).toBe(true);
    expect(useShellStore.getState().status).toBe('ready');
    useShellStore.getState().markFailed('boot error');
    expect(useShellStore.getState().bootStage).toBe('failed');
  });

  it('registers apps and enforces uniqueness', () => {
    usePluginStore.getState().registerApp(welcome);
    expect(usePluginStore.getState().isRegistered('titan.welcome')).toBe(true);
    expect(usePluginStore.getState().getApp('titan.welcome')?.name).toBe('Welcome');
    expect(() => usePluginStore.getState().registerApp(welcome)).toThrow(/already registered/);
    usePluginStore.getState().setPhase('titan.welcome', 'running');
    expect(usePluginStore.getState().phases['titan.welcome']).toBe('running');
    usePluginStore.getState().unregisterApp('titan.welcome');
    expect(usePluginStore.getState().isRegistered('titan.welcome')).toBe(false);
  });
});
