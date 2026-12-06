import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useGlobalShortcuts } from './use-global-shortcuts';
import { useLayoutStore } from '../stores/layout-store';
import { useWindowStore } from '@titan/state';
import { windowService } from '../services/window-service';
import { prepareShellRuntime, resetShellState } from '../test/harness';

function ShortcutProbe() {
  useGlobalShortcuts();
  return <div>probe</div>;
}

function press(key: string, opts: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean }): void {
  const event = new KeyboardEvent('keydown', {
    key,
    ctrlKey: opts.ctrl ?? false,
    metaKey: opts.meta ?? false,
    shiftKey: opts.shift ?? false,
    altKey: opts.alt ?? false,
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
}

describe('useGlobalShortcuts (002 section 20)', () => {
  it('binds the palette, search, sidebar and workspace shortcuts', async () => {
    await resetShellState();
    prepareShellRuntime();
    render(<ShortcutProbe />);

    act(() => press('p', { ctrl: true, shift: true }));
    expect(useLayoutStore.getState().commandPaletteOpen).toBe(true);

    act(() => press('k', { ctrl: true }));
    expect(useLayoutStore.getState().globalSearchOpen).toBe(true);
    expect(useLayoutStore.getState().commandPaletteOpen).toBe(false);

    act(() => press('b', { ctrl: true }));
    expect(useLayoutStore.getState().sidebarCollapsed).toBe(true);

    // plain typing without modifiers does nothing
    act(() => press('p', {}));
    expect(useLayoutStore.getState().commandPaletteOpen).toBe(false);
  });

  it('closes the active tab with Ctrl+W', async () => {
    await resetShellState();
    prepareShellRuntime();
    render(<ShortcutProbe />);

    windowService.openApp({ appId: 'titan.welcome' });
    const openedRoot = useWindowStore.getState().root;
    expect(openedRoot.type === 'pane' ? openedRoot.tabs : []).toHaveLength(1);

    act(() => press('w', { ctrl: true }));
    const closedRoot = useWindowStore.getState().root;
    expect(closedRoot.type === 'pane' ? closedRoot.tabs : []).toHaveLength(0);
  });

  it('cycles tabs with Ctrl+Tab', async () => {
    await resetShellState();
    prepareShellRuntime();
    render(<ShortcutProbe />);

    windowService.openApp({ appId: 'titan.welcome' });
    windowService.openApp({ appId: 'titan.settings' });
    const paneRoot = useWindowStore.getState().root;
    const pane = paneRoot.type === 'pane' ? paneRoot : null;
    expect(pane?.tabs).toHaveLength(2);
    expect(pane?.activeTabId).toBe(pane?.tabs[1]?.id);

    act(() => press('Tab', { ctrl: true }));
    const cycledRoot = useWindowStore.getState().root;
    const cycledPane = cycledRoot.type === 'pane' ? cycledRoot : null;
    expect(cycledPane?.activeTabId).toBe(cycledPane?.tabs[0]?.id);
  });
});
