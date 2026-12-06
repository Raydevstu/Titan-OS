import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft } from 'lucide-react';
import { Kbd, Modal } from '@titan/ui';
import type { SearchDomain, SearchResultItem } from '@titan/types';
import { useLayoutStore } from '../../stores/layout-store';
import { useSearchStore } from '../../stores/search-store';
import { searchService } from '../../services/search-service';

const DOMAIN_FILTERS: ReadonlyArray<{ id: SearchDomain | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'apps', label: 'Apps' },
  { id: 'commands', label: 'Commands' },
  { id: 'workspaces', label: 'Workspaces' },
];

/**
 * GlobalSearch - CTRL+K search across apps, commands and workspaces
 * (002 section 14 / 008 section 20). Results are ranked by relevance,
 * recency and usage; queries publish SEARCH_STARTED.
 */
export function GlobalSearch() {
  const open = useLayoutStore((state) => state.globalSearchOpen);
  const setOpen = useLayoutStore((state) => state.setGlobalSearchOpen);
  const { query, results, domains, setQuery, toggleDomain, activate } = useSearchStore();
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    inputRef.current?.focus();
  }, [open, setQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, domains]);

  function run(index: number): void {
    const result = results[index];
    if (!result) return;
    searchService.recordUsage(result);
    activate(result);
    setOpen(false);
  }

  const grouped = useMemo(() => groupByDomain(results), [results]);

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Global Search"
      description="Search apps, commands and workspaces"
      className="top-[12%] max-w-xl -translate-y-0"
      contentClassName="p-0"
    >
      <div className="border-b border-border px-3 py-2.5">
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActiveIndex((current) => Math.min(current + 1, results.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((current) => Math.max(current - 1, 0));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              run(activeIndex);
            }
          }}
          placeholder="Search everything…"
          aria-label="Global search input"
          className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>

      <div className="flex items-center gap-1.5 border-b border-border px-3 py-2">
        {DOMAIN_FILTERS.map((filter) => {
          const selected = filter.id === 'all' ? (domains?.length ?? 0) === 0 : domains?.includes(filter.id) === true;
          return (
            <button
              key={filter.id}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (filter.id === 'all') {
                  useSearchStore.setState({ domains: null });
                  useSearchStore.getState().setQuery(query);
                } else {
                  toggleDomain(filter.id);
                }
              }}
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition-colors ${
                selected
                  ? 'border-primary/60 bg-primary/10 text-foreground'
                  : 'border-border text-muted-foreground hover:bg-accent'
              }`}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      <div className="scrollbar-thin max-h-80 overflow-y-auto p-1.5">
        {results.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            No results for “{query}”.
          </p>
        ) : (
          grouped.map((group) => (
            <div key={group.domain} className="mb-1.5">
              <p className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {group.domain}
              </p>
              <ul role="listbox" aria-label={`${group.domain} results`}>
                {group.items.map((item) => {
                  const index = results.indexOf(item);
                  return (
                    <li key={`${item.domain}:${item.id}`}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={index === activeIndex}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => run(index)}
                        className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-xs ${
                          index === activeIndex ? 'bg-accent text-accent-foreground' : 'text-foreground/85'
                        }`}
                      >
                        <span className="truncate font-medium">{item.title}</span>
                        <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{item.subtitle}</span>
                        {index === activeIndex ? (
                          <CornerDownLeft size={12} className="shrink-0 text-muted-foreground" />
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
        <Kbd>↑</Kbd>
        <Kbd>↓</Kbd> navigate <Kbd>Enter</Kbd> open <Kbd>Esc</Kbd> close
        <span className="ml-auto">{results.length} results</span>
      </div>
    </Modal>
  );
}

function groupByDomain(results: readonly SearchResultItem[]): Array<{ domain: string; items: SearchResultItem[] }> {
  const groups = new Map<string, SearchResultItem[]>();
  for (const item of results) {
    const list = groups.get(item.domain) ?? [];
    list.push(item);
    groups.set(item.domain, list);
  }
  return [...groups.entries()].map(([domain, items]) => ({ domain, items }));
}
