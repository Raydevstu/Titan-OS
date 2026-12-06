import { create } from 'zustand';
import type {
  Bounds,
  OpenTab,
  PanelDirection,
  PanelNode,
  RegisteredApp,
  TitanWindow,
  WindowMode,
  WorkspaceSession,
} from '@titan/types';
import { getLogger } from '@titan/logging';
import { publishStateEvent } from './events-bridge';
import { createTitanId } from './id';
import {
  activateTabInPane,
  closePane as closePaneTree,
  closeTabInTree,
  countTabs,
  createEmptyPane,
  findPane,
  listTabs,
  moveTabToPane,
  nextTabInPane,
  openTabInPane,
  reorderTabInPane,
  setPaneSizes,
  splitPane as splitPaneTree,
} from './window-layout';

const log = getLogger('window-store');

export interface OpenAppOptions {
  readonly mode?: WindowMode;
  readonly paneId?: string;
  readonly bounds?: Partial<Bounds>;
}

export interface WindowState {
  root: PanelNode;
  floatingWindows: readonly TitanWindow[];
  focusedPaneId: string | null;
  /** Floating window z-order; last id renders on top. */
  zOrder: readonly string[];
  activeWindowId: string | null;

  openApp: (app: RegisteredApp, options?: OpenAppOptions) => string;
  closeTab: (paneId: string, tabId: string) => void;
  activateTab: (paneId: string, tabId: string) => void;
  reorderTabs: (paneId: string, draggedTabId: string, beforeTabId: string) => void;
  cycleNextTab: () => void;
  moveTabToPane: (fromPaneId: string, tabId: string, toPaneId: string) => void;
  splitPane: (paneId: string, direction: PanelDirection, moveActiveTab?: boolean) => void;
  closePane: (paneId: string) => void;
  setPaneSizes: (splitId: string, sizes: readonly number[]) => void;
  focusPane: (paneId: string) => void;

  closeWindow: (windowId: string) => void;
  focusWindow: (windowId: string) => void;
  moveWindow: (windowId: string, x: number, y: number) => void;
  resizeWindow: (windowId: string, bounds: Bounds) => void;
  togglePinWindow: (windowId: string) => void;
  maximizeWindow: (windowId: string) => void;
  restoreWindow: (windowId: string) => void;

  hydrateSession: (session: WorkspaceSession) => void;
  exportSession: (workspaceId: string) => WorkspaceSession;
  isAppOpen: (appId: string) => boolean;
  totalTabs: () => number;
}

const DEFAULT_FLOATING_BOUNDS: Bounds = { x: 160, y: 140, width: 520, height: 380 };

/**
 * windowStore - tabs, panes, splits and floating windows
 * (008-Core-Shell-Implementation-Spec section 10).
 * All tree mutations delegate to the pure ops in window-layout.ts.
 */
