import { useLayoutStore } from '../stores/layout-store';
import { useGlobalShortcuts } from '../hooks/use-global-shortcuts';
import { CommandPalette } from '../components/command-palette/CommandPalette';
import { Dock } from '../components/dock/Dock';
import { GlobalSearch } from '../components/search/GlobalSearch';
import { NotificationCenter } from '../components/notifications/NotificationCenter';
import { Sidebar } from '../components/sidebar/Sidebar';
import { StatusBar } from '../components/statusbar/StatusBar';
import { TitleBar } from '../components/shell/TitleBar';
import { WorkspaceArea } from '../workspaces/WorkspaceArea';

/**
 * ShellLayout - the fixed shell layout (008 section 6):
 * TitleBar / Sidebar + WorkspaceArea / Dock / StatusBar, with the
 * command palette, global search and notification center overlays.
 */
export function ShellLayout() {
  const dockVisible = useLayoutStore((state) => state.dockVisible);
  useGlobalShortcuts();

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <WorkspaceArea />
      </div>
      {dockVisible ? <Dock /> : null}
      <StatusBar />
      <CommandPalette />
      <GlobalSearch />
      <NotificationCenter />
    </div>
  );
}
