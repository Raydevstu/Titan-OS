import type { OpenTab, PanelDirection, PanelNode, PaneNode, SplitNode } from '@titan/types';

/**
 * Pure, immutable operations on the workspace panel tree.
 * These functions are the reduction core of the window manager
 * (008-Core-Shell-Implementation-Spec sections 12-14): tabs, panes and
 * nested splits. No store, no React, no side effects - fully testable.
 */

export function createEmptyPane(id: string): PaneNode {
  return { id, type: 'pane', tabs: [], activeTabId: null };
}

export function createSplit(
  id: string,
  direction: PanelDirection,
  children: readonly PanelNode[],
): SplitNode {
  return { id, type: 'split', direction, children, sizes: children.map(() => 100 / children.length) };
}

/** Depth-limited tree search for a pane by id. */
export function findPane(root: PanelNode, paneId: string): PaneNode | null {
  if (root.type === 'pane') return root.id === paneId ? root : null;
  for (const child of root.children) {
    const hit = findPane(child, paneId);
    if (hit) return hit;
  }
  return null;
}

/** Locate the pane that currently hosts a tab. */
export function findTabHost(
  root: PanelNode,
  tabId: string,
): { pane: PaneNode; index: number } | null {
  if (root.type === 'pane') {
    const index = root.tabs.findIndex((tab) => tab.id === tabId);
    return index >= 0 ? { pane: root, index } : null;
  }
  for (const child of root.children) {
    const hit = findTabHost(child, tabId);
    if (hit) return hit;
  }
  return null;
}

/** Immutably replace one pane in the tree. */
export function replacePane(
  root: PanelNode,
  paneId: string,
  updater: (pane: PaneNode) => PaneNode,
): PanelNode {
  if (root.type === 'pane') {
    return root.id === paneId ? updater(root) : root;
  }
  return { ...root, children: root.children.map((child) => replacePane(child, paneId, updater)) };
}

/** Open a tab inside a pane and make it active. */
export function openTabInPane(root: PanelNode, paneId: string, tab: OpenTab): PanelNode {
  return replacePane(root, paneId, (pane) => ({
    ...pane,
    tabs: [...pane.tabs, tab],
    activeTabId: tab.id,
  }));
}

/** Activate an existing tab inside a pane. */
export function activateTabInPane(root: PanelNode, paneId: string, tabId: string): PanelNode {
  return replacePane(root, paneId, (pane) => ({
    ...pane,
    activeTabId: pane.tabs.some((tab) => tab.id === tabId) ? tabId : pane.activeTabId,
  }));
}

/** Remove a tab; when its pane empties, collapse the tree around it. */
export function closeTabInTree(root: PanelNode, paneId: string, tabId: string): PanelNode {
  const target = findPane(root, paneId);
  if (!target) return root;
  const remaining = target.tabs.filter((tab) => tab.id !== tabId);
  const nextActive =
    target.activeTabId === tabId ? (remaining.at(-1)?.id ?? null) : target.activeTabId;
  const updated: PanelNode = replacePane(root, paneId, (pane) => ({
    ...pane,
    tabs: remaining,
    activeTabId: nextActive,
  }));
  return remaining.length > 0 ? updated : collapseTree(updated, paneId);
}

/** Move a tab from one pane to another (tab context menu action). */
export function moveTabToPane(
  root: PanelNode,
  fromPaneId: string,
  tabId: string,
  toPaneId: string,
): PanelNode {
  const host = findTabHost(root, tabId);
  if (!host || host.pane.id !== fromPaneId || fromPaneId === toPaneId) return root;
  const tab = host.pane.tabs.find((entry) => entry.id === tabId);
  if (!tab) return root;
  const afterClose = closeTabInTree(root, fromPaneId, tabId);
  // The target pane still exists after collapse unless it WAS the closed pane.
  if (!findPane(afterClose, toPaneId)) return root;
  return openTabInPane(afterClose, toPaneId, tab);
}

/**
 * Split a pane in the given direction. Optionally moves the pane's active
 * tab into the newly created pane (008 section 14 "Split Tabs").
 */
