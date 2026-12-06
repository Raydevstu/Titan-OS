import type { PaneNode } from '@titan/types';
import { listPaneIds, useWindowStore } from '@titan/state';
import { AppHost } from '../host/AppHost';
import { TabBar } from '../components/windows/TabBar';

/**
 * PaneView - a single workspace pane: tab bar + hosted application
 * (008 sections 13-14). Focus tracking drives the active pane; split and
 * close actions are exposed in the tab bar for panes with tabs and in the
 * empty state for empty panes.
 */
export function PaneView({ pane }: { pane: PaneNode }) {
  const focusedPaneId = useWindowStore((state) => state.focusedPaneId);
  const focusPane = useWindowStore((state) => state.focusPane);
  const root = useWindowStore((state) => state.root);

  const focused = focusedPaneId === pane.id;
  const paneCount = listPaneIds(root).length;

  return (
    <section
      aria-label="Workspace pane"
      onMouseDown={() => {
        if (!focused) focusPane(pane.id);
      }}
      className={`flex h-full min-h-0 w-full flex-col bg-card ${
        focused ? 'ring-1 ring-inset ring-ring/60' : 'ring-1 ring-inset ring-transparent'
      }`}
    >
      {pane.tabs.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <p className="text-xs text-muted-foreground">Empty pane</p>
          {paneCount > 1 ? (
            <p className="text-[10px] text-muted-foreground/70">Close this pane to merge the layout back together</p>
          ) : null}
        </div>
      ) : (
        <>
          <TabBar pane={pane} showClose={paneCount > 1} />
          <div className="relative min-h-0 flex-1 overflow-hidden">
            {pane.tabs.map((tab) => (
              <div
                key={tab.id}
                className={`absolute inset-0 ${tab.id === pane.activeTabId ? 'block' : 'hidden'}`}
                aria-hidden={tab.id !== pane.activeTabId}
              >
                <AppHost appId={tab.appId} />
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