export const useWindowStore = create<WindowState>()((set, get) => ({
  root: createEmptyPane(createTitanId('pane')),
  floatingWindows: [],
  focusedPaneId: null,
  zOrder: [],
  activeWindowId: null,

  openApp: (app, options = {}) => {
    const mode = options.mode ?? 'embedded';
    const { root, focusedPaneId, floatingWindows } = get();
    if (mode === 'floating') {
      const windowId = createTitanId('win');
      const window: TitanWindow = {
        id: windowId,
        title: app.name,
        icon: app.icon,
        appId: app.id,
        state: 'normal',
        bounds: { ...DEFAULT_FLOATING_BOUNDS, ...options.bounds },
        isPinned: false,
        isFloating: true,
        isMaximized: false,
        workspaceId: '',
        createdAt: Date.now(),
      };
      set({
        floatingWindows: [...floatingWindows, window],
        zOrder: [...get().zOrder.filter((id) => id !== windowId), windowId],
        activeWindowId: windowId,
      });
      publishStateEvent('WINDOW_CREATED', { windowId, appId: app.id }, { source: 'window-store' });
      publishStateEvent('APP_OPENED', { appId: app.id, windowId, mode }, { source: 'window-store' });
      return windowId;
    }

    const requestedPaneId = options.paneId ?? focusedPaneId;
    if (requestedPaneId && !findPane(root, requestedPaneId)) {
      // Splits can collapse; fall back to the first surviving pane.
      log.warn('requested pane no longer exists', { requested: requestedPaneId });
    }
    const safePaneId =
      requestedPaneId && findPane(root, requestedPaneId) ? requestedPaneId : firstPaneId(root);
    const tabId = createTitanId('tab');
    const windowId = createTitanId('win');
    const tab: OpenTab = {
      id: tabId,
      windowId,
      appId: app.id,
      title: app.name,
      openedAt: Date.now(),
    };
    set({
      root: openTabInPane(root, safePaneId, tab),
      focusedPaneId: safePaneId,
      activeWindowId: windowId,
    });
    publishStateEvent('APP_OPENED', { appId: app.id, windowId, tabId, paneId: safePaneId, mode: 'embedded' }, { source: 'window-store' });
    return windowId;
  },

  closeTab: (paneId, tabId) => {
    const { root } = get();
    const host = findPane(root, paneId);
    const tab = host?.tabs.find((entry) => entry.id === tabId);
    if (!tab) return;
    const nextRoot = closeTabInTree(root, paneId, tabId);
    const nextFocused =
      get().focusedPaneId && findPane(nextRoot, get().focusedPaneId ?? '')
        ? get().focusedPaneId
        : firstPaneId(nextRoot);
    set({ root: nextRoot, focusedPaneId: nextFocused });
    publishStateEvent('APP_CLOSED', { appId: tab.appId, tabId }, { source: 'window-store' });
    publishStateEvent('LAYOUT_UPDATED', { reason: 'tab-closed' }, { source: 'window-store' });
  },

  activateTab: (paneId, tabId) => {
    const { root } = get();
    const pane = findPane(root, paneId);
    const tab = pane?.tabs.find((entry) => entry.id === tabId);
    if (!tab) return;
    set({
      root: activateTabInPane(root, paneId, tabId),
      focusedPaneId: paneId,
      activeWindowId: tab.windowId,
    });
    publishStateEvent('LAYOUT_UPDATED', { reason: 'tab-activated' }, { source: 'window-store' });
  },

  reorderTabs: (paneId, draggedTabId, beforeTabId) => {
    const { root } = get();
    if (!findPane(root, paneId)) return;
    set({ root: reorderTabInPane(root, paneId, draggedTabId, beforeTabId) });
    publishStateEvent('LAYOUT_UPDATED', { reason: 'tab-reordered' }, { source: 'window-store' });
  },

  cycleNextTab: () => {
    const { root, focusedPaneId } = get();
    const paneId = focusedPaneId ?? (root.type === 'pane' ? root.id : null);
    if (!paneId) return;
    const pane = findPane(root, paneId);
    const next = pane ? nextTabInPane(pane) : null;
    if (next) {
      set({ root: activateTabInPane(root, paneId, next.id), focusedPaneId: paneId });
      publishStateEvent('LAYOUT_UPDATED', { reason: 'tab-cycle' }, { source: 'window-store' });
    }
  },

  moveTabToPane: (fromPaneId, tabId, toPaneId) => {
    const { root } = get();
    const next = moveTabToPane(root, fromPaneId, tabId, toPaneId);
    if (next === root) return;
    set({ root: next, focusedPaneId: toPaneId });
    publishStateEvent('LAYOUT_UPDATED', { reason: 'tab-moved' }, { source: 'window-store' });
  },

  splitPane: (paneId, direction, moveActiveTab = false) => {
    const { root } = get();
    if (!findPane(root, paneId)) return;
    const newPaneId = createTitanId('pane');
    set({
      root: splitPaneTree(root, paneId, direction, newPaneId, { moveActiveTab }),
      focusedPaneId: moveActiveTab ? newPaneId : paneId,
    });
    publishStateEvent('LAYOUT_UPDATED', { reason: 'pane-split', direction }, { source: 'window-store' });
  },

  closePane: (paneId) => {
    const { root } = get();
    const pane = findPane(root, paneId);
    if (!pane) return;
    const closedAppIds = pane.tabs.map((tab) => tab.appId);
    const nextRoot = closePaneTree(root, paneId);
    set({ root: nextRoot, focusedPaneId: firstPaneId(nextRoot) });
    for (const appId of closedAppIds) {
      publishStateEvent('APP_CLOSED', { appId }, { source: 'window-store' });
    }
    publishStateEvent('LAYOUT_UPDATED', { reason: 'pane-closed' }, { source: 'window-store' });
  },

  setPaneSizes: (splitId, sizes) => {
    const { root } = get();
    set({ root: setPaneSizes(root, splitId, sizes) });
    publishStateEvent('LAYOUT_UPDATED', { reason: 'pane-resized' }, { source: 'window-store' });
  },

  focusPane: (paneId) => {
    const { root } = get();
    if (!findPane(root, paneId)) return;
    set({ focusedPaneId: paneId });
  },

  closeWindow: (windowId) => {
    const { floatingWindows } = get();
    const window = floatingWindows.find((entry) => entry.id === windowId);
    if (!window) return;
    set({
      floatingWindows: floatingWindows.filter((entry) => entry.id !== windowId),
      zOrder: get().zOrder.filter((id) => id !== windowId),
      activeWindowId: get().zOrder.at(-2) ?? null,
    });
    publishStateEvent('WINDOW_DESTROYED', { windowId, appId: window.appId }, { source: 'window-store' });
    publishStateEvent('APP_CLOSED', { appId: window.appId, windowId }, { source: 'window-store' });
  },

  focusWindow: (windowId) => {
    const { floatingWindows, zOrder } = get();
    if (!floatingWindows.some((entry) => entry.id === windowId)) return;
    set({
      zOrder: [...zOrder.filter((id) => id !== windowId), windowId],
      activeWindowId: windowId,
    });
    publishStateEvent('WINDOW_FOCUSED', { windowId }, { source: 'window-store' });
  },

  moveWindow: (windowId, x, y) => {
    set({
      floatingWindows: get().floatingWindows.map((entry) =>
        entry.id === windowId
          ? { ...entry, bounds: { ...entry.bounds, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) } }
          : entry,
      ),
    });
  },

  resizeWindow: (windowId, bounds) => {
    set({
      floatingWindows: get().floatingWindows.map((entry) =>
        entry.id === windowId ? { ...entry, bounds, isMaximized: false } : entry,
      ),
    });
  },

  togglePinWindow: (windowId) => {
    set({
      floatingWindows: get().floatingWindows.map((entry) =>
        entry.id === windowId ? { ...entry, isPinned: !entry.isPinned } : entry,
      ),
    });
  },

  maximizeWindow: (windowId) => {
    set({
      floatingWindows: get().floatingWindows.map((entry) =>
        entry.id === windowId ? { ...entry, isMaximized: true, state: 'maximized' } : entry,
      ),
    });
    publishStateEvent('WINDOW_FOCUSED', { windowId, maximized: true }, { source: 'window-store' });
  },

  restoreWindow: (windowId) => {
    set({
      floatingWindows: get().floatingWindows.map((entry) =>
        entry.id === windowId ? { ...entry, isMaximized: false, state: 'normal' } : entry,
      ),
    });
  },

  hydrateSession: (session) => {
    set({
      root: session.root ?? createEmptyPane(createTitanId('pane')),
      floatingWindows: session.floatingWindows,
      focusedPaneId: session.focusedPaneId,
      zOrder: session.floatingWindows.map((entry) => entry.id),
      activeWindowId: session.floatingWindows.at(-1)?.id ?? null,
    });
    publishStateEvent('WINDOW_RESTORED', { windowCount: session.floatingWindows.length }, { source: 'window-store' });
  },

  exportSession: (workspaceId) => {
    const { root, floatingWindows, focusedPaneId } = get();
    return {
      workspaceId,
      root,
      // Floating windows are stamped with the session's workspace so
      // restored sessions validate against the workspace schema.
      floatingWindows: floatingWindows.map((entry) => ({ ...entry, workspaceId })),
      focusedPaneId,
      savedAt: Date.now(),
    };
  },

  isAppOpen: (appId) => {
    const { root, floatingWindows } = get();
    return listTabs(root).some((tab) => tab.appId === appId) || floatingWindows.some((entry) => entry.appId === appId);
  },

  totalTabs: () => countTabs(get().root),
}));

function firstPaneId(root: PanelNode): string {
  if (root.type === 'pane') return root.id;
  const first = root.children[0];
  return first ? firstPaneId(first) : root.id;
}
