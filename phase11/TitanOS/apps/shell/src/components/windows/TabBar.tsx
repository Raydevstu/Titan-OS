import { useRef, useState } from 'react';
import { Columns2, Rows2, X } from 'lucide-react';
import type { PaneNode } from '@titan/types';
import { ContextMenu } from '@titan/ui';
import { listPaneIds, useWindowStore } from '@titan/state';

interface TabBarProps {
  pane: PaneNode;
  showClose: boolean;
}

/**
 * TabBar - tab strip for one workspace pane (008 section 13).
 * Supports: active switching, close, drag reorder, tab context menu
 * (close / close others / move to pane) and pane split actions.
 */
export function TabBar({ pane, showClose }: TabBarProps) {
  const activateTab = useWindowStore((state) => state.activateTab);
  const closeTab = useWindowStore((state) => state.closeTab);
  const moveTabToPane = useWindowStore((state) => state.moveTabToPane);
  const splitPane = useWindowStore((state) => state.splitPane);
  const closePane = useWindowStore((state) => state.closePane);
  const root = useWindowStore((state) => state.root);

  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const draggedTabId = useRef<string | null>(null);

  const otherPaneIds = listPaneIds(root).filter((id) => id !== pane.id);

  return (
    <div className="flex h-8 shrink-0 items-stretch border-b border-border bg-muted/40">
      <div
        role="tablist"
        aria-label="Open tabs"
        className="scrollbar-thin flex min-w-0 flex-1 items-stretch overflow-x-auto"
      >
        {pane.tabs.map((tab, index) => {
          const active = tab.id === pane.activeTabId;
          const tabButton = (
            <button
              type="button"
              role="tab"
              aria-selected={active}
              draggable
              onDragStart={(event) => {
                draggedTabId.current = tab.id;
                event.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragOverIndex(index);
              }}
              onDragLeave={() => setDragOverIndex(null)}
              onDrop={(event) => {
                event.preventDefault();
                setDragOverIndex(null);
                const fromTabId = draggedTabId.current;
                draggedTabId.current = null;
                if (!fromTabId || fromTabId === tab.id) return;
                reorderTab(pane.id, fromTabId, tab.id);
              }}
              onClick={() => activateTab(pane.id, tab.id)}
              className={`group flex h-full min-w-24 max-w-52 shrink-0 items-center gap-1.5 border-r border-border px-2.5 text-xs transition-colors ${
                active
                  ? 'bg-card font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
              } ${dragOverIndex === index ? 'ring-1 ring-inset ring-ring' : ''}`}
            >
              <span className="truncate">{tab.title}</span>
              <span
                role="button"
                aria-label={`Close ${tab.title}`}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') closeTab(pane.id, tab.id);
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  closeTab(pane.id, tab.id);
                }}
                className="ml-auto flex h-4 w-4 items-center justify-center rounded opacity-0 transition-opacity hover:bg-destructive/15 hover:text-destructive group-hover:opacity-100"
              >
                <X size={11} />
              </span>
            </button>
          );

          return (
            <ContextMenu
              key={tab.id}
              trigger={tabButton}
              items={[
                {
                  type: 'item',
                  id: 'close',
                  label: 'Close',
                  onSelect: () => closeTab(pane.id, tab.id),
                },
                {
                  type: 'item',
                  id: 'close-others',
                  label: 'Close Others',
                  disabled: pane.tabs.length <= 1,
                  onSelect: () => {
                    for (const other of pane.tabs.filter((entry) => entry.id !== tab.id)) {
                      closeTab(pane.id, other.id);
                    }
                  },
                },
                { type: 'separator' },
                {
                  type: 'item',
                  id: 'move-pane-next',
                  label: otherPaneIds.length > 0 ? `Move to ${otherPaneIds[0] === root.id ? 'main pane' : 'other pane'}` : 'Move to Other Pane',
                  disabled: otherPaneIds.length === 0,
                  onSelect: () => {
                    const target = otherPaneIds[0];
                    if (target) moveTabToPane(pane.id, tab.id, target);
                  },
                },
                {
                  type: 'item',
                  id: 'split-move',
                  label: 'Split Pane Right (move tab)',
                  onSelect: () => splitPane(pane.id, 'row', true),
                },
              ]}
            />
          );
        })}
      </div>

      {/* Pane actions (split + close pane), 008 section 14 */}
      <div className="flex items-center gap-0.5 px-1">
        <button
          type="button"
          aria-label="Split pane right"
          title="Split pane right"
          onClick={() => splitPane(pane.id, 'row', false)}
          className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Columns2 size={13} />
        </button>
        <button
          type="button"
          aria-label="Split pane down"
          title="Split pane down"
          onClick={() => splitPane(pane.id, 'column', false)}
          className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Rows2 size={13} />
        </button>
        {showClose ? (
          <button
            type="button"
            aria-label="Close pane"
            title="Close pane"
            onClick={() => closePane(pane.id)}
            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
          >
            <X size={13} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Reorder tabs within a pane by dragging (008 section 11 drag reorder). */
function reorderTab(paneId: string, draggedTabId: string, beforeTabId: string): void {
  useWindowStore.getState().reorderTabs(paneId, draggedTabId, beforeTabId);
}
