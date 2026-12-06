import type { LucideIcon } from 'lucide-react';
import { AppWindow, Brain, FileText, FolderKanban, Gauge, Grid3x3, Home, LayoutDashboard, Layers, Package, Puzzle, Settings, StickyNote } from 'lucide-react';
import { ContextMenu } from '@titan/ui';
import { listTabs, useWindowStore } from '@titan/state';
import { useLayoutStore } from '../../stores/layout-store';
import { appRegistry } from '../../host/app-registry';
import { windowService } from '../../services/window-service';

const APP_ICONS: Readonly<Record<string, LucideIcon>> = {
  home: Home,
  layers: Layers,
  grid: Grid3x3,
  settings: Settings,
  'app-window': AppWindow,
  gauge: Gauge,
  puzzle: Puzzle,
  package: Package,
  'layout-dashboard': LayoutDashboard,
  'file-text': FileText,
  'sticky-note': StickyNote,
  'folder-kanban': FolderKanban,
  brain: Brain,
};

function appIconComponent(icon: string): LucideIcon {
  return APP_ICONS[icon] ?? AppWindow;
}

/**
 * Dock - application launcher and running-app indicator strip
 * (002 section 8 / 008 section 16). Pinned apps + running apps with
 * open indicators, context menu actions (open, close, pin, unpin).
 */
export function Dock() {
  const pinnedApps = useLayoutStore((state) => state.dockPinnedApps);
  const toggleDockPin = useLayoutStore((state) => state.toggleDockPin);
  const root = useWindowStore((state) => state.root);
  const floatingWindows = useWindowStore((state) => state.floatingWindows);
  const focusWindow = useWindowStore((state) => state.focusWindow);

  const runningAppIds = new Set<string>([
    ...listTabs(root).map((tab) => tab.appId),
    ...floatingWindows.map((window) => window.appId),
  ]);

  // Union of pinned + running: running apps stay visible (002 section 8).
  const dockAppIds = [...new Set([...pinnedApps, ...runningAppIds])];

  function closeRunningApp(appId: string): void {
    for (const window of floatingWindows.filter((entry) => entry.appId === appId)) {
      windowService.closeWindow(window.id);
    }
    for (const tab of listTabs(root).filter((tab) => tab.appId === appId)) {
      const host = findHostPaneId(root, tab.id);
      if (host) {
        windowService.closeTab(host, tab.id);
      }
    }
  }

  return (
    <footer
      aria-label="Application dock"
      className="flex h-14 shrink-0 items-center justify-center gap-1.5 border-t border-border bg-card px-3"
    >
      {dockAppIds.length === 0 ? (
        <p className="text-xs text-muted-foreground">Pin apps to the dock to launch them quickly</p>
      ) : null}
      {dockAppIds.map((appId) => {
        const running = runningAppIds.has(appId);
        const pinned = pinnedApps.includes(appId);
        const app = appRegistry.get(appId);
        const label = app?.name ?? appId;
        const Icon = appIconComponent(app?.icon ?? 'app-window');
        const trigger = (
          <button
            type="button"
            aria-label={`${label}${running ? ' (running)' : ''}`}
            aria-pressed={running}
            onClick={() => {
              const floating = floatingWindows.find((entry) => entry.appId === appId);
              if (running && floating) {
                focusWindow(floating.id);
              } else {
                windowService.openOrFocus(appId);
              }
            }}
            className="group relative flex h-10 w-10 items-center justify-center rounded-lg border border-transparent text-foreground/70 transition-colors hover:border-border hover:bg-accent hover:text-foreground"
          >
            <Icon size={19} />
            {running ? (
              <span className="absolute -bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-primary" />
            ) : null}
            <span className="pointer-events-none absolute -top-8 hidden whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[10px] text-popover-foreground shadow-md group-hover:block">
              {label}
            </span>
          </button>
        );
        return (
          <ContextMenu
            key={appId}
            trigger={trigger}
            items={[
              { type: 'item', id: 'open', label: 'Open', onSelect: () => windowService.openApp({ appId }) },
              ...(running
                ? [
                    {
                      type: 'item' as const,
                      id: 'close',
                      label: 'Close',
                      onSelect: () => closeRunningApp(appId),
                    },
                  ]
                : []),
              { type: 'separator' },
              {
                type: 'item',
                id: pinned ? 'unpin' : 'pin',
                label: pinned ? 'Unpin' : 'Pin to Dock',
                onSelect: () => toggleDockPin(appId),
              },
            ]}
          />
        );
      })}
    </footer>
  );
}

function findHostPaneId(node: ReturnType<typeof useWindowStore.getState>['root'], tabId: string): string | null {
  if (node.type === 'pane') {
    return node.tabs.some((tab) => tab.id === tabId) ? node.id : null;
  }
  for (const child of node.children) {
    const hit = findHostPaneId(child, tabId);
    if (hit) return hit;
  }
  return null;
}
