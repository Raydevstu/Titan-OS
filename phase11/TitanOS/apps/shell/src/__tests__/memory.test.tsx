import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { getEventBus } from '@titan/core-event-bus';
import { TitanAPI, registerTitanModule, titanModuleRegistry } from '@titan/sdk';
import { useWindowStore } from '@titan/state';
import type { TitanEvent } from '@titan/types';
import { MemoryView } from '../views/MemoryView';
import { commandService } from '../services/command-service';
import { registerSdkModules } from '../services/sdk-modules';
import { searchService } from '../services/search-service';
import { getShellDatabase } from '../services/database-service';
import { getNotesService, initNotesService } from '../services/notes-service';
import { getMemoryService, initMemoryService } from '../services/memory-service';
import { useMemoryStore } from '../stores/memory-store';
import { renderWithProviders } from '../test/harness';

/**
 * Phase 8 memory engine acceptance (016-MVP-Implementation-Roadmap:
 * Memory Store, Embeddings, Qdrant Integration, Memory Graph, Memory
 * Search; acceptance: Semantic Search Operational). The jsdom runtime
 * is Node-backed, so the SQLite WASM engine opens and these tests run
 * against the real database, the real FTS5 index, the real
 * feature-hash embeddings and the real repositories - the same flow
 * the desktop host uses.
 */

async function startPlatform(): Promise<void> {
  await initNotesService();
  await initMemoryService();
}

/** Capture bus events of one type for assertions. */
function captureEvents(...types: string[]): { events: TitanEvent[]; stop: () => void } {
  const events: TitanEvent[] = [];
  const handler = (event: TitanEvent): void => {
    if (types.includes(event.type)) events.push(event);
  };
  const bus = getEventBus();
  for (const type of types) bus.subscribe(type, handler);
  return {
    events,
    stop: () => {
      for (const type of types) bus.unsubscribe(type, handler);
    },
  };
}

beforeEach(() => {
  registerSdkModules(getEventBus());
});

describe('Phase 8 memory platform boot', () => {
  it('starts over the real database with the SQLite vector store', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    expect(service.persisted).toBe(true);
    expect(service.vectors.backend).toBe('sqlite');
    const stats = await service.stats();
    expect(stats.vectorBackend).toBe('sqlite');
    expect(stats.embeddingModel).toBe('feature-hash-256:v1');
    expect(stats.embeddingDimensions).toBe(256);
  });

  it('creates memories through the engine and publishes MEMORY_CREATED', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const created = captureEvents('MEMORY_CREATED');
    const memory = await service.createMemory({
      title: 'Aurora launch timeline',
      content: 'The Aurora project launches in March after the benchmark pass.',
    });
    expect(memory.type).toBe('OBSERVATION');
    expect(memory.summary).toContain('Aurora project launches in March');
    await waitFor(() => {
      expect(created.events).toHaveLength(1);
      expect((created.events[0]?.payload as { memoryId?: string }).memoryId).toBe(memory.id);
    });
    created.stop();

    // The vector was persisted on the row (SQLite vector store path).
    const database = await getShellDatabase();
    expect(database).not.toBeNull();
    expect((await database!.memories.listVectorRows()).map((row) => row.id)).toContain(memory.id);
  });

  it('captures notepad saves as source-keyed memories (010 sections 9-11)', async () => {
    await startPlatform();
    const notes = getNotesService()!;
    const note = await notes.createNote({ title: 'Memory capture note', format: 'TXT' });
    const saved = await notes.saveNote(note.id, {
      content: 'Qdrant sidecar binding strategy for the desktop host.',
    });
    expect(saved).not.toBeNull();

    const service = getMemoryService()!;
    await waitFor(async () => {
      const captured = await service.getMemory(
        (await service.data.findBySource(`notepad:${note.id}`))[0]?.id ?? '',
      );
      expect(captured?.title).toBe('Memory capture note');
      expect(captured?.source).toBe(`notepad:${note.id}`);
      expect(captured?.type).toBe('DOCUMENT');
    });

    // A second save updates the same memory instead of duplicating it.
    await notes.saveNote(note.id, {
      content: 'Qdrant sidecar binding strategy updated with the health check.',
    });
    await waitFor(async () => {
      expect(await service.data.findBySource(`notepad:${note.id}`)).toHaveLength(1);
      const memory = (await service.data.findBySource(`notepad:${note.id}`))[0]!;
      expect(memory.content).toContain('health check');
    });
  });
});

