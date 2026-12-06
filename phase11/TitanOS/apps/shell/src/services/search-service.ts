import type { SearchDomain, SearchProvider, SearchResultItem } from '@titan/types';
import { SearchEngine } from '@titan/core-search-engine';
import { getEventBus } from '@titan/core-event-bus';
import { listTabs, useWindowStore, useWorkspaceStore } from '@titan/state';
import { appRegistry } from '../host/app-registry';
import { commandRegistry } from './command-service';
import { windowService } from './window-service';
import { workspaceService } from './workspace-service';
import { useNotesStore } from '../stores/notes-store';
import { useMemoryStore } from '../stores/memory-store';
import { useProjectStore } from '../stores/project-store';
import { useAgentStore } from '../stores/agent-store';
import { getMarketplaceService } from './marketplace-service';
import type { MarketplaceListing } from '@titan/types';

/** Process-wide global search engine (002 section 14). */
export const searchEngine = new SearchEngine();

function appsProvider(): SearchProvider {
  return {
    id: 'shell:apps',
    domain: 'apps',
    search: (text: string, limit: number): SearchResultItem[] => {
      const opened = new Set([
        ...listTabs(useWindowStore.getState().root).map((tab) => tab.appId),
        ...useWindowStore.getState().floatingWindows.map((window) => window.appId),
      ]);
      const apps = appRegistry.list().filter((app) => app.openable);
      const scored = apps
        .map((app) => ({
          app,
          score: text.length === 0 ? 1 : scoreText(app.name, text) + scoreText(app.description, text) * 0.3,
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
      return scored.map((entry) => ({
        id: entry.app.id,
        domain: 'apps' as const,
        title: entry.app.name,
        subtitle: opened.has(entry.app.id) ? 'Application - running' : `Application - ${entry.app.category}`,
        icon: entry.app.icon,
        relevance: entry.score,
        usageCount: 0,
        lastUsedAt: null,
        action: () => windowService.openOrFocus(entry.app.id),
      }));
    },
  };
}

function commandsProvider(): SearchProvider {
  return {
    id: 'shell:commands',
    domain: 'commands',
    search: (text: string, limit: number): SearchResultItem[] =>
      commandRegistry
        .search(text, limit)
        .map((entry) => ({
          id: entry.command.id,
          domain: 'commands' as const,
          title: entry.command.title,
          subtitle: `Command - ${entry.command.category}`,
          icon: entry.command.icon,
          relevance: entry.score / 100,
          usageCount: 0,
          lastUsedAt: null,
          action: () => entry.command.execute({ source: 'global-search' }),
        })),
  };
}

function workspacesProvider(): SearchProvider {
  return {
    id: 'shell:workspaces',
    domain: 'workspaces',
    search: (text: string, limit: number): SearchResultItem[] => {
      const { workspaces } = useWorkspaceStore.getState();
      return workspaces
        .filter((workspace) => text.length === 0 || scoreText(workspace.name, text) > 0)
        .slice(0, limit)
        .map((workspace) => ({
          id: workspace.id,
          domain: 'workspaces' as const,
          title: workspace.name,
          subtitle: 'Workspace - switch',
          icon: 'layers',
          relevance: 1,
          usageCount: 0,
          lastUsedAt: null,
          action: () => {
            const current = useWorkspaceStore.getState().currentWorkspace();
            if (current?.id !== workspace.id) {
              void workspaceService.switchWorkspace(workspace.id);
            }
          },
        }));
    },
  };
}

/**
 * Notes provider (Phase 7): the global search reaches into the
 * note list through the notes store (the same data the Notepad lists)
 * and opens the hit inside the Notepad app.
 */
function notesProvider(): SearchProvider {
  return {
    id: 'shell:notes',
    domain: 'notes',
    search: (text: string, limit: number): SearchResultItem[] => {
      const { notes } = useNotesStore.getState();
      return notes
        .filter((note) => text.length === 0 || scoreText(note.title, text) > 0)
        .slice(0, limit)
        .map((note) => ({
          id: note.id,
          domain: 'notes' as const,
          title: note.title,
          subtitle: `Note - ${note.format}`,
          icon: 'file-text',
          relevance: 1,
          usageCount: 0,
          lastUsedAt: note.updatedAt,
          action: () => {
            windowService.openOrFocus('titan.notepad');
            void useNotesStore.getState().selectNote(note.id);
          },
        }));
    },
  };
}

/**
 * Memories provider (Phase 8): the global search reaches the live
 * memory list through the memory store and opens the hit inside the
 * Memory app.
 */
function memoriesProvider(): SearchProvider {
  return {
    id: 'shell:memories',
    domain: 'memory',
    search: (text: string, limit: number): SearchResultItem[] => {
      const { memories } = useMemoryStore.getState();
      return memories
        .filter((memory) => text.length === 0 || scoreText(memory.title, text) > 0)
        .slice(0, limit)
        .map((memory) => ({
          id: memory.id,
          domain: 'memory' as const,
          title: memory.title,
          subtitle: `Memory - ${memory.type.toLowerCase()}`,
          icon: 'brain',
          relevance: 1,
          usageCount: 0,
          lastUsedAt: memory.updatedAt,
          action: () => {
            windowService.openOrFocus('titan.memory');
            useMemoryStore.getState().select(memory.id);
          },
        }));
    },
  };
}

/**
 * Projects provider (Phase 9): the global search reaches the live
 * project list through the project store and opens the hit inside
 * the Projects app (012 section 35).
 */
function projectsProvider(): SearchProvider {
  return {
    id: 'shell:projects',
    domain: 'projects',
    search: (text: string, limit: number): SearchResultItem[] => {
      const { projects } = useProjectStore.getState();
      return projects
        .filter((project) => text.length === 0 || scoreText(project.name, text) > 0 || scoreText(project.description, text) > 0)
        .slice(0, limit)
        .map((project) => ({
          id: project.id,
          domain: 'projects' as const,
          title: project.name,
          subtitle: `Project - ${project.status.toLowerCase()}`,
          icon: 'folder-kanban',
          relevance: 1,
          usageCount: 0,
          lastUsedAt: project.updatedAt,
          action: () => {
            windowService.openOrFocus('titan.projects');
            void useProjectStore.getState().selectProject(project.id);
          },
        }));
    },
  };
}

/**
 * Tasks provider (Phase 9): the global search reaches the open
 * project's tasks and opens the hit's board card (012 section 35).
 */
function tasksProvider(): SearchProvider {
  return {
    id: 'shell:tasks',
    domain: 'tasks',
    search: (text: string, limit: number): SearchResultItem[] => {
      const { tasks, activeProjectId } = useProjectStore.getState();
      return tasks
        .filter((task) => task.projectId === activeProjectId)
        .filter((task) => text.length === 0 || scoreText(task.title, text) > 0)
        .slice(0, limit)
        .map((task) => ({
          id: task.id,
          domain: 'tasks' as const,
          title: task.title,
          subtitle: `Task - ${task.status.toLowerCase().replace(/_/g, ' ')}`,
          icon: 'folder-kanban',
          relevance: 1,
          usageCount: 0,
          lastUsedAt: task.updatedAt,
          action: () => {
            windowService.openOrFocus('titan.projects');
            void useProjectStore.getState().selectProject(task.projectId);
            useProjectStore.getState().selectTask(task.id);
          },
        }));
    },
  };
}

function scoreText(value: string, text: string): number {
  const haystack = value.toLowerCase();
  const needle = text.trim().toLowerCase();
  if (needle.length === 0) return 1;
  if (haystack.startsWith(needle)) return 100;
  if (haystack.includes(needle)) return 70;
  return 0;
}

/**
 * Agent runs provider (Phase 10): the global search reaches the
 * run history through the agent store and opens the run inside the
 * Agents app (016 Phase 10).
 */
function agentRunsProvider(): SearchProvider {
  return {
    id: 'shell:agent-runs',
    domain: 'agents',
    search: (text: string, limit: number): SearchResultItem[] => {
      const { runs } = useAgentStore.getState();
      return runs
        .filter((run) => text.length === 0 || scoreText(run.objective, text) > 0)
        .slice(0, limit)
        .map((run) => ({
          id: run.id,
          domain: 'agents' as const,
          title: run.objective,
          subtitle: `Agent run - ${run.agentId.replace('titan.agent.', '')} · ${run.status.toLowerCase()}`,
          icon: 'bot',
          relevance: 1,
          usageCount: 0,
          lastUsedAt: run.updatedAt,
          action: () => {
            windowService.openOrFocus('titan.agents');
            void useAgentStore.getState().selectRun(run.id);
          },
        }));
    },
  };
}

/**
 * Marketplace packages provider (016 Phase 11 / 014 section 10):
 * registry listings reach the global search; opening a result opens
 * the Marketplace app with the listing detail.
 */
function marketplaceProvider(): SearchProvider {
  return {
    id: 'shell:marketplace-packages',
    domain: 'marketplace',
    search: (text: string, limit: number): SearchResultItem[] => {
      const service = getMarketplaceService();
      if (!service) return [];
      const listings: readonly MarketplaceListing[] =
        text.length === 0
          ? service.popular()
          : service.registry.search({ text, categories: [], trusts: [] });
      return listings.slice(0, limit).map((listing) => ({
        id: listing.packageId,
        domain: 'marketplace' as const,
        title: listing.manifest.name,
        subtitle: `${listing.manifest.category} package · v${listing.manifest.version} · ${listing.trust}`,
        icon: 'puzzle',
        relevance: 1,
        usageCount: 0,
        lastUsedAt: listing.updatedAt,
        action: () => {
          windowService.openOrFocus('titan.marketplace');
        },
      }));
    },
  };
}

/**
 * search-service - wires the Phase 2 provider chain (apps, commands,
 * workspaces) into the search engine (008 section 20). The Phase 7
 * notes provider reaches the Notepad's note list; the Phase 8 memories
 * provider reaches the memory engine's list; the Phase 9 projects +
 * tasks providers reach the project workspace (012 section 35); the
 * Phase 10 agent runs provider reaches the delegation history; the
 * Phase 11 marketplace provider reaches the package registry.
 * init() is idempotent so repeated boot attempts never duplicate
 * providers.
 */
export const searchService = {
  engine: searchEngine,
  initialized: false,

  init(): void {
    if (this.initialized) return;
    this.initialized = true;
    searchEngine.registerProvider(appsProvider());
    searchEngine.registerProvider(commandsProvider());
    searchEngine.registerProvider(workspacesProvider());
    searchEngine.registerProvider(notesProvider());
    searchEngine.registerProvider(memoriesProvider());
    searchEngine.registerProvider(projectsProvider());
    searchEngine.registerProvider(tasksProvider());
    searchEngine.registerProvider(agentRunsProvider());
    searchEngine.registerProvider(marketplaceProvider());
  },

  search(query: string, domains: readonly SearchDomain[] | null = null): readonly SearchResultItem[] {
    const results = searchEngine.search({ text: query, domains, limit: 20 });
    if (query.trim().length > 0) {
      getEventBus().publish('SEARCH_STARTED', { query: query.trim(), resultCount: results.length }, { source: 'search-service' });
    }
    return results;
  },

  recordUsage(result: SearchResultItem): void {
    searchEngine.recordUsage(`${result.domain}:${result.id}`);
  },
};
