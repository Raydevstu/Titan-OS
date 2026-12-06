import type { TitanId } from './common';

/** Window placement rectangle. */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WindowState = 'normal' | 'minimized' | 'maximized';

/** Host mode a window is rendered in (002-Core-Shell-Spec section 6). */
export type WindowMode = 'embedded' | 'floating';

/** Canonical TitanOS window (002-Core-Shell-Spec section 5). */
export interface TitanWindow {
  readonly id: TitanId;
  readonly title: string;
  readonly icon: string;
  readonly appId: string;
  readonly state: WindowState;
  readonly bounds: Bounds;
  readonly isPinned: boolean;
  readonly isFloating: boolean;
  readonly isMaximized: boolean;
  readonly workspaceId: TitanId;
  readonly createdAt: number;
}

/** A tab opened inside an embedded pane. */
export interface OpenTab {
  readonly id: TitanId;
  readonly windowId: TitanId;
  readonly appId: string;
  readonly title: string;
  readonly openedAt: number;
}

/** Tab group hosted by a single workspace pane (008 section 13). */
export interface TabGroup {
  readonly id: TitanId;
  readonly tabs: readonly OpenTab[];
  readonly activeTabId: TitanId | null;
}