describe('Phase 8 semantic search (acceptance: Semantic Search Operational)', () => {
  it('recalls memories by meaning through the vector index', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const aurora = await service.createMemory({
      title: 'Aurora launch timeline',
      content: 'The Aurora project launch timeline runs through March with benchmarks.',
      type: 'PROJECT',
    });
    await service.createMemory({
      title: 'Pasta recipe',
      content: 'Cooking pasta with tomato sauce and basil tonight.',
    });

    const hits = await service.searchMemories('aurora project launch timeline', 'SEMANTIC', 10);
    expect(hits[0]?.memory.id).toBe(aurora.id);
    expect(hits[0]?.matchedBy).toBe('SEMANTIC');
    expect(hits[0]?.similarity).toBeGreaterThan(0.3);
    expect(hits.map((hit) => hit.memory.id)).not.toContain(
      (await service.listMemories()).find((memory) => memory.title === 'Pasta recipe')?.id ?? '',
    );

    // Retrieval records access frequency (010 section 17).
    const tracked = await service.getMemory(aurora.id);
    expect(tracked?.accessCount).toBeGreaterThan(0);
    expect(tracked?.lastAccessedAt).not.toBeNull();
  });

  it('searches keywords over FTS5 (010 section 26)', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    await service.createMemory({
      title: 'Giraffe habitat notes',
      content: 'giraffe savanna ecosystem observations',
    });
    const hits = await service.searchMemories('giraffe', 'KEYWORD', 10);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.matchedBy).toBe('KEYWORD');
  });

  it('archived memories never surface in any search mode', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const memory = await service.createMemory({
      title: 'Temporary scratch memory',
      content: 'temporarily relevant working note',
    });
    await service.archiveMemory(memory.id);
    expect(await service.searchMemories('temporary scratch', 'SEMANTIC', 10)).toHaveLength(0);
    expect(await service.searchMemories('temporary', 'KEYWORD', 10)).toHaveLength(0);
  });
});

describe('Phase 8 knowledge graph (010 sections 14-15)', () => {
  it('links memories, publishes MEMORY_LINKED and exposes the snapshot', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const aurora = await service.createMemory({ title: 'Aurora project', content: 'The Aurora platform.' });
    const benchmarks = await service.createMemory({ title: 'Benchmarks', content: 'Benchmark suite gates releases.' });

    const linked = captureEvents('MEMORY_LINKED');
    const link = await service.linkMemories(aurora.id, benchmarks.id, 'DEPENDS_ON', 75);
    expect(link?.type).toBe('DEPENDS_ON');
    expect((linked.events[0]?.payload as { relationship?: string }).relationship).toBe('DEPENDS_ON');
    linked.stop();

    const snapshot = await service.graphSnapshot();
    expect(snapshot.nodes.map((node) => node.id)).toEqual(
      expect.arrayContaining([aurora.id, benchmarks.id]),
    );
    expect(snapshot.links.map((edge) => edge.type)).toEqual(['DEPENDS_ON']);
  });

  it('rejects duplicate edges honestly', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const a = await service.createMemory({ title: 'A', content: 'a' });
    const b = await service.createMemory({ title: 'B', content: 'b' });
    expect(await service.linkMemories(a.id, b.id, 'REFERENCES')).not.toBeNull();
    expect(await service.linkMemories(a.id, b.id, 'REFERENCES')).toBeNull();
  });

  it('graph search expands over the edges (010 section 26)', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const seed = await service.createMemory({
      title: 'Qdrant deployment',
      content: 'Qdrant runs as the vector store sidecar.',
    });
    const child = await service.createMemory({
      title: 'Sidecar networking',
      content: 'The sidecar binds to localhost for tests.',
    });
    await service.linkMemories(seed.id, child.id, 'DEPENDS_ON');

    const hits = await service.searchMemories('qdrant vector store', 'GRAPH', 10);
    const ids = hits.map((hit) => hit.memory.id);
    expect(ids).toContain(seed.id);
    expect(ids).toContain(child.id);
    expect(hits.find((hit) => hit.memory.id === child.id)?.matchedBy).toBe('GRAPH');
  });
});

