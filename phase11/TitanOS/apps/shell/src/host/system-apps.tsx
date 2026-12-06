import { lazy } from 'react';
import type { ComponentType } from 'react';
import type { RegisteredApp } from '@titan/types';

// Lazy-loaded views (chunk-split fix for the production build OOM): Monaco,
// ECharts and SQLite-WASM-backed views are only fetched when their tab opens.
const WelcomeView = lazy(() => import('../views/WelcomeView').then((m) => ({ default: m.WelcomeView })));
const WorkspaceManagerView = lazy(() => import('../views/WorkspaceManagerView').then((m) => ({ default: m.WorkspaceManagerView })));
const AppCatalogView = lazy(() => import('../views/AppCatalogView').then((m) => ({ default: m.AppCatalogView })));
const PluginsView = lazy(() => import('../views/PluginsView').then((m) => ({ default: m.PluginsView })));
const SystemMonitorView = lazy(() => import('../views/SystemMonitorView').then((m) => ({ default: m.SystemMonitorView })));
const DashboardView = lazy(() => import('../views/DashboardView').then((m) => ({ default: m.DashboardView })));
const NotepadView = lazy(() => import('../views/NotepadView').then((m) => ({ default: m.NotepadView })));
const StickyNotesView = lazy(() => import('../views/StickyNotesView').then((m) => ({ default: m.StickyNotesView })));
const MemoryView = lazy(() => import('../views/MemoryView').then((m) => ({ default: m.MemoryView })));
const ProjectView = lazy(() => import('../views/ProjectView').then((m) => ({ default: m.ProjectView })));
const AgentsView = lazy(() => import('../views/AgentsView').then((m) => ({ default: m.AgentsView })));
const MarketplaceView = lazy(() => import('../views/MarketplaceView').then((m) => ({ default: m.MarketplaceView })));
const SettingsView = lazy(() => import('../views/SettingsView').then((m) => ({ default: m.SettingsView })));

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

/**
 * Component map backing the app host (entry -> React component).
 * All entries are React.lazy — consumers must render them inside a <Suspense>
 * boundary (AppHost provides the fallback).
 */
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
