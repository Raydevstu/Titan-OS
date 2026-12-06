import type { ComponentType } from 'react';
import type { RegisteredApp } from '@titan/types';
import { AgentsView } from '../views/AgentsView';
import { AppCatalogView } from '../views/AppCatalogView';
import { DashboardView } from '../views/DashboardView';
import { MarketplaceView } from '../views/MarketplaceView';
import { MemoryView } from '../views/MemoryView';
import { NotepadView } from '../views/NotepadView';
import { PluginsView } from '../views/PluginsView';
import { ProjectView } from '../views/ProjectView';
import { SettingsView } from '../views/SettingsView';
import { StickyNotesView } from '../views/StickyNotesView';
import { SystemMonitorView } from '../views/SystemMonitorView';
import { WelcomeView } from '../views/WelcomeView';
import { WorkspaceManagerView } from '../views/WorkspaceManagerView';

/**
 * System applications shipped with the Core Shell (015 section 6 lists
 * shell + settings; workspace manager, app catalog, plugin manager,
 * welcome and the Phase 7 productivity apps are the shell-owned views
 * required for a runnable platform).
 * Every app registers through the same AppRegistry external plugins use
 * - no privileged access (003 section 34).
 */
export const SYSTEM_APPS: readonly RegisteredApp[] = [
  {
    id: 'titan.welcome',
    name: 'Welcome',
    version: '0.2.0',
    icon: 'home',
    category: 'system',
    entry: 'views/WelcomeView',
    permissions: [],
    description: 'TitanOS overview, runtime status and quick actions',
    openable: true,
  },
  {
    id: 'titan.workspaces',
    name: 'Workspace Manager',
    version: '0.2.0',
    icon: 'layers',
    category: 'system',
    entry: 'views/WorkspaceManagerView',
    permissions: [],
    description: 'Create, rename, switch and delete workspaces',
    openable: true,
  },
  {
    id: 'titan.app-catalog',
    name: 'App Catalog',
    version: '0.2.0',
    icon: 'grid',
    category: 'system',
    entry: 'views/AppCatalogView',
    permissions: [],
    description: 'Browse and launch registered applications',
    openable: true,
  },
  {
    id: 'titan.plugins',
    name: 'Plugins',
    version: '0.4.0',
    icon: 'puzzle',
    category: 'system',
    entry: 'views/PluginsView',
    permissions: [],
    description: 'Install, load, unload and inspect plugins',
    openable: true,
  },
  {
    id: 'titan.monitor',
    name: 'System Monitor',
    version: '0.5.0',
    icon: 'gauge',
    category: 'system',
    entry: 'views/SystemMonitorView',
    permissions: [],
    description: 'Live CPU, memory, disk, network and process metrics',
    openable: true,
  },
  {
    id: 'titan.dashboard',
    name: 'Dashboard',
    version: '0.6.0',
    icon: 'layout-dashboard',
    category: 'system',
    entry: 'views/DashboardView',
    permissions: [],
    description: 'Widget dashboard with live monitoring charts (ECharts)',
    openable: true,
  },
  {
    id: 'titan.notepad',
    name: 'Notepad',
    version: '0.7.0',
    icon: 'file-text',
    category: 'system',
    entry: 'views/NotepadView',
    permissions: [],
    description: 'Monaco-backed notes with autosave and full-text search',
    openable: true,
  },
  {
    id: 'titan.sticky-notes',
    name: 'Sticky Notes',
    version: '0.7.0',
    icon: 'sticky-note',
    category: 'system',
    entry: 'views/StickyNotesView',
    permissions: [],
    description: 'Pinnable colour-coded sticky notes on a free-form board',
    openable: true,
  },
  {
    id: 'titan.memory',
    name: 'Memory',
    version: '0.8.0',
    icon: 'brain',
    category: 'system',
    entry: 'views/MemoryView',
    permissions: [],
    description: 'Agentic memory engine: capture, knowledge graph, semantic search',
    openable: true,
  },
  {
    id: 'titan.projects',
    name: 'Projects',
    version: '0.9.0',
    icon: 'folder-kanban',
    category: 'system',
    entry: 'views/ProjectView',
    permissions: [],
    description: 'Work orchestration: projects, tasks, Kanban, milestones, roadmap',
    openable: true,
  },
  {
    id: 'titan.agents',
    name: 'Agents',
    version: '0.10.0',
    icon: 'bot',
    category: 'system',
    entry: 'views/AgentsView',
    permissions: [],
    description: 'Delegate goals to the Research, Builder, Memory and Monitoring agents',
    openable: true,
  },
  {
    id: 'titan.marketplace',
    name: 'Marketplace',
    version: '0.11.0',
    icon: 'store',
    category: 'system',
    entry: 'views/MarketplaceView',
    permissions: [],
    description: 'Browse, install, update and rate extension packages',
    openable: true,
  },
  {
    id: 'titan.settings',
    name: 'Settings',
    version: '0.2.0',
    icon: 'settings',
    category: 'system',
    entry: 'views/SettingsView',
    permissions: [],
    description: 'Shell preferences, theme and session controls',
    openable: true,
  },
];

/** Component map backing the app host (entry -> React component). */
export const APP_COMPONENTS: Readonly<Record<string, ComponentType>> = {
  'views/WelcomeView': WelcomeView,
  'views/WorkspaceManagerView': WorkspaceManagerView,
  'views/AppCatalogView': AppCatalogView,
  'views/PluginsView': PluginsView,
  'views/SystemMonitorView': SystemMonitorView,
  'views/DashboardView': DashboardView,
  'views/NotepadView': NotepadView,
  'views/StickyNotesView': StickyNotesView,
  'views/MemoryView': MemoryView,
  'views/ProjectView': ProjectView,
  'views/AgentsView': AgentsView,
  'views/MarketplaceView': MarketplaceView,
  'views/SettingsView': SettingsView,
};

/** Register system apps into the shell registry (idempotent per id). */
export function registerSystemApps(registry: { register(app: RegisteredApp): void; has(id: string): boolean }): void {
  for (const app of SYSTEM_APPS) {
    if (!registry.has(app.id)) {
      registry.register(app);
    }
  }
}