describe('Phase 8 reflection + decay (010 sections 22-25)', () => {
  it('reflects contradictions into insights with events', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const rust = await service.createMemory({ title: 'Rust build', content: 'The build uses Rust.' });
    const go = await service.createMemory({ title: 'Go build', content: 'The build uses Go, not Rust.' });
    await service.linkMemories(rust.id, go.id, 'CONTRADICTS');

    const events = captureEvents('INSIGHT_CREATED', 'REFLECTION_COMPLETED');
    const insights = await service.runReflection();
    expect(insights.some((insight) => insight.kind === 'CONTRADICTION')).toBe(true);
    expect(events.events.some((event) => event.type === 'INSIGHT_CREATED')).toBe(true);
    expect(events.events.some((event) => event.type === 'REFLECTION_COMPLETED')).toBe(true);
    events.stop();
  });

  it('archives stale working memories on the decay pass, protecting pinned ones', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const stale = await service.createMemory({
      title: 'Stale scratch',
      content: 'temporary working memory that should fade',
      retention: 'WORKING',
      importance: 30,
    });
    const pinned = await service.createMemory({
      title: 'Pinned scratch',
      content: 'pinned working memory that survives',
      retention: 'WORKING',
      importance: 30,
      pinned: true,
    });

    // Backdate both memories by a month through the real client.
    const database = await getShellDatabase();
    const monthAgo = Date.now() - 30 * 86_400_000;
    database!.client.run('UPDATE memories SET updated_at = ? WHERE id IN (?, ?)', [
      monthAgo,
      stale.id,
      pinned.id,
    ]);

    const events = captureEvents('MEMORY_ARCHIVED');
    const result = await service.runDecayPass();
    expect(result.archived.map((memory) => memory.id)).toEqual([stale.id]);
    expect(result.protected.map((memory) => memory.id)).toContain(pinned.id);
    expect(
      events.events.some(
        (event) => (event.payload as { memoryId?: string }).memoryId === stale.id,
      ),
    ).toBe(true);
    events.stop();

    expect((await service.listMemories()).map((memory) => memory.id)).toContain(pinned.id);
    expect((await service.listMemories()).map((memory) => memory.id)).not.toContain(stale.id);
  });
});

describe('memory store + MemoryView (rendered flows)', () => {
  it('renders the library, creates a memory through the UI and searches it', async () => {
    await startPlatform();
    await act(async () => {
      await useMemoryStore.getState().refresh(getMemoryService()!);
    });
    renderWithProviders(<MemoryView />);

    fireEvent.click(screen.getByTestId('memory-new'));
    await waitFor(() => {
      expect(useMemoryStore.getState().memories).toHaveLength(1);
    });
    const created = useMemoryStore.getState().memories[0]!;

    fireEvent.change(screen.getByTestId('memory-title'), { target: { value: 'Aurora timeline' } });
    fireEvent.change(screen.getByTestId('memory-content'), {
      target: { value: 'Aurora project launch timeline with milestones.' },
    });
    fireEvent.change(screen.getByTestId('memory-type'), { target: { value: 'PROJECT' } });
    fireEvent.click(screen.getByTestId('memory-save'));

    await waitFor(async () => {
      const service = getMemoryService()!;
      const saved = await service.getMemory(created.id);
      expect(saved?.title).toBe('Aurora timeline');
      expect(saved?.type).toBe('PROJECT');
    });

    // Semantic search from the rail.
    await act(async () => {
      await useMemoryStore.getState().searchMemories('aurora project launch');
    });
    const result = await screen.findByTestId('memory-search-result');
    expect(within(result).getByText(/Aurora timeline/)).toBeTruthy();
  });

  it('links memories from the detail panel and renders the graph', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const first = await service.createMemory({ title: 'Alpha memory', content: 'alpha content' });
    const second = await service.createMemory({ title: 'Beta memory', content: 'beta content' });
    await act(async () => {
      await useMemoryStore.getState().refresh(service);
      await useMemoryStore.getState().loadGraph();
    });
    renderWithProviders(<MemoryView />);

    // Select the first memory deterministically (by title) and link it
    // to the other one through the detail panel.
    const alphaItem = screen
      .getAllByTestId('memory-list-item')
      .find((element) => element.textContent?.includes('Alpha memory'))!;
    fireEvent.click(alphaItem);
    fireEvent.change(screen.getByTestId('memory-link-target'), { target: { value: second.id } });
    fireEvent.change(screen.getByTestId('memory-link-type'), { target: { value: 'SUPPORTS' } });
    fireEvent.click(screen.getByTestId('memory-add-link'));
    await waitFor(() => {
      expect(useMemoryStore.getState().graph?.links).toHaveLength(1);
    });

    // The graph tab renders nodes and the typed edge.
    fireEvent.click(screen.getByTestId('memory-tab-graph'));
    const graph = await screen.findByTestId('memory-graph');
    expect(within(graph).getAllByTestId('memory-graph-edge')).toHaveLength(1);
    expect(within(graph).getByTestId(`memory-graph-node-${first.id}`)).toBeTruthy();
    expect(within(graph).getByTestId(`memory-graph-node-${second.id}`)).toBeTruthy();
  });

  it('runs reflection from the insights tab and renders the insights', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    const rust = await service.createMemory({ title: 'Rust build', content: 'The build uses Rust.' });
    const go = await service.createMemory({ title: 'Go build', content: 'The build uses Go, not Rust.' });
    await service.linkMemories(rust.id, go.id, 'CONTRADICTS');
    await act(async () => {
      await useMemoryStore.getState().refresh(service);
    });
    renderWithProviders(<MemoryView />);

    fireEvent.click(screen.getByTestId('memory-tab-insights'));
    fireEvent.click(screen.getByTestId('memory-reflect'));
    const insight = await screen.findByTestId('memory-insight');
    expect(within(insight).getByText(/contradicts/)).toBeTruthy();
    expect(useMemoryStore.getState().stats?.insights).toBeGreaterThan(0);
  });
});

