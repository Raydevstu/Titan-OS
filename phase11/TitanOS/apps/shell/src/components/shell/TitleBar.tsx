import { useState } from 'react';
import { Bell, Command as CommandIcon, Minus, Moon, PanelLeft, Search, Square, Sun, X } from 'lucide-react';
import { Kbd } from '@titan/ui';
import { useShellStore, useWindowStore } from '@titan/state';
import { useTheme } from '../../providers/theme-provider';
import { useNotificationCenter } from '../../providers/notification-provider';
import { useWorkspace } from '../../providers/workspace-provider';
import { useLayoutStore } from '../../stores/layout-store';
import { useNotificationStore } from '../../stores/notification-store';

/**
 * TitleBar - window title, workspace identity, search trigger,
 * notifications, theme toggle and native window controls
 * (002 section 3 / 008 section 6).
 */
export function TitleBar() {
  const mode = useShellStore((state) => state.mode);
  const status = useShellStore((state) => state.status);
  const current = useWorkspace().current;
  const { resolved, toggle } = useTheme();
  const toggleSidebar = useLayoutStore((state) => state.toggleSidebar);
  const sidebarCollapsed = useLayoutStore((state) => state.sidebarCollapsed);
  const setGlobalSearchOpen = useLayoutStore((state) => state.setGlobalSearchOpen);
  const setCommandPaletteOpen = useLayoutStore((state) => state.setCommandPaletteOpen);
  const setNotificationsOpen = useLayoutStore((state) => state.setNotificationsOpen);
  const unreadCount = useNotificationStore((state) => state.notifications.filter((n) => !n.read).length);
  const floatingCount = useWindowStore((state) => state.floatingWindows.length);
  const { create } = useNotificationCenter();
  const [tauriWindow, setTauriWindow] = useState<'available' | 'unavailable'>('unavailable');

  async function windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void> {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const window = getCurrentWindow();
      if (action === 'minimize') await window.minimize();
      if (action === 'maximize') await window.toggleMaximize();
      if (action === 'close') await window.close();
      setTauriWindow('available');
    } catch {
      setTauriWindow('unavailable');
      create({
        title: 'Window controls unavailable',
        description: `Native window "${action}" requires the TitanOS desktop runtime (pnpm dev:desktop).`,
        type: 'info',
        source: 'title-bar',
      });
    }
  }

  return (
    <header
      data-tauri-drag-region
      className="flex h-10 shrink-0 select-none items-center gap-2 border-b border-border bg-card px-2"
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Toggle sidebar"
          title="Toggle sidebar (Ctrl+B)"
          onClick={toggleSidebar}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-accent ${sidebarCollapsed ? 'text-foreground' : 'text-muted-foreground'}`}
        >
          <PanelLeft size={16} />
        </button>
        <div className="ml-1 flex h-6 w-6 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
          T
        </div>
        <div className="ml-2 hidden min-w-0 flex-col leading-tight sm:flex">
          <span className="text-xs font-semibold">TitanOS</span>
          <span className="truncate text-[10px] text-muted-foreground">
            {current?.name ?? 'No workspace'} · {mode === 'desktop' ? 'Desktop' : 'Web'} runtime · {status}
          </span>
        </div>
      </div>

      <div className="mx-auto flex items-center">
        <button
          type="button"
          aria-label="Open global search"
          onClick={() => setGlobalSearchOpen(true)}
          className="flex h-7 w-56 items-center gap-2 rounded-md border border-border bg-background px-2 text-xs text-muted-foreground transition-colors hover:border-ring hover:text-foreground md:w-80"
        >
          <Search size={13} />
          <span className="flex-1 text-left">Search apps, commands, workspaces…</span>
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </button>
      </div>

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          aria-label="Open command palette"
          title="Command palette (Ctrl+Shift+P)"
          onClick={() => setCommandPaletteOpen(true)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <CommandIcon size={15} />
        </button>
        <button
          type="button"
          aria-label={`Notifications (${unreadCount} unread)`}
          title="Notifications"
          onClick={() => setNotificationsOpen(true)}
          className="relative inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Bell size={15} />
          {unreadCount > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive px-0.5 text-[9px] font-semibold text-destructive-foreground">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          aria-label="Toggle theme"
          title="Toggle theme"
          onClick={toggle}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {resolved === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <div className="mx-1 h-4 w-px bg-border" />
        <button
          type="button"
          aria-label="Minimize window"
          onClick={() => void windowControl('minimize')}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          aria-label="Maximize window"
          onClick={() => void windowControl('maximize')}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Square size={12} />
        </button>
        <button
          type="button"
          aria-label="Close window"
          onClick={() => void windowControl('close')}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive hover:text-destructive-foreground"
        >
          <X size={15} />
        </button>
      </div>
      {floatingCount > 0 ? (
        <span className="sr-only">{floatingCount} floating windows open</span>
      ) : null}
      <span className="sr-only">Window controls runtime: {tauriWindow}</span>
    </header>
  );
}
