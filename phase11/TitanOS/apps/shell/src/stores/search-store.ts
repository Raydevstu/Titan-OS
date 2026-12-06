import { create } from 'zustand';
import type { SearchDomain, SearchResultItem } from '@titan/types';
import { searchService } from '../services/search-service';

export interface SearchState {
  query: string;
  results: readonly SearchResultItem[];
  domains: readonly SearchDomain[] | null;
  setQuery: (query: string) => void;
  toggleDomain: (domain: SearchDomain) => void;
  activate: (result: SearchResultItem) => void;
}

/**
 * searchStore - global search reactive state (008 section 7).
 * Queries run through the search service provider chain; activating a
 * result records usage so ranking adapts (002 section 14).
 */
export const useSearchStore = create<SearchState>()((set, get) => ({
  query: '',
  results: [],
  domains: null,
  setQuery: (query) => {
    set({ query });
    set({ results: searchService.search(query, get().domains) });
  },
  toggleDomain: (domain) => {
    const current = get().domains;
    const next = current
      ? current.includes(domain)
        ? current.filter((entry) => entry !== domain)
        : [...current, domain]
      : [domain];
    set({ domains: next.length > 0 ? next : null, results: searchService.search(get().query, next.length > 0 ? next : null) });
  },
  activate: (result) => {
    searchService.recordUsage(result);
    result.action();
  },
}));
