import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Bot,
  Brain,
  FileText,
  FolderKanban,
  Gauge,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Layers,
  Puzzle,
  Search,
  Settings,
  StickyNote,
  Store,
} from 'lucide-react';
import type { RegisteredApp } from '@titan/types';
import { usePluginStore, useShellStore } from '@titan/state';
import { useLayoutStore } from '../../stores/layout-store';
import { useWorkspace } from '../../providers/workspace-provider';
import { windowService } from '../../services/window-service';

interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** MVP roadmap phase where the module ships (016). */
  phase: number | null;
  action: () => void;
}

/**
 * Sidebar - primary navigation (002 section 7 / 008 section 15).
 * Collapsed 64px, expanded 280px. Sections: workspace switcher, search
 * button, navigation, recent apps, footer. Modules scheduled in later
 * roadmap phases render disabled with their phase badge - honest
 * signaling, no dead links.
 */
export function Sidebar() {
  const collapsed = useLayoutStore((state) => state.sidebarCollapsed);
  const setGlobalSearchOpen = useLayoutStore((state) => state.setGlobalSearchOpen);
  const recentApps = useLayoutStore((state) => state.recentApps);
  const apps = usePluginStore((state) => state.apps);
  const version = useShellStore((state) => state.version);
  const status = useShellStore((state) => state.status);
  const { current, workspaces, switchWorkspace } = useWorkspace();

  const openApp = (appId: string) => {
    windowService.openOrFocus(appId);
  };

  const navItems: NavItem[] = [
    { id: 'home', label: 'Home', icon: Home, phase: null, action: () => openApp('titan.welcome') },
    { id: 'workspace', label: 'Workspace', icon: Layers, phase: null, action: () => openApp('titan.workspaces') },
    { id: 'apps', label: 'Apps', icon: LayoutGrid, phase: null, action: () => openApp('titan.app-catalog') },
    { id: 'memory', label: 'Memory', icon: Brain, phase: null, action: () => openApp('titan.memory') },
    { id: 'projects', label: 'Projects', icon: FolderKanban, phase: null, action: () => openApp('titan.projects') },
    { id: 'agents', label: 'Agents', icon: Bot, phase: null, action: () => openApp('titan.agents') },
    { id: 'marketplace', label: 'Marketplace', icon: Store, phase: null, action: () => openApp('titan.marketplace') },
    { id: 'monitoring', label: 'Monitoring', icon: Activity, phase: null, action: () => openApp('titan.monitor') },
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, phase: null, action: () => openApp('titan.dashboard') },
    { id: 'notepad', label: 'Notepad', icon: FileText, phase: null, action: () => openApp('titan.notepad') },
    { id: 'sticky-notes', label: 'Sticky Notes', icon: StickyNote, phase: null, action: () => openApp('titan.sticky-notes') },
    { id: 'benchmarks', label: 'Benchmarks', icon: Gauge, phase: 12, action: () => undefined },
    { id: 'plugins', label: 'Plugins', icon: Puzzle, phase: null, action: () => openApp('titan.plugins') },
    { id: 'settings', label: 'Settings', icon: Settings, phase: null, action: () => openApp('titan.settings') },
  ];

  const recent = recentApps
    .map((appId) => apps.find((app) => app.id === appId))
    .filter((app): app is RegisteredApp => Boolean(app))
    .slice(0, 4);

  return (
    <aside
      aria-label="Primary navigation"
      className="flex shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200"
      style={{ width: collapsed ? 64 : 280 }}
    >
      {/* Workspace switcher (002 section 7: Workspace Switcher) */}
      <div className={`flex items-center gap-2 border-b border-border px-3 py-3 ${collapsed ? 'justify-center px-0' : ''}`}>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
          T
        </div>
        {collapsed ? null : (
          <div className="min-w-0 flex-1">
            <label htmlFor="workspace-switcher" className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Workspace
            </label>
            <select
              id="workspace-switcher"
              value={current?.id ?? ''}
              onChange={(event) => switchWorkspace(event.target.value)}
              className="w-full truncate rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              {workspaces.length === 0 ? <option value="">No workspace</option> : null}
              {workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Search button (002 section 7) */}
      <div className={`p-2 ${collapsed ? 'flex justify-center' : ''}`}>
        <button
          type="button"
          aria-label="Open global search"
          onClick={() => setGlobalSearchOpen(true)}
          className={`flex h-8 items-center gap-2 rounded-md border border-border bg-background text-xs text-muted-foreground transition-colors hover:border-ring hover:text-foreground ${
            collapsed ? 'w-9 justify-center px-0' : 'w-full px-2'
          }`}
        >
          <Search size={14} />
          {collapsed ? null : <span className="flex-1 text-left">Search…</span>}
        </button>
      </div>

      {/* Navigation (002 section 7 Navigation Menu) */}
      <nav className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <ul className="flex flex-col gap-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const disabled = item.phase !== null;
            const button = (
              <button
                type="button"
                disabled={disabled}
                onClick={item.action}
                title={collapsed ? item.label : undefined}
                className={`flex h-9 w-full items-center gap-3 rounded-md px-2 text-sm transition-colors ${
                  disabled
                    ? 'cursor-not-allowed text-muted-foreground/40'
                    : 'text-foreground/80 hover:bg-accent hover:text-foreground'
                }`}
              >
                <Icon size={16} className="shrink-0" />
                {collapsed ? null : (
                  <>
                    <span className="flex-1 truncate text-left">{item.label}</span>
                    {disabled && item.phase !== null ? (
                      <span className="rounded-full border border-border px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground/60">
                        P{item.phase}
                      </span>
                    ) : null}
                  </>
                )}
              </button>
            );
            return <li key={item.id}>{button}</li>;
          })}
        </ul>

        {/* Recent apps (002 section 7 Recent Apps) */}
        {collapsed || recent.length === 0 ? null : (
          <div className="mt-4">
            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Recent
            </p>
            <ul className="flex flex-col gap-0.5">
              {recent.map((app) => (
                <li key={app.id}>
                  <button
                    type="button"
                    onClick={() => openApp(app.id)}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-primary/70" />
                    <span className="truncate">{app.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>

      {/* Footer (002 section 7 Footer) */}
      <div
        className={`flex items-center gap-2 border-t border-border px-3 py-2 text-[10px] text-muted-foreground ${
          collapsed ? 'justify-center px-0' : ''
        }`}
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${status === 'ready' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
        {collapsed ? null : <span>v{version} · {status}</span>}
      </div>
    </aside>
  );
}
