import type { CommandContext, PanelDirection, TitanCommand } from '@titan/types';
import { CommandRegistry } from '@titan/core-command-palette';
import { findPane, useWindowStore } from '@titan/state';
import { useLayoutStore } from '../stores/layout-store';
import { windowService } from './window-service';
import { workspaceService } from './workspace-service';

/** Process-wide command registry behind the command palette. */
export const commandRegistry = new CommandRegistry();

/**
 * command-service - registers the Phase 2 shell command set
 * (002 section 13): open apps, layout actions, workspaces, view toggles.
 * Executions publish COMMAND_EXECUTED through the shared event bus.
 * Phase 7 adds the productivity app commands (Notepad, Sticky Notes).
 */
export function initCommandService(): void {
  registerShellCommands();
}

function registerShellCommands(): void {
  for (const command of SHELL_COMMANDS) {
    if (!commandRegistry.has(command.id)) {
      commandRegistry.register(command);
    }
  }
}

function splitFocusedPane(direction: PanelDirection): void {
  const { focusedPaneId, root } = useWindowStore.getState();
  const paneId = focusedPaneId ?? (root.type === 'pane' ? root.id : null);
  if (paneId) {
    useWindowStore.getState().splitPane(paneId, direction, false);
  }
}

function closeActiveTab(): void {
  const { focusedPaneId, root } = useWindowStore.getState();
  if (!focusedPaneId) return;
  const pane = findPane(root, focusedPaneId);
  if (pane?.activeTabId) {
    windowService.closeTab(focusedPaneId, pane.activeTabId);
  }
}

const SHELL_COMMANDS: readonly TitanCommand[] = [
  {
    id: 'app:open-welcome',
    title: 'Open Welcome',
    category: 'app',
    icon: 'home',
    keywords: ['home', 'start', 'about'],
    execute: () => windowService.openOrFocus('titan.welcome'),
  },
  {
    id: 'app:open-settings',
    title: 'Open Settings',
    category: 'app',
    icon: 'settings',
    keywords: ['preferences', 'theme', 'options'],
    execute: () => windowService.openOrFocus('titan.settings'),
  },
  {
    id: 'app:open-workspaces',
    title: 'Open Workspace Manager',
    category: 'workspace',
    icon: 'layers',
    keywords: ['workspace', 'switch', 'create'],
    execute: () => windowService.openOrFocus('titan.workspaces'),
  },
  {
    id: 'app:open-catalog',
    title: 'Open App Catalog',
    category: 'app',
    icon: 'grid',
    keywords: ['apps', 'plugins', 'catalog'],
    execute: () => windowService.openOrFocus('titan.app-catalog'),
  },
  {
    id: 'app:open-monitor',
    title: 'Open System Monitor',
    category: 'app',
    icon: 'gauge',
    keywords: ['system', 'monitor', 'cpu', 'ram', 'memory', 'disk', 'metrics', 'health'],
    execute: () => windowService.openOrFocus('titan.monitor'),
  },
  {
    id: 'app:open-dashboard',
    title: 'Open Dashboard',
    category: 'app',
    icon: 'layout-dashboard',
    keywords: ['dashboard', 'widgets', 'charts', 'system', 'monitor', 'visual'],
    execute: () => windowService.openOrFocus('titan.dashboard'),
  },
  {
    id: 'app:open-notepad',
    title: 'Open Notepad',
    category: 'app',
    icon: 'file-text',
    keywords: ['notepad', 'notes', 'editor', 'monaco', 'text', 'markdown', 'autosave'],
    execute: () => windowService.openOrFocus('titan.notepad'),
  },
  {
    id: 'app:open-sticky-notes',
    title: 'Open Sticky Notes',
    category: 'app',
    icon: 'sticky-note',
    keywords: ['sticky', 'notes', 'pin', 'board', 'memo', 'colour', 'color'],
    execute: () => windowService.openOrFocus('titan.sticky-notes'),
  },
  {
    id: 'app:open-memory',
    title: 'Open Memory',
    category: 'app',
    icon: 'brain',
    keywords: ['memory', 'engine', 'knowledge', 'graph', 'semantic', 'search', 'recall', 'insight'],
    execute: () => windowService.openOrFocus('titan.memory'),
  },
  {
    id: 'app:open-projects',
    title: 'Open Projects',
    category: 'app',
    icon: 'folder-kanban',
    keywords: ['projects', 'tasks', 'kanban', 'board', 'milestones', 'roadmap', 'sprint', 'dependencies', 'work'],
    execute: () => windowService.openOrFocus('titan.projects'),
  },
  {
    id: 'app:open-agents',
    title: 'Open Agents',
    category: 'app',
    icon: 'bot',
    keywords: ['agents', 'delegate', 'delegation', 'supervisor', 'router', 'runtime', 'research', 'builder', 'monitoring'],
    execute: () => windowService.openOrFocus('titan.agents'),
  },
  {
    id: 'app:open-marketplace',
    title: 'Open Marketplace',
    category: 'app',
    icon: 'store',
    keywords: ['marketplace', 'packages', 'extensions', 'install', 'update', 'ratings', 'publish', 'themes', 'widgets', 'connectors', 'templates'],
    execute: () => windowService.openOrFocus('titan.marketplace'),
  },
  {
    id: 'app:welcome-floating',
    title: 'Open Welcome in Floating Window',
    category: 'app',
    icon: 'app-window',
    keywords: ['welcome', 'float', 'window'],
    execute: () => windowService.openApp({ appId: 'titan.welcome', options: { mode: 'floating' } }),
  },
  {
    id: 'shell:toggle-sidebar',
    title: 'Toggle Sidebar',
    category: 'view',
    icon: 'panel-left',
    keywords: ['sidebar', 'collapse', 'navigation'],
    execute: () => useLayoutStore.getState().toggleSidebar(),
  },
  {
    id: 'shell:toggle-dock',
    title: 'Toggle Dock',
    category: 'view',
    icon: 'dock',
    keywords: ['dock', 'launcher'],
    execute: () => useLayoutStore.getState().toggleDock(),
  },
  {
    id: 'shell:close-tab',
    title: 'Close Active Tab',
    category: 'shell',
    icon: 'x',
    keywords: ['close', 'tab'],
    execute: () => closeActiveTab(),
  },
  {
    id: 'shell:split-right',
    title: 'Split Pane Right',
    category: 'layout',
    icon: 'columns',
    keywords: ['split', 'pane', 'right', 'layout'],
    execute: () => splitFocusedPane('row'),
  },
  {
    id: 'shell:split-down',
    title: 'Split Pane Down',
    category: 'layout',
    icon: 'rows',
    keywords: ['split', 'pane', 'down', 'layout'],
    execute: () => splitFocusedPane('column'),
  },
  {
    id: 'workspace:new',
    title: 'New Workspace',
    category: 'workspace',
    icon: 'plus',
    keywords: ['workspace', 'create', 'new'],
    execute: () => workspaceService.createWorkspace('New Workspace'),
  },
];

/** Thin facade used by the palette UI and command store mirror. */
export const commandService = {
  registry: commandRegistry,
  list(): readonly TitanCommand[] {
    return commandRegistry.list();
  },
  execute(commandId: string, context: CommandContext): { ok: boolean; error?: string } {
    return commandRegistry.execute(commandId, context);
  },
};
