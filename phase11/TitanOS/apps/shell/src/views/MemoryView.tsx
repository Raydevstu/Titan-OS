import { useEffect, useState } from 'react';
import { Brain, Link2, Plus, RefreshCw, Save, Search, Sparkles, Trash2 } from 'lucide-react';
import type {
  MemoryRelationshipType,
  MemorySearchMode,
  MemoryType,
  MemoryRetention,
} from '@titan/types';
import { Badge, Button, Panel } from '@titan/ui';
import { MemoryGraph } from '../components/memory/MemoryGraph';
import { useMemoryStore } from '../stores/memory-store';

/**
 * MemoryView - the Memory Engine app (016 Phase 8: Create Memory, Link
 * Memory, Search Memory, Knowledge Graph; acceptance: Semantic Search
 * Operational). Library tab: memory rail with keyword / semantic /
 * hybrid search and the detail editor with graph links. Graph tab: the
 * knowledge-graph canvas. Insights tab: the reflection engine output
 * and the decay pass. All writes flow through the memory store ->
 * memory service -> engine -> repositories / vector store (007
 * section 2).
 */

const MEMORY_TYPES: readonly MemoryType[] = [
  'FACT', 'DECISION', 'TASK', 'PROJECT', 'CONVERSATION',
  'DOCUMENT', 'OBSERVATION', 'RELATIONSHIP', 'PREDICTION', 'INSIGHT',
];

const MEMORY_RETENTIONS: readonly MemoryRetention[] = [
  'WORKING', 'SHORT_TERM', 'LONG_TERM', 'SEMANTIC', 'EPISODIC',
];

const RELATIONSHIP_TYPES: readonly MemoryRelationshipType[] = [
  'DEPENDS_ON', 'RELATED_TO', 'CREATED_BY', 'SUPPORTS', 'CONTRADICTS', 'REFERENCES', 'INFLUENCES',
];

const SEARCH_MODES: readonly MemorySearchMode[] = ['SEMANTIC', 'KEYWORD', 'HYBRID', 'GRAPH'];

type Tab = 'library' | 'graph' | 'insights';

