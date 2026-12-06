import { beforeEach, describe, expect, it } from 'vitest';
import type { OpenTab, PaneNode } from '@titan/types';
import {
  activateTabInPane,
  closeTabInTree,
  countTabs,
  createEmptyPane,
  findPane,
  findTabHost,
  listPaneIds,
  listTabs,
  moveTabToPane,
  nextTabInPane,
  openTabInPane,
  setPaneSizes,
  splitPane,
} from './window-layout';

function tab(id: string, appId = 'titan.test'): OpenTab {
  return { id, windowId: `win-${id}`, appId, title: id, openedAt: Date.now() };
}

describe('window-layout pure ops', () => {
  let root: PaneNode;

  beforeEach(() => {
    root = createEmptyPane('pane-1');
  });

  it('opens and activates tabs in a pane', () => {
    let tree = openTabInPane(root, 'pane-1', tab('t1'));
    tree = openTabInPane(tree, 'pane-1', tab('t2'));
    const pane = findPane(tree, 'pane-1');
    expect(pane?.tabs.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(pane?.activeTabId).toBe('t2');
    tree = activateTabInPane(tree, 'pane-1', 't1');
    expect(findPane(tree, 'pane-1')?.activeTabId).toBe('t1');
    // activating an unknown tab is a no-op
    tree = activateTabInPane(tree, 'pane-1', 'missing');
    expect(findPane(tree, 'pane-1')?.activeTabId).toBe('t1');
  });

  it('closes tabs and collapses emptied splits', () => {
    let tree = openTabInPane(root, 'pane-1', tab('t1'));
    tree = splitPane(tree, 'pane-1', 'row', 'pane-2', { moveActiveTab: true });
    expect(tree.type).toBe('split');
    expect(countTabs(tree)).toBe(1);

    // close the moved tab -> split collapses back to a single pane
    const host = findTabHost(tree, 't1');
    expect(host?.pane.id).toBe('pane-2');
    const collapsed = closeTabInTree(tree, host?.pane.id ?? '', 't1');
    expect(collapsed.type).toBe('pane');
    expect(countTabs(collapsed)).toBe(0);
  });

  it('unwraps nested splits when their last tab closes', () => {
    let tree = openTabInPane(root, 'pane-1', tab('t1'));
    tree = splitPane(tree, 'pane-1', 'row', 'pane-2', { moveActiveTab: true });
    tree = splitPane(tree, 'pane-2', 'column', 'pane-3', { moveActiveTab: true });
    expect(listPaneIds(tree).length).toBe(3);
    const host = findTabHost(tree, 't1');
    expect(host?.pane.id).toBe('pane-3');
    const collapsed = closeTabInTree(tree, host?.pane.id ?? '', 't1');
    // pane-3 is pruned and its split unwraps; pane-1 and pane-2 remain
    // as empty panes of the outer split.
    expect(collapsed.type).toBe('split');
    expect(listPaneIds(collapsed)).toHaveLength(2);
    expect(collapsed.type === 'split' && collapsed.children.every((child) => child.type === 'pane')).toBe(true);
  });

  it('moving a tab keeps it open in the destination pane', () => {
    let tree = openTabInPane(root, 'pane-1', tab('t1'));
    tree = splitPane(tree, 'pane-1', 'row', 'pane-2');
    tree = moveTabToPane(tree, 'pane-1', 't1', 'pane-2');
    // The emptied source pane collapses away (008 section 14 collapse rule).
    expect(findPane(tree, 'pane-1')).toBeNull();
    expect(findPane(tree, 'pane-2')?.tabs.map((t) => t.id)).toEqual(['t1']);
    expect(countTabs(tree)).toBe(1);
    // moving to the same pane is a no-op
    const same = moveTabToPane(tree, 'pane-2', 't1', 'pane-2');
    expect(same).toBe(tree);
  });

  it('persists split sizes for react-resizable-panels', () => {
    let tree = openTabInPane(root, 'pane-1', tab('t1'));
    tree = splitPane(tree, 'pane-1', 'row', 'pane-2');
    expect(tree.type).toBe('split');
    if (tree.type === 'split') {
      const splitId = tree.id;
      const resized = setPaneSizes(tree, splitId, [30, 70]);
      const split = resized.type === 'split' ? resized : null;
      expect(split?.sizes).toEqual([30, 70]);
    }
  });

  it('cycles to the next tab in a pane', () => {
    let tree = openTabInPane(root, 'pane-1', tab('t1'));
    tree = openTabInPane(tree, 'pane-1', tab('t2'));
    tree = openTabInPane(tree, 'pane-1', tab('t3'));
    const pane = findPane(tree, 'pane-1');
    // active is t3 -> next cycles to t1
    expect(nextTabInPane(pane as PaneNode)?.id).toBe('t1');
    const one = createEmptyPane('p');
    expect(nextTabInPane(one)).toBeNull();
  });

  it('lists tabs across the whole tree', () => {
    let tree = openTabInPane(root, 'pane-1', tab('t1'));
    tree = splitPane(tree, 'pane-1', 'row', 'pane-2');
    tree = openTabInPane(tree, 'pane-2', tab('t2'));
    expect(listTabs(tree).map((t) => t.id).sort()).toEqual(['t1', 't2']);
    expect(findTabHost(tree, 't2')?.pane.id).toBe('pane-2');
    expect(findTabHost(tree, 'missing')).toBeNull();
  });
});
