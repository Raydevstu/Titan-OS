import type { EpochMs, TitanId } from './common';

/** Direction used by split containers. */
export type PanelDirection = 'row' | 'column';

/** A workspace pane hosting a tab group. */
export interface PaneNode {
  readonly id: TitanId;
  readonly type: 'pane';
  readonly tabs: readonly import('./window').OpenTab[];
  readonly activeTabId: TitanId | null;
}

/** A split container holding child panels (008 section 14). */
export interface SplitNode {
  readonly id: TitanId;
  readonly type: 'split';
  readonly direction: PanelDirection;
  readonly children: readonly PanelNode[];
  /** Flex ratios per child, 0..100, mirrors react-resizable-panels output. */
  readonly sizes: readonly number[];
}

/** Recursive workspace panel tree. */
export type PanelNode = PaneNode | SplitNode;

/** Workspace definition persisted per workspace (002 section 12). */
export interface Workspace {
  readonly id: TitanId;
  readonly name: string;
  readonly description: string;
  readonly theme: string;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

/** Everything the shell restores for one workspace session (008 section 26). */
export interface WorkspaceSession {
  readonly workspaceId: TitanId;
  readonly root: PanelNode | null;
  readonly floatingWindows: readonly import('./window').TitanWindow[];
  readonly focusedPaneId: TitanId | null;
  readonly savedAt: EpochMs;
}

/** Workspace summary used by switchers and search results. */
export interface WorkspaceSummary {
  readonly id: TitanId;
  readonly name: string;
  readonly openAppCount: number;
  readonly updatedAt: EpochMs;
}
