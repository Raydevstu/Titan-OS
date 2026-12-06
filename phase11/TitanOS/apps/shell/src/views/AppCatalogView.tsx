import type { LucideIcon } from 'lucide-react';
import { AppWindow, Brain, FileText, Gauge, Grid3x3, Home, LayoutDashboard, Layers, Package, Puzzle, Settings, StickyNote } from 'lucide-react';
import type { RegisteredApp } from '@titan/types';
import { usePluginStore } from '@titan/state';
import { Badge, Button, Panel, PanelHeader } from '@titan/ui';
import { useLayoutStore } from '../stores/layout-store';
import { windowService } from '../services/window-service';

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
  brain: Brain,
};

/**
 * AppCatalogView - browse registered applications and launch them
 * (002 section 7 Apps / 008 section 17). Shows lifecycle phase and
 * permissions per app; first-party apps register through the same
 * AppRegistry external plugins will use (003 section 34).
 */
export function AppCatalogView() {
  const apps = usePluginStore((state) => state.apps);
  const phases = usePluginStore((state) => state.phases);
  const dockPinnedApps = useLayoutStore((state) => state.dockPinnedApps);
  const toggleDockPin = useLayoutStore((state) => state.toggleDockPin);

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <header>
          <h1 className="text-lg font-semibold tracking-tight">App Catalog</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Applications registered with the shell host. Plugin apps install here from the plugin manager.
          </p>
        </header>

        <div className="grid gap-3 sm:grid-cols-2">
          {apps.map((app) => (
            <AppCard
              key={app.id}
              app={app}
              phase={phases[app.id] ?? 'registered'}
              pinned={dockPinnedApps.includes(app.id)}
              onTogglePin={() => toggleDockPin(app.id)}
            />
          ))}
        </div>

        <Panel>
          <PanelHeader title="Coming in later phases" description="Modules scheduled in the MVP roadmap (016)" />
          <div className="flex flex-wrap gap-1.5 px-4 py-3">
            <Badge variant="outline">Phase 10 · Agent System</Badge>
            <Badge variant="outline">Phase 11 · Marketplace</Badge>
            <Badge variant="outline">Phase 12 · Benchmarks</Badge>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function AppCard({
  app,
  phase,
  pinned,
  onTogglePin,
}: {
  app: RegisteredApp;
  phase: string;
  pinned: boolean;
  onTogglePin: () => void;
}) {
  const Icon = APP_ICONS[app.icon] ?? AppWindow;
  return (
    <Panel data-app-id={app.id} className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon size={17} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate text-sm font-medium">
            {app.name}
            <span className="text-[10px] font-normal text-muted-foreground">v{app.version}</span>
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{app.description}</p>
        </div>
        <Badge variant={phase === 'running' ? 'success' : 'secondary'}>{phase}</Badge>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => windowService.openApp({ appId: app.id })}>
          Open
        </Button>
        <Button size="sm" variant="outline" onClick={() => windowService.openApp({ appId: app.id, options: { mode: 'floating' } })}>
          Floating
        </Button>
        <Button size="sm" variant="ghost" onClick={onTogglePin} className="ml-auto">
          {pinned ? 'Unpin' : 'Pin'}
        </Button>
      </div>
    </Panel>
  );
}