export function splitPane(
  root: PanelNode,
  paneId: string,
  direction: PanelDirection,
  newPaneId: string,
  options: { moveActiveTab?: boolean } = {},
): PanelNode {
  const target = findPane(root, paneId);
  if (!target) return root;
  const movedTabId = options.moveActiveTab ? target.activeTabId : null;
  const movedTab = movedTabId ? (target.tabs.find((tab) => tab.id === movedTabId) ?? null) : null;
  const original: PaneNode = movedTab
    ? {
        ...target,
        tabs: target.tabs.filter((tab) => tab.id !== movedTab.id),
        activeTabId: target.tabs.filter((tab) => tab.id !== movedTab.id).at(-1)?.id ?? null,
      }
    : target;
  // The moved tab lands in the freshly created pane (008 section 14 "Split Tabs").
  const fresh: PaneNode = movedTab
    ? { ...createEmptyPane(newPaneId), tabs: [movedTab], activeTabId: movedTab.id }
    : createEmptyPane(newPaneId);
  // 'row' places children side by side, 'column' stacks them vertically.
  const pair: PanelNode = createSplit(`split_${newPaneId}`, direction, [original, fresh]);
  return replaceNode(root, paneId, pair);
}

function replaceNode(root: PanelNode, nodeId: string, next: PanelNode): PanelNode {
  if (root.id === nodeId) return next;
  if (root.type === 'pane') return root;
  return {
    ...root,
    children: root.children.map((child) => replaceNode(child, nodeId, next)),
  };
}

/** Close an entire pane and collapse the tree. */
export function closePane(root: PanelNode, paneId: string): PanelNode {
  return collapseTree(root, paneId);
}

/** Persist resize ratios produced by react-resizable-panels. */
export function setPaneSizes(root: PanelNode, splitId: string, sizes: readonly number[]): PanelNode {
  if (root.type === 'pane') return root;
  if (root.id === splitId) return { ...root, sizes };
  return { ...root, children: root.children.map((child) => setPaneSizes(child, splitId, sizes)) };
}

/**
 * Remove the pane with `removedId`, then unwrap every split that ends up
 * with a single child. Returns the (possibly new) root.
 */
function collapseTree(root: PanelNode, removedId: string): PanelNode {
  const pruned = prune(root, removedId);
  return unwrapSingle(pruned);
}

function prune(root: PanelNode, removedId: string): PanelNode {
  if (root.type === 'pane') return root;
  const children = root.children
    .filter((child) => child.id !== removedId)
    .map((child) => prune(child, removedId));
  if (children.length === 0) return createEmptyPane(`pane_${root.id}`);
  return { ...root, children };
}

function unwrapSingle(root: PanelNode): PanelNode {
  if (root.type === 'pane') return root;
  const children = root.children.map(unwrapSingle);
  if (children.length === 1) {
    const only = unwrapSingle(children[0] ?? root);
    return only;
  }
  return { ...root, children };
}

/** Every pane id in the tree (used to validate restored sessions). */
export function listPaneIds(root: PanelNode): readonly string[] {
  if (root.type === 'pane') return [root.id];
  return root.children.flatMap((child) => listPaneIds(child));
}

/** Total number of open tabs across the tree. */
export function countTabs(root: PanelNode): number {
  if (root.type === 'pane') return root.tabs.length;
  return root.children.reduce((sum, child) => sum + countTabs(child), 0);
}

/** All tabs in the tree. */
export function listTabs(root: PanelNode): readonly OpenTab[] {
  if (root.type === 'pane') return root.tabs;
  return root.children.flatMap((child) => listTabs(child));
}

/** Move a tab within a pane (drag reorder), dropping it before `beforeTabId`. */
export function reorderTabInPane(
  root: PanelNode,
  paneId: string,
  draggedTabId: string,
  beforeTabId: string,
): PanelNode {
  return replacePane(root, paneId, (pane) => {
    const dragged = pane.tabs.find((tab) => tab.id === draggedTabId);
    if (!dragged) return pane;
    const withoutDragged = pane.tabs.filter((tab) => tab.id !== draggedTabId);
    const beforeIndex = withoutDragged.findIndex((tab) => tab.id === beforeTabId);
    const insertIndex = beforeIndex < 0 ? withoutDragged.length : beforeIndex;
    const nextTabs = [...withoutDragged];
    nextTabs.splice(insertIndex, 0, dragged);
    return { ...pane, tabs: nextTabs };
  });
}

/** Next tab in the given pane, cycling (Ctrl+Tab behavior). */
export function nextTabInPane(pane: PaneNode): OpenTab | null {
  if (pane.tabs.length === 0) return null;
  const index = pane.tabs.findIndex((tab) => tab.id === pane.activeTabId);
  const safeIndex = index < 0 ? 0 : index;
  return pane.tabs[(safeIndex + 1) % pane.tabs.length] ?? null;
}
