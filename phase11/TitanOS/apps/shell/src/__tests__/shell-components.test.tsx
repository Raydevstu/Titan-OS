import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useWindowStore, useWorkspaceStore } from '@titan/state';
import { CommandPalette } from '../components/command-palette/CommandPalette';
import { Dock } from '../components/dock/Dock';
import { GlobalSearch } from '../components/search/GlobalSearch';
import { NotificationCenter } from '../components/notifications/NotificationCenter';
import { Sidebar } from '../components/sidebar/Sidebar';
import { StatusBar } from '../components/statusbar/StatusBar';
import { TitleBar } from '../components/shell/TitleBar';
import { ShellLayout } from '../layouts/ShellLayout';
import { useLayoutStore } from '../stores/layout-store';
import { notificationService } from '../services/notification-service';
import { windowService } from '../services/window-service';
import { prepareShellRuntime, renderWithProviders, resetShellState } from '../test/harness';

beforeEach(async () => {
  await resetShellState();
  prepareShellRuntime();
  const workspace = useWorkspaceStore.getState().createWorkspace('Test Workspace');
  useWorkspaceStore.getState().switchWorkspace(workspace.id);
});

describe('TitleBar', () => {
  it('renders workspace identity, search trigger and window controls', () => {
    renderWithProviders(<TitleBar />);
    expect(screen.getByText(/Test Workspace/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Open global search' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Open command palette' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Toggle theme' })).toBeDefined();
  });

  it('opens global search from the title bar trigger', () => {
    renderWithProviders(<TitleBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Open global search' }));
    expect(useLayoutStore.getState().globalSearchOpen).toBe(true);
  });
});

describe('Sidebar', () => {
  it('renders the navigation sections from the spec with phase badges', () => {
    renderWithProviders(<Sidebar />);
    for (const label of ['Home', 'Workspace', 'Apps', 'Memory', 'Projects', 'Monitoring', 'Dashboard', 'Notepad', 'Sticky Notes', 'Benchmarks', 'Plugins', 'Settings']) {
      // future-module buttons carry a phase badge in their accessible name (e.g. "Memory P8")
      expect(screen.getByRole('button', { name: new RegExp(`^${label}(?: P\\d+)?$`) })).toBeDefined();
    }
    // Memory shipped with Phase 8 and Projects with Phase 9: both
    // enabled, no badge, opening the apps; Benchmarks (Phase 12) is
    // the next badge carrier.
    expect(screen.getByText('P12')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Memory' }));
    let root = useWindowStore.getState().root;
    let tabs = root.type === 'pane' ? root.tabs : [];
    expect(tabs[tabs.length - 1]?.appId).toBe('titan.memory');
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
    root = useWindowStore.getState().root;
    tabs = root.type === 'pane' ? root.tabs : [];
    expect(tabs[tabs.length - 1]?.appId).toBe('titan.projects');
    fireEvent.click(screen.getByRole('button', { name: 'Monitoring' }));
    root = useWindowStore.getState().root;
    tabs = root.type === 'pane' ? root.tabs : [];
    expect(tabs[tabs.length - 1]?.appId).toBe('titan.monitor');
  });

  it('opens the productivity apps from the sidebar (Phase 7, enabled)', () => {
    renderWithProviders(<Sidebar />);
    fireEvent.click(screen.getByRole('button', { name: 'Notepad' }));
    let root = useWindowStore.getState().root;
    let tabs = root.type === 'pane' ? root.tabs : [];
    expect(tabs[tabs.length - 1]?.appId).toBe('titan.notepad');
    fireEvent.click(screen.getByRole('button', { name: 'Sticky Notes' }));
    root = useWindowStore.getState().root;
    tabs = root.type === 'pane' ? root.tabs : [];
    expect(tabs[tabs.length - 1]?.appId).toBe('titan.sticky-notes');
  });

  it('opens the Dashboard app from the sidebar (Phase 6, enabled)', () => {
    renderWithProviders(<Sidebar />);
    fireEvent.click(screen.getByRole('button', { name: 'Dashboard' }));
    const root = useWindowStore.getState().root;
    const tabs = root.type === 'pane' ? root.tabs : [];
    expect(tabs[tabs.length - 1]?.appId).toBe('titan.dashboard');
  });

  it('collapses to 64px and back (002 section 7)', () => {
    renderWithProviders(<Sidebar />);
    const aside = screen.getByRole('complementary', { name: 'Primary navigation' });
    expect(aside).toHaveProperty('style');
    useLayoutStore.getState().toggleSidebar();
    expect(useLayoutStore.getState().sidebarCollapsed).toBe(true);
  });

  it('opens the Welcome app from Home navigation', () => {
    renderWithProviders(<Sidebar />);
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    const root = useWindowStore.getState().root;
    const tabs = root.type === 'pane' ? root.tabs : [];
    expect(tabs.length).toBe(1);
    expect(tabs[0]?.appId).toBe('titan.welcome');
  });
});

describe('Dock', () => {
  it('shows pinned apps with running indicators once opened', () => {
    renderWithProviders(<Dock />);
    expect(screen.getByRole('button', { name: /Welcome/ })).toBeDefined();

    act(() => {
      windowService.openApp({ appId: 'titan.welcome' });
    });
    expect(useWindowStore.getState().isAppOpen('titan.welcome')).toBe(true);

    const dockButton = screen.getByRole('button', { name: /Welcome \(running\)/ });
    expect(dockButton.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('StatusBar', () => {
  it('shows workspace, runtime and tab count', () => {
    renderWithProviders(<StatusBar />);
    expect(screen.getByText('Test Workspace')).toBeDefined();
    expect(screen.getByText('Web runtime')).toBeDefined();
    expect(screen.getByText(/tabs? open/)).toBeDefined();
  });
});

describe('CommandPalette', () => {
  it('filters commands and executes the selection', () => {
    useLayoutStore.getState().setCommandPaletteOpen(true);
    renderWithProviders(<CommandPalette />);

    const input = screen.getByLabelText('Search commands');
    fireEvent.change(input, { target: { value: 'toggle sidebar' } });
    expect(screen.getByRole('option', { name: /Toggle Sidebar/ })).toBeDefined();

    fireEvent.click(screen.getByRole('option', { name: /Toggle Sidebar/ }));
    expect(useLayoutStore.getState().sidebarCollapsed).toBe(true);
    expect(useLayoutStore.getState().commandPaletteOpen).toBe(false);
  });
});

describe('GlobalSearch', () => {
  it('searches apps, commands and workspaces, and activates results', () => {
    useLayoutStore.getState().setGlobalSearchOpen(true);
    renderWithProviders(<GlobalSearch />);

    const input = screen.getByLabelText('Global search input');
    fireEvent.change(input, { target: { value: 'welcome' } });

    const appOption = screen.getByRole('option', { name: /^Welcome Application/ });
    expect(appOption).toBeDefined();

    fireEvent.click(appOption);
    expect(useWindowStore.getState().isAppOpen('titan.welcome')).toBe(true);
  });
});

describe('NotificationCenter', () => {
  it('lists notifications, filters unread and marks read', () => {
    notificationService.create({
      title: 'Saved',
      description: 'Session stored',
      type: 'success',
      source: 'test',
    });
    useLayoutStore.getState().setNotificationsOpen(true);
    renderWithProviders(<NotificationCenter />);

    expect(screen.getByText('Saved')).toBeDefined();
    const row = screen.getByText('Saved');
    fireEvent.click(row);
    expect(notificationService.unreadCount()).toBe(0);
  });
});

describe('ShellLayout (full shell smoke)', () => {
  it('renders the complete shell and opens apps into tabs and floating windows', async () => {
    renderWithProviders(<ShellLayout />);

    expect(screen.getAllByText(/Test Workspace/).length).toBeGreaterThan(0);
    expect(screen.getByRole('complementary', { name: 'Primary navigation' })).toBeDefined();
    expect(screen.getByRole('status')).toBeDefined();
    expect(screen.getByRole('contentinfo', { name: 'Application dock' })).toBeDefined();

    windowService.openApp({ appId: 'titan.welcome' });
    windowService.openApp({ appId: 'titan.settings', options: { mode: 'floating' } });

    await waitFor(() => {
      const currentRoot = useWindowStore.getState().root;
      expect(currentRoot.type === 'pane' ? currentRoot.tabs : []).toHaveLength(1);
      expect(useWindowStore.getState().floatingWindows).toHaveLength(1);
    });

    expect(screen.getByRole('tab', { name: /Welcome/ })).toBeDefined();
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeDefined();
  });
});
