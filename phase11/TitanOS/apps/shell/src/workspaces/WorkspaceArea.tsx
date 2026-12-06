import { useWindowStore } from '@titan/state';
import { useLayoutStore } from '../stores/layout-store';
import { windowService } from '../services/window-service';
import { FloatingLayer } from '../components/windows/FloatingLayer';
import { PanelRenderer } from './PanelRenderer';

/**
 * WorkspaceArea - application hosting surface (002 section 9 /
 * 008 section 18). Renders the recursive panel tree plus the floating
 * window layer; shows quick-start actions when the layout is empty.
 */
export function WorkspaceArea() {
  const root = useWindowStore((state) => state.root);
  const setCommandPaletteOpen = useLayoutStore((state) => state.setCommandPaletteOpen);
  const tabCount = countTabs(root);

  return (
    <main
      aria-label="Workspace area"
      className="relative min-w-0 flex-1 overflow-hidden bg-background"
    >
      {tabCount === 0 ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-primary-foreground">
            T
          </div>
          <div className="text-center">
            <h2 className="text-base font-semibold">Workspace is empty</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Open an app to start working in this workspace.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => windowService.openApp({ appId: 'titan.welcome' })}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Open Welcome
            </button>
            <button
              type="button"
              onClick={() => windowService.openApp({ appId: 'titan.app-catalog' })}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent"
            >
              Browse Apps
            </button>
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent"
            >
              Command Palette
            </button>
          </div>
        </div>
      ) : (
        <PanelRenderer node={root} />
      )}
      <FloatingLayer />
    </main>
  );
}

function countTabs(node: import('@titan/types').PanelNode): number {
  if (node.type === 'pane') return node.tabs.length;
  return node.children.reduce((sum, child) => sum + countTabs(child), 0);
}
