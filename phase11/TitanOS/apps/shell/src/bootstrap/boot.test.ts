import { describe, expect, it, vi } from 'vitest';
import { resetBootForTests, bootShell } from './boot';
import type { WorkspaceState } from '@titan/state';
import { useShellStore, useWindowStore, useWorkspaceStore } from '@titan/state';
import { TitanAPI } from '@titan/sdk';
import { appRegistry } from '../host/app-registry';
import { notificationService } from '../services/notification-service';
import { getShellDatabase } from '../services/database-service';
import { resetShellState } from '../test/harness';

/**
 * Boot sequence integration test (008 section 3):
 * runtime -> settings -> event bus -> apps -> workspace -> session -> ready.
 */
describe('bootShell', () => {
  it('boots the shell to ready state with a default workspace', async () => {
    await resetShellState();
    resetBootForTests();

    await bootShell();

    const shell = useShellStore.getState();
    expect(shell.initialized).toBe(true);
    expect(shell.bootStage).toBe('ready');
    expect(shell.mode).toBe('web');
    expect(shell.startupTime).toBeGreaterThan(0);

    const workspace = useWorkspaceStore.getState().currentWorkspace();
    expect(workspace?.name).toBe('Default Workspace');
    expect(useWorkspaceStore.getState().workspaces).toHaveLength(1);

    expect(appRegistry.has('titan.welcome')).toBe(true);
    expect(appRegistry.has('titan.settings')).toBe(true);
    expect(appRegistry.has('titan.workspaces')).toBe(true);
    expect(appRegistry.has('titan.app-catalog')).toBe(true);

    expect(TitanAPI.shell.getVersion()).toBe(shell.version);
    expect(TitanAPI.plugins.listApps().length).toBeGreaterThanOrEqual(4);
    expect(typeof TitanAPI.events.publish).toBe('function');
    const globalScope = globalThis as Record<string, unknown>;
    expect(globalScope.TitanAPI).toBeDefined();

    expect(notificationService.list().length).toBeGreaterThan(0);
  }, 15_000);

  it('is idempotent: repeated calls return the same boot promise', async () => {
    await resetShellState();
    resetBootForTests();
    const first = bootShell();
    const second = bootShell();
    expect(first).toBe(second);
    await first;
  });

  it('restores a persisted SQLite session on boot (Phase 3 swap point)', async () => {
    await resetShellState();
    resetBootForTests();

    // Seed the Phase 3 persistence layer directly: a workspace row plus
    // its workspace_sessions entry (004 section 6). Boot must hydrate the
    // registry from SQLite and restore the layout from the database -
    // not from localStorage.
    const database = await getShellDatabase();
    expect(database).not.toBeNull();
    const openedAt = Date.now();
    database!.workspaces.createWorkspace({
      id: 'ws_recovery',
      name: 'Recovery Workspace',
      description: '',
      theme: 'titan-dark',
      createdAt: openedAt - 1000,
      updatedAt: openedAt - 1000,
    });
    database!.workspaces.saveSession('ws_recovery', {
      workspaceId: 'ws_recovery',
      root: {
        id: 'p-restored',
        type: 'pane',
        tabs: [
          {
            id: 'tab-restored',
            windowId: 'win-restored',
            appId: 'titan.welcome',
            title: 'Welcome',
            openedAt,
          },
        ],
        activeTabId: 'tab-restored',
      },
      floatingWindows: [],
      focusedPaneId: 'p-restored',
      savedAt: openedAt,
    });

    await bootShell();

    // Registry hydrated from the database, not recreated.
    const store = useWorkspaceStore.getState();
    expect(store.workspaces.map((workspace) => workspace.name)).toEqual(['Recovery Workspace']);
    expect(store.currentWorkspaceId).toBe('ws_recovery');

    const restoredRoot = useWindowStore.getState().root;
    const restoredTabs = restoredRoot.type === 'pane' ? restoredRoot.tabs : [];
    expect(restoredTabs).toHaveLength(1);
    expect(restoredTabs[0]?.appId).toBe('titan.welcome');
    expect(restoredTabs[0]?.id).toBe('tab-restored');
    // The session came from SQLite, not the localStorage fallback.
    expect(localStorage.getItem('titan.session.ws_recovery')).toBeNull();
  }, 20_000);

  it('marks the shell failed when boot throws', async () => {
    await resetShellState();
    resetBootForTests();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // Poison workspace creation: boot's ensureDefaultWorkspace path throws
    // because no workspace exists yet.
    useWorkspaceStore.setState({
      createWorkspace: (() => {
        throw new Error('poisoned workspace creation');
      }) as unknown as WorkspaceState['createWorkspace'],
    });

    await bootShell();

    expect(useShellStore.getState().initialized).toBe(false);
    expect(useShellStore.getState().bootStage).toBe('failed');
    expect(useShellStore.getState().status).toContain('poisoned');
    errorSpy.mockRestore();
  }, 15_000);
});
