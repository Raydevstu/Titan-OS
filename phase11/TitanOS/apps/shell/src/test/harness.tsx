import type { ReactElement, ReactNode } from 'react';
import { cleanup, render } from '@testing-library/react';
import { beforeEach } from 'vitest';
import { usePluginStore, useWindowStore, useWorkspaceStore } from '@titan/state';
import { createEmptyPane } from '@titan/state';
import { appRegistry } from '../host/app-registry';
import { registerSystemApps } from '../host/system-apps';
import { clearViewComponents } from '../host/view-registry';
import { initCommandService } from '../services/command-service';
import { searchService } from '../services/search-service';
import { resetShellDatabaseForTests } from '../services/database-service';
import { resetMonitoringServiceForTests } from '../services/monitoring-service';
import { resetDashboardServiceForTests } from '../services/dashboard-service';
import { resetNotesServiceForTests } from '../services/notes-service';
import { resetStickyNotesServiceForTests } from '../services/sticky-notes-service';
import { resetMemoryServiceForTests } from '../services/memory-service';
import { resetProjectServiceForTests } from '../services/project-service';
import { resetAgentServiceForTests } from '../services/agent-service';
import { resetMarketplaceServiceForTests } from '../services/marketplace-service';
import { clearMarketplaceWidgetAssets } from '../components/dashboard/marketplace-widget';
import { resetPluginServiceForTests } from '../services/plugin-service';
import { workspaceService } from '../services/workspace-service';
import { useLayoutStore } from '../stores/layout-store';
import {
  EventProvider,
  NotificationProvider,
  QueryProvider,
  ThemeProvider,
  WorkspaceProvider,
} from '../providers';

/** Fresh shell runtime state for test isolation. */
export async function resetShellState(): Promise<void> {
  localStorage.clear();
  // Phase 11: drop the marketplace platform (installs, widget
  // registrations, published packages).
  resetMarketplaceServiceForTests();
  clearMarketplaceWidgetAssets();
  // Phase 10: drop the agent system and its store.
  resetAgentServiceForTests();
  // Phase 9: drop the project engine and its store.
  resetProjectServiceForTests();
  // Phase 8: drop the memory engine and its store.
  resetMemoryServiceForTests();
  // Phase 7: drop the productivity services and their stores.
  resetNotesServiceForTests();
  resetStickyNotesServiceForTests();
  // Phase 6: stop the widget runtime and drop dashboard state.
  resetDashboardServiceForTests();
  // Phase 5: stop the monitoring loop and drop live metrics.
  resetMonitoringServiceForTests();
  // Phase 4: teardown the plugin framework (sandboxes, views, records).
  await resetPluginServiceForTests();
  clearViewComponents();
  // Phase 3: each test boots against a fresh in-memory database.
  workspaceService.detachDatabase();
  resetShellDatabaseForTests();
  useWindowStore.setState({
    root: createEmptyPane('pane-test-root'),
    floatingWindows: [],
    focusedPaneId: 'pane-test-root',
    zOrder: [],
    activeWindowId: null,
  });
  usePluginStore.setState({ apps: [], phases: {} });
  useWorkspaceStore.setState({ workspaces: [], currentWorkspaceId: null });
  useLayoutStore.setState({
    sidebarCollapsed: false,
    dockVisible: true,
    commandPaletteOpen: false,
    globalSearchOpen: false,
    notificationsOpen: false,
    dockPinnedApps: ['titan.welcome', 'titan.workspaces', 'titan.app-catalog', 'titan.plugins', 'titan.settings'],
    recentApps: [],
  });
}

/** Register system apps + services without running the full boot. */
export function prepareShellRuntime(): void {
  registerSystemApps(appRegistry);
  initCommandService();
  searchService.init();
}

/** Render a component inside the full provider stack (008 section 5). */
export function renderWithProviders(ui: ReactElement): ReturnType<typeof render> {
  return render(
    <QueryProvider>
      <ThemeProvider>
        <EventProvider>
          <WorkspaceProvider>
            <NotificationProvider>{ui}</NotificationProvider>
          </WorkspaceProvider>
        </EventProvider>
      </ThemeProvider>
    </QueryProvider>,
  );
}

beforeEach(async () => {
  cleanup();
  await resetShellState();
  prepareShellRuntime();
});

export type { ReactNode };
