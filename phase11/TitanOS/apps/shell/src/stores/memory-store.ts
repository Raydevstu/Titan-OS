import { create } from 'zustand';
import type {
  Insight,
  Memory,
  MemoryEngineStats,
  MemoryGraphEdge,
  MemoryGraphNode,
  MemoryRelationshipType,
  MemorySearchHit,
  MemorySearchMode,
  UpdateMemoryInput,
} from '@titan/types';
import type { MemoryServiceRuntime } from '../services/memory-service';

/**
 * memoryStore - the reactive surface for the Memory Engine app (016
 * Phase 8: Create Memory, Link Memory, Search Memory, Knowledge Graph).
 * Every mutation goes through the memory service (engine + Phase 3/8
 * repositories + vector store); the store mirrors the list, the search
 * state, the graph snapshot, the insights and the engine stats.
 */
export interface MemoryState {
  readonly memories: readonly Memory[];
  readonly loaded: boolean;
  readonly error: string | null;
  /** Wired by refresh(); drives the mutations. */
  readonly service: MemoryServiceRuntime | null;
  readonly activeMemoryId: string | null;
  readonly searchQuery: string;
  readonly searchMode: MemorySearchMode;
  /** null until the first search; [] is a real empty result. */
  readonly searchResults: readonly MemorySearchHit[] | null;
  readonly searching: boolean;
  readonly graph: { nodes: readonly MemoryGraphNode[]; links: readonly MemoryGraphEdge[] } | null;
  readonly insights: readonly Insight[];
  readonly stats: MemoryEngineStats | null;
  refresh(service: MemoryServiceRuntime): Promise<void>;
  createMemory(input: { title: string; content: string; type?: Memory['type']; retention?: Memory['retention']; importance?: number; tags?: readonly string[]; pinned?: boolean }): Promise<void>;
  saveMemory(id: string, patch: UpdateMemoryInput): Promise<void>;
  removeMemory(id: string): Promise<void>;
  restoreMemory(id: string): Promise<void>;
  togglePin(id: string): Promise<void>;
  searchMemories(query: string, mode?: MemorySearchMode): Promise<void>;
  setSearchMode(mode: MemorySearchMode): void;
  clearSearch(): void;
  select(id: string | null): void;
  linkMemories(sourceId: string, targetId: string, type: MemoryRelationshipType, strength?: number): Promise<void>;
  removeLink(id: string): Promise<void>;
  loadGraph(): Promise<void>;
  reflect(): Promise<void>;
  runDecay(): Promise<void>;
  /** Internal: refresh engine stats without disturbing the list. */
  reloadStats(): Promise<void>;
  reset(): void;
}

export const useMemoryStore = create<MemoryState>()((set, get) => ({
  memories: [],
  loaded: false,
  error: null,
  service: null,
  activeMemoryId: null,
  searchQuery: '',
  searchMode: 'SEMANTIC',
  searchResults: null,
  searching: false,
  graph: null,
  insights: [],
  stats: null,

  refresh: async (service) => {
    try {
      const [memories, stats] = await Promise.all([service.listMemories(), service.stats()]);
      set({ memories, loaded: true, service, stats, error: null });
    } catch (error) {
      set({ loaded: true, service, error: error instanceof Error ? error.message : String(error) });
    }
  },

  createMemory: async (input) => {
    const service = get().service;
    if (!service) return;
    try {
      const created = await service.createMemory(input);
      set({ memories: [created, ...get().memories], activeMemoryId: created.id, error: null });
      void get().reloadStats();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  saveMemory: async (id, patch) => {
    const service = get().service;
    if (!service) return;
    try {
      const saved = await service.saveMemory(id, patch);
      if (saved) {
        set({ memories: get().memories.map((memory) => (memory.id === saved.id ? saved : memory)), error: null });
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  removeMemory: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.archiveMemory(id);
      set({
        memories: get().memories.filter((memory) => memory.id !== id),
        activeMemoryId: get().activeMemoryId === id ? null : get().activeMemoryId,
        error: null,
      });
      void get().reloadStats();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  restoreMemory: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      const restored = await service.restoreMemory(id);
      if (restored) {
        set({ memories: [restored, ...get().memories.filter((memory) => memory.id !== id)], error: null });
        void get().reloadStats();
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  togglePin: async (id) => {
    const memory = get().memories.find((entry) => entry.id === id);
    if (!memory) return;
    await get().saveMemory(id, { pinned: !memory.pinned });
  },

  searchMemories: async (query, mode) => {
    const service = get().service;
    if (!service) return;
    const effectiveMode = mode ?? get().searchMode;
    set({ searchQuery: query, searchMode: effectiveMode, searching: true });
    try {
      const results = await service.searchMemories(query, effectiveMode, 20);
      set({ searchResults: results, searching: false, error: null });
      void get().reloadStats();
    } catch (error) {
      set({ searching: false, error: error instanceof Error ? error.message : String(error) });
    }
  },

  setSearchMode: (mode) => set({ searchMode: mode }),

  clearSearch: () => set({ searchQuery: '', searchResults: null, searching: false }),

  select: (id) => set({ activeMemoryId: id }),

  linkMemories: async (sourceId, targetId, type, strength) => {
    const service = get().service;
    if (!service) return;
    try {
      const link = await service.linkMemories(sourceId, targetId, type, strength);
      if (link) {
        await get().loadGraph();
        set({ error: null });
      }
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  removeLink: async (id) => {
    const service = get().service;
    if (!service) return;
    try {
      await service.removeLink(id);
      await get().loadGraph();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  loadGraph: async () => {
    const service = get().service;
    if (!service) return;
    try {
      const graph = await service.graphSnapshot();
      set({ graph, error: null });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  reflect: async () => {
    const service = get().service;
    if (!service) return;
    try {
      const insights = await service.runReflection();
      set({ insights, error: null });
      void get().reloadStats();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  runDecay: async () => {
    const service = get().service;
    if (!service) return;
    try {
      const result = await service.runDecayPass();
      if (result.archived.length > 0) {
        const archivedIds = new Set(result.archived.map((memory) => memory.id));
        set({
          memories: get().memories.filter((memory) => !archivedIds.has(memory.id)),
        });
      }
      await get().refresh(service);
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  reset: () =>
    set({
      memories: [],
      loaded: false,
      error: null,
      service: null,
      activeMemoryId: null,
      searchQuery: '',
      searchMode: 'SEMANTIC',
      searchResults: null,
      searching: false,
      graph: null,
      insights: [],
      stats: null,
    }),

  /** Internal: refresh engine stats without disturbing the list. */
  reloadStats: async () => {
    const service = get().service;
    if (!service) return;
    try {
      set({ stats: await service.stats() });
    } catch {
      // Stats are telemetry; failures never surface as app errors.
    }
  },
}));
