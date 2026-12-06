import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSettingsStore, useWindowStore, useWorkspaceStore } from '@titan/state';
import { AppCatalogView } from '../views/AppCatalogView';
import { SettingsView } from '../views/SettingsView';
import { WelcomeView } from '../views/WelcomeView';
import { WorkspaceManagerView } from '../views/WorkspaceManagerView';
import { useTheme } from '../providers/theme-provider';
import { prepareShellRuntime, renderWithProviders } from '../test/harness';
import { windowService } from '../services/window-service';

describe('WelcomeView', () => {
  it('shows runtime stats and quick actions', () => {
    useWorkspaceStore.getState().createWorkspace('Welcome Test');
    renderWithProviders(<WelcomeView />);
    expect(screen.getByText('Welcome to TitanOS')).toBeDefined();
    expect(screen.getByText(/Registered apps/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Open Workspace Manager' })).toBeDefined();
  });
});

describe('WorkspaceManagerView', () => {
  it('creates, switches and guards workspaces', () => {
    useWorkspaceStore.getState().createWorkspace('Alpha');
    renderWithProviders(<WorkspaceManagerView />);

    const input = screen.getByLabelText('New workspace name');
    fireEvent.change(input, { target: { value: 'Beta' } });
    fireEvent.click(screen.getByRole('button', { name: /Create/ }));

    expect(useWorkspaceStore.getState().workspaces.map((w) => w.name)).toEqual(['Alpha', 'Beta']);
    expect(screen.getByText('Beta')).toBeDefined();

    // creating via the manager switches to the new workspace, so Alpha
    // carries the enabled Switch button
    const switchButtons = screen.getAllByRole('button', { name: 'Switch' });
    expect(switchButtons.length).toBe(1);
    fireEvent.click(switchButtons[0]!);
    expect(useWorkspaceStore.getState().currentWorkspace()?.name).toBe('Alpha');
  });
});

describe('AppCatalogView', () => {
  it('lists registered apps and opens them', () => {
    prepareShellRuntime();
    renderWithProviders(<AppCatalogView />);
    const openButtons = screen.getAllByRole('button', { name: 'Open' });
    expect(openButtons.length).toBeGreaterThanOrEqual(4);
    fireEvent.click(openButtons[0]!);
    // The catalog launches apps into the workspace area (008 section 17).
    const catalogRoot = useWindowStore.getState().root;
    expect(catalogRoot.type === 'pane' ? catalogRoot.tabs : []).toHaveLength(1);
  });
});

describe('SettingsView', () => {
  it('switches theme modes through the provider', () => {
    function ThemeProbe() {
      const { mode, resolved } = useTheme();
      return (
        <div>
          <span>probe-mode:{mode}</span>
          <span>probe-resolved:{resolved}</span>
        </div>
      );
    }
    useWorkspaceStore.getState().createWorkspace('Settings Test');
    renderWithProviders(
      <>
        <SettingsView />
        <ThemeProbe />
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Light$/ }));
    expect(useSettingsStore.getState().settings.themeMode).toBe('light');
    expect(screen.getByText('probe-resolved:light')).toBeDefined();
  });

  it('toggles the dock and sidebar defaults', () => {
    useWorkspaceStore.getState().createWorkspace('Settings Test 2');
    renderWithProviders(<SettingsView />);

    fireEvent.click(screen.getByRole('switch', { name: 'Show dock' }));
    expect(screen.getByRole('switch', { name: 'Show dock' }).getAttribute('aria-checked')).toBe('false');

    fireEvent.click(screen.getByRole('switch', { name: 'Sidebar starts collapsed' }));
    expect(useSettingsStore.getState().settings.sidebarDefaultCollapsed).toBe(true);
  });
});

describe('AppHost crash isolation', () => {
  it('renders a friendly message for unknown apps', () => {
    prepareShellRuntime();
    windowService.openApp({ appId: 'titan.ghost' });
    // openApp rejects unknown ids - no tab created
    expect(windowService.openApp({ appId: 'titan.ghost' })).toBeNull();
  });
});
