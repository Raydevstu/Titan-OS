import { useEffect } from 'react';
import { useWindowStore } from '@titan/state';
import { useLayoutStore } from '../stores/layout-store';
import { commandRegistry } from '../services/command-service';
import { workspaceService } from '../services/workspace-service';

interface ShortcutSpec {
  key: string;
  shift: boolean;
  alt: boolean;
  action: () => void;
  /** Browsers intercept some chords (Ctrl+Tab); the desktop host delivers all. */
  browserIntercepted?: boolean;
}

/**
 * Global keyboard shortcut system (002-Core-Shell-Spec section 20).
 * Ctrl/Cmd+Shift+P palette, Ctrl/Cmd+K search, Ctrl/Cmd+B sidebar,
 * Ctrl/Cmd+W close tab, Ctrl/Cmd+Shift+N new workspace, Ctrl+Tab next app.
 */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    const shortcuts: ShortcutSpec[] = [
      {
        key: 'p',
        shift: true,
        alt: false,
        action: () => {
          const layout = useLayoutStore.getState();
          layout.setGlobalSearchOpen(false);
          layout.setCommandPaletteOpen(!layout.commandPaletteOpen);
        },
      },
      {
        key: 'k',
        shift: false,
        alt: false,
        action: () => {
          const layout = useLayoutStore.getState();
          layout.setCommandPaletteOpen(false);
          layout.setGlobalSearchOpen(!layout.globalSearchOpen);
        },
      },
      {
        key: 'b',
        shift: false,
        alt: false,
        action: () => useLayoutStore.getState().toggleSidebar(),
      },
      {
        key: 'w',
        shift: false,
        alt: false,
        action: () => commandRegistry.execute('shell:close-tab', { source: 'keyboard' }),
      },
      {
        key: 'n',
        shift: true,
        alt: false,
        action: () => workspaceService.createWorkspace('New Workspace'),
      },
      {
        key: 'Tab',
        shift: false,
        alt: false,
        browserIntercepted: true,
        action: () => useWindowStore.getState().cycleNextTab(),
      },
    ];

    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;

      const key = event.key.toLowerCase();
      for (const shortcut of shortcuts) {
        if (shortcut.key.toLowerCase() !== key) continue;
        if (shortcut.shift !== event.shiftKey) continue;
        if (shortcut.alt !== event.altKey) continue;
        event.preventDefault();
        shortcut.action();
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