describe('TitanAPI.memory + global search + commands (integration surface)', () => {
  it('exposes the memory module over TitanAPI (010 section 34)', async () => {
    await startPlatform();

    const created = await TitanAPI.memory.create({
      title: 'API memory',
      content: 'Created through the plugin surface.',
    });
    expect(created?.title).toBe('API memory');

    const listed = await TitanAPI.memory.list();
    expect(listed.some((memory) => memory.id === created?.id)).toBe(true);

    const hits = await TitanAPI.memory.search('plugin surface');
    expect(hits.map((hit) => hit.memory.id)).toContain(created?.id);

    const other = await TitanAPI.memory.create({ title: 'Other', content: 'other content' });
    const link = await TitanAPI.memory.link(created!.id, other!.id, 'RELATED_TO');
    expect(link.ok).toBe(true);

    const graph = await TitanAPI.memory.graph();
    expect(graph?.links).toHaveLength(1);

    const insights = await TitanAPI.memory.reflect();
    expect(insights.length).toBeGreaterThanOrEqual(0);

    const removed = await TitanAPI.memory.remove(created!.id);
    expect(removed.ok).toBe(true);
    expect(await TitanAPI.memory.get(created!.id)).toBeNull();
  });

  it('the registry knows memory shipped in Phase 8', () => {
    expect(titanModuleRegistry.has('memory')).toBe(true);
    expect(() => registerTitanModule('memory', {})).toThrow(/already registered/);
  });

  it('global search finds memories and opens the Memory app', async () => {
    await startPlatform();
    const service = getMemoryService()!;
    await service.createMemory({ title: 'Giraffe savanna', content: 'savanna observations' });
    await act(async () => {
      await useMemoryStore.getState().refresh(service);
    });

    const results = searchService.search('Giraffe', ['memory']);
    expect(results[0]?.title).toBe('Giraffe savanna');

    act(() => {
      results[0]!.action();
    });
    expect(useWindowStore.getState().isAppOpen('titan.memory')).toBe(true);
    expect(useMemoryStore.getState().activeMemoryId).toBe(results[0]?.id);
  });

  it('the memory command opens the app from the palette', () => {
    const opened: string[] = [];
    const unsubscribe = useWindowStore.subscribe((state) => {
      for (const tab of state.root.type === 'pane' ? state.root.tabs : []) {
        if (!opened.includes(tab.appId)) opened.push(tab.appId);
      }
    });

    expect(commandService.execute('app:open-memory', { source: 'ui' }).ok).toBe(true);
    unsubscribe();
    expect(opened).toContain('titan.memory');
  });
});