export function MemoryView() {
  const memories = useMemoryStore((state) => state.memories);
  const loaded = useMemoryStore((state) => state.loaded);
  const error = useMemoryStore((state) => state.error);
  const activeMemoryId = useMemoryStore((state) => state.activeMemoryId);
  const searchQuery = useMemoryStore((state) => state.searchQuery);
  const searchMode = useMemoryStore((state) => state.searchMode);
  const searchResults = useMemoryStore((state) => state.searchResults);
  const searching = useMemoryStore((state) => state.searching);
  const graph = useMemoryStore((state) => state.graph);
  const insights = useMemoryStore((state) => state.insights);
  const stats = useMemoryStore((state) => state.stats);

  const createMemory = useMemoryStore((state) => state.createMemory);
  const saveMemory = useMemoryStore((state) => state.saveMemory);
  const removeMemory = useMemoryStore((state) => state.removeMemory);
  const searchMemories = useMemoryStore((state) => state.searchMemories);
  const setSearchMode = useMemoryStore((state) => state.setSearchMode);
  const clearSearch = useMemoryStore((state) => state.clearSearch);
  const select = useMemoryStore((state) => state.select);
  const linkMemories = useMemoryStore((state) => state.linkMemories);
  const removeLink = useMemoryStore((state) => state.removeLink);
  const loadGraph = useMemoryStore((state) => state.loadGraph);
  const reflect = useMemoryStore((state) => state.reflect);
  const runDecay = useMemoryStore((state) => state.runDecay);

  const [tab, setTab] = useState<Tab>('library');

  const activeMemory = memories.find((memory) => memory.id === activeMemoryId) ?? null;

  // Detail editor state, re-seeded whenever the selection moves.
  const [title, setTitle] = useState(activeMemory?.title ?? '');
  const [content, setContent] = useState(activeMemory?.content ?? '');
  const [type, setType] = useState<MemoryType>(activeMemory?.type ?? 'OBSERVATION');
  const [retention, setRetention] = useState<MemoryRetention>(activeMemory?.retention ?? 'LONG_TERM');
  const [importance, setImportance] = useState(activeMemory?.importance ?? 50);
  const [pinned, setPinned] = useState(activeMemory?.pinned ?? false);
  const [tags, setTags] = useState(activeMemory?.tags.join(', ') ?? '');
  const [linkTarget, setLinkTarget] = useState('');
  const [linkType, setLinkType] = useState<MemoryRelationshipType>('RELATED_TO');

  useEffect(() => {
    setTitle(activeMemory?.title ?? '');
    setContent(activeMemory?.content ?? '');
    setType(activeMemory?.type ?? 'OBSERVATION');
    setRetention(activeMemory?.retention ?? 'LONG_TERM');
    setImportance(activeMemory?.importance ?? 50);
    setPinned(activeMemory?.pinned ?? false);
    setTags(activeMemory?.tags.join(', ') ?? '');
    setLinkTarget('');
  }, [activeMemory?.id, activeMemory?.title, activeMemory?.content, activeMemory?.type, activeMemory?.retention, activeMemory?.importance, activeMemory?.pinned, activeMemory?.tags]);

  // The graph loads whenever the graph tab opens.
  useEffect(() => {
    if (tab === 'graph' && graph === null) {
      void loadGraph();
    }
  }, [tab, graph, loadGraph]);

  const dirty =
    activeMemory !== null &&
    (title !== activeMemory.title ||
      content !== activeMemory.content ||
      type !== activeMemory.type ||
      retention !== activeMemory.retention ||
      importance !== activeMemory.importance ||
      pinned !== activeMemory.pinned ||
      tags !== activeMemory.tags.join(', '));

  const commitSave = () => {
    if (!activeMemory || !dirty) return;
    const parsedTags = tags
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);
    void saveMemory(activeMemory.id, {
      title: title.trim().length > 0 ? title.trim() : 'Untitled memory',
      content,
      type,
      retention,
      importance,
      pinned,
      tags: parsedTags,
    });
  };

  return (
    <div data-testid="memory-view" className="flex h-full w-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5">
        <Button
          size="sm"
          data-testid="memory-new"
          onClick={() => void createMemory({ title: 'Untitled memory', content: '' })}
        >
          <Plus size={14} /> New memory
        </Button>
        <div className="flex items-center gap-0.5 rounded-md border border-border p-0.5" role="tablist" aria-label="Memory sections">
          {(['library', 'graph', 'insights'] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              data-testid={`memory-tab-${entry}`}
              onClick={() => {
                setTab(entry);
                if (entry === 'graph') void loadGraph();
              }}
              className={`rounded px-2.5 py-1 text-xs capitalize transition-colors ${
                tab === entry
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {entry === 'insights' ? 'Insights' : entry === 'graph' ? 'Knowledge graph' : 'Library'}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Badge variant="outline" data-testid="memory-count">
            {stats ? `${stats.total} memor${stats.total === 1 ? 'y' : 'ies'}` : '…'}
          </Badge>
          <Badge variant={stats && stats.links > 0 ? 'default' : 'secondary'}>
            {stats ? `${stats.links} link${stats.links === 1 ? '' : 's'}` : '…'}
          </Badge>
          <Badge variant="outline" title="Embedding store and model (010 section 16)">
            {stats ? `${stats.vectorBackend} · ${stats.embeddingDimensions}d` : '…'}
          </Badge>
        </div>
      </div>

      {/* Library */}
      {tab === 'library' ? (
        <div className="flex min-h-0 flex-1">
          {/* Rail: search + list */}
          <div className="flex w-80 shrink-0 flex-col border-r border-border">
            <div className="flex items-center gap-1.5 border-b border-border p-2">
              <Search size={13} className="ml-1 shrink-0 text-muted-foreground" />
              <input
                data-testid="memory-search-input"
                type="search"
                value={searchQuery}
                placeholder="Search memories…"
                aria-label="Search memories"
                onChange={(event) => {
                  const next = event.target.value;
                  if (next.trim().length === 0) {
                    clearSearch();
                  } else {
                    void searchMemories(next);
                  }
                }}
                className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
              />
              <select
                data-testid="memory-search-mode"
                value={searchMode}
                aria-label="Search mode"
                onChange={(event) => {
                  const mode = event.target.value as MemorySearchMode;
                  setSearchMode(mode);
                  if (searchQuery.trim().length > 0) {
                    void searchMemories(searchQuery, mode);
                  }
                }}
                className="h-7 shrink-0 rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
              >
                {SEARCH_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode.toLowerCase()}
                  </option>
                ))}
              </select>
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
              {searching ? (
                <p className="p-3 text-xs text-muted-foreground" data-testid="memory-searching">
                  Searching…
                </p>
              ) : searchResults !== null ? (
                searchResults.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground" data-testid="memory-search-empty">
                    No memories match “{searchQuery}”.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-0.5 p-1.5">
                    {searchResults.map((hit) => (
                      <li key={hit.memory.id}>
                        <button
                          type="button"
                          data-testid="memory-search-result"
                          onClick={() => select(hit.memory.id)}
                          className={`w-full rounded-md px-2 py-1.5 text-left transition-colors ${
                            hit.memory.id === activeMemoryId
                              ? 'bg-accent'
                              : 'hover:bg-accent/60'
                          }`}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-medium text-foreground">
                              {hit.memory.title}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                              {(hit.similarity * 100).toFixed(0)}%
                            </span>
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                            <span className="rounded-sm border border-border px-1">{hit.memory.type}</span>
                            <span data-testid="memory-match-kind">{hit.matchedBy.toLowerCase()}</span>
                            {hit.graphDepth > 0 ? <span>+{hit.graphDepth} hop</span> : null}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : loaded && memories.length === 0 ? (
                <p className="p-3 text-xs text-muted-foreground">
                  No memories yet — capture the first one.
                </p>
              ) : (
                <ul className="flex flex-col gap-0.5 p-1.5">
                  {memories.map((memory) => (
                    <li key={memory.id}>
                      <button
                        type="button"
                        data-testid="memory-list-item"
                        onClick={() => select(memory.id)}
                        className={`flex w-full flex-col rounded-md px-2 py-1.5 text-left transition-colors ${
                          memory.id === activeMemoryId ? 'bg-accent' : 'hover:bg-accent/60'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate text-xs font-medium text-foreground">
                          {memory.pinned ? <span className="text-amber-500">●</span> : null}
                          {memory.title}
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                          <span className="rounded-sm border border-border px-1">{memory.type}</span>
                          <span>i{memory.importance} · c{memory.confidence}</span>
                          <span className="truncate">{memory.source}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Detail editor */}
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
            {activeMemory === null ? (
              <div className="flex h-full items-center justify-center">
                <Panel className="max-w-sm p-6 text-center" data-testid="memory-empty-state">
                  <Brain size={28} className="mx-auto text-primary" />
                  <h2 className="mt-2 text-sm font-semibold text-foreground">The memory engine is ready</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Capture facts, decisions and observations; link them into a knowledge graph and
                    recall them with semantic search. Saving notes in the Notepad captures memories
                    automatically.
                  </p>
                  <Button
                    size="sm"
                    className="mt-3"
                    onClick={() => void createMemory({ title: 'Untitled memory', content: '' })}
                  >
                    <Plus size={14} /> Capture memory
                  </Button>
                </Panel>
              </div>
            ) : (
              <div className="flex flex-col gap-3" data-testid="memory-detail">
                <div className="flex items-center gap-2">
                  <input
                    data-testid="memory-title"
                    value={title}
                    aria-label="Memory title"
                    onChange={(event) => setTitle(event.target.value)}
                    className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-sm font-semibold text-foreground outline-none focus:ring-2 focus:ring-ring"
                  />
                  <Button
                    size="sm"
                    data-testid="memory-save"
                    disabled={!dirty}
                    onClick={commitSave}
                  >
                    <Save size={13} /> Save
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="memory-archive"
                    onClick={() => void removeMemory(activeMemory.id)}
                  >
                    <Trash2 size={13} /> Archive
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground" data-testid="memory-summary">
                  {activeMemory.summary || 'No summary yet — save content to derive one.'}
                </p>
                <textarea
                  data-testid="memory-content"
                  value={content}
                  aria-label="Memory content"
                  onChange={(event) => setContent(event.target.value)}
                  onBlur={commitSave}
                  rows={7}
                  className="w-full resize-y rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                />
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  <label className="flex flex-col gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    Category
                    <select
                      data-testid="memory-type"
                      value={type}
                      onChange={(event) => setType(event.target.value as MemoryType)}
                      className="h-8 rounded-md border border-border bg-background px-2 text-xs normal-case text-foreground outline-none focus:ring-2 focus:ring-ring"
                    >
                      {MEMORY_TYPES.map((entry) => (
                        <option key={entry} value={entry}>
                          {entry}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    Retention
                    <select
                      data-testid="memory-retention"
                      value={retention}
                      onChange={(event) => setRetention(event.target.value as MemoryRetention)}
                      className="h-8 rounded-md border border-border bg-background px-2 text-xs normal-case text-foreground outline-none focus:ring-2 focus:ring-ring"
                    >
                      {MEMORY_RETENTIONS.map((entry) => (
                        <option key={entry} value={entry}>
                          {entry}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    Importance · {importance}
                    <input
                      data-testid="memory-importance"
                      type="range"
                      min={0}
                      max={100}
                      value={importance}
                      onChange={(event) => setImportance(Number(event.target.value))}
                      onMouseUp={commitSave}
                      onTouchEnd={commitSave}
                      className="mt-2.5"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      data-testid="memory-pinned"
                      type="checkbox"
                      checked={pinned}
                      onChange={(event) => setPinned(event.target.checked)}
                    />
                    Pinned (never decays)
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground md:col-span-2">
                    Tags (comma separated)
                    <input
                      data-testid="memory-tags"
                      value={tags}
                      onChange={(event) => setTags(event.target.value)}
                      className="h-8 rounded-md border border-border bg-background px-2 text-xs normal-case text-foreground outline-none focus:ring-2 focus:ring-ring"
                    />
                  </label>
                </div>

                {/* Knowledge-graph links (010 section 14) */}
                <div className="rounded-lg border border-border">
                  <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs font-semibold text-foreground">
                    <Link2 size={13} /> Graph links
                  </div>
                  <ul className="flex flex-col gap-1 p-2" data-testid="memory-links">
                    {(graph?.links ?? [])
                      .filter((link) => link.sourceId === activeMemory.id || link.targetId === activeMemory.id)
                      .map((link) => {
                        const otherId = link.sourceId === activeMemory.id ? link.targetId : link.sourceId;
                        const other = (graph?.nodes ?? []).find((node) => node.id === otherId);
                        return (
                          <li key={link.id} className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            <span className="rounded-sm border border-border px-1 font-mono text-[9px]">
                              {link.type}
                            </span>
                            <span className="truncate text-foreground">{other?.title ?? otherId}</span>
                            <span>· s{link.strength}</span>
                            <button
                              type="button"
                              aria-label={`Remove link to ${other?.title ?? otherId}`}
                              className="ml-auto text-muted-foreground transition-colors hover:text-destructive"
                              onClick={() => void removeLink(link.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                  <div className="flex items-center gap-1.5 border-t border-border p-2">
                    <select
                      data-testid="memory-link-target"
                      value={linkTarget}
                      aria-label="Link target"
                      onChange={(event) => setLinkTarget(event.target.value)}
                      className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                    >
                      <option value="">Link to memory…</option>
                      {memories
                        .filter((memory) => memory.id !== activeMemory.id)
                        .map((memory) => (
                          <option key={memory.id} value={memory.id}>
                            {memory.title}
                          </option>
                        ))}
                    </select>
                    <select
                      data-testid="memory-link-type"
                      value={linkType}
                      aria-label="Relationship type"
                      onChange={(event) => setLinkType(event.target.value as MemoryRelationshipType)}
                      className="h-7 shrink-0 rounded-md border border-border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                    >
                      {RELATIONSHIP_TYPES.map((entry) => (
                        <option key={entry} value={entry}>
                          {entry}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      data-testid="memory-add-link"
                      disabled={linkTarget.length === 0}
                      onClick={async () => {
                        await linkMemories(activeMemory.id, linkTarget, linkType);
                        setLinkTarget('');
                      }}
                    >
                      Link
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Knowledge graph */}
      {tab === 'graph' ? (
        <div className="min-h-0 flex-1 bg-muted/40 p-3">
          <div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
              <span>Knowledge graph — nodes by category, edges typed, CONTRADICTS dashed</span>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={() => void loadGraph()}
                aria-label="Refresh graph"
              >
                <RefreshCw size={13} />
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              {graph ? (
                <MemoryGraph
                  graph={graph}
                  activeMemoryId={activeMemoryId}
                  onSelect={(id) => {
                    select(id);
                    setTab('library');
                  }}
                />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  Loading the graph…
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Insights */}
      {tab === 'insights' ? (
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto bg-muted/40 p-4">
          <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <Panel className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles size={15} className="text-primary" />
                <h2 className="text-sm font-semibold text-foreground">Reflection engine</h2>
                <span className="text-[11px] text-muted-foreground">
                  (010 sections 22-24: patterns, hubs, contradictions, recommendations)
                </span>
                <div className="ml-auto flex gap-2">
                  <Button size="sm" data-testid="memory-reflect" onClick={() => void reflect()}>
                    Reflect
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="memory-decay"
                    onClick={() => void runDecay()}
                  >
                    Run decay pass
                  </Button>
                </div>
              </div>
              {insights.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Run a reflection pass over the memory store and the knowledge graph to surface
                  patterns, contradictions and linking recommendations.
                </p>
              ) : (
                <ul className="mt-3 flex flex-col gap-2">
                  {insights.map((insight) => (
                    <li
                      key={insight.id}
                      data-testid="memory-insight"
                      className="rounded-md border border-border bg-background p-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant={insight.kind === 'CONTRADICTION' ? 'destructive' : 'secondary'}>
                          {insight.kind}
                        </Badge>
                        <span className="truncate text-xs font-medium text-foreground">
                          {insight.title}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                        {insight.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            {stats ? (
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                <StatCard label="Memories" value={String(stats.total)} />
                <StatCard label="Archived" value={String(stats.archived)} />
                <StatCard label="Graph links" value={String(stats.links)} />
                <StatCard label="Insights" value={String(stats.insights)} />
                <StatCard label="Vector store" value={stats.vectorBackend} />
                <StatCard label="Embedding model" value={stats.embeddingModel} />
                <StatCard label="Dimensions" value={String(stats.embeddingDimensions)} />
                <StatCard
                  label="Last decay"
                  value={stats.lastDecayAt === null ? 'never' : new Date(stats.lastDecayAt).toLocaleTimeString()}
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <p
          className="shrink-0 border-t border-destructive/30 bg-destructive/5 px-4 py-1 text-[10px] text-destructive"
          data-testid="memory-error"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-card p-2.5" data-testid="memory-stat">
      <p className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate font-mono text-xs text-foreground">{value}</p>
    </div>
  );
}
