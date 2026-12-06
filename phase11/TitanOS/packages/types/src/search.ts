/** Domains searchable through the global search engine (002 section 14). */
export type SearchDomain =
  | 'apps'
  | 'commands'
  | 'workspaces'
  | 'notes'
  | 'tasks'
  | 'projects'
  | 'memory'
  | 'agents'
  | 'plugins'
  | 'dashboards'
  | 'marketplace'
  | 'logs';

/** A single search result returned by a provider. */
export interface SearchResultItem {
  readonly id: string;
  readonly domain: SearchDomain;
  readonly title: string;
  readonly subtitle: string;
  readonly icon: string;
  /** Higher scores rank first; providers emit raw relevance, the engine rescores. */
  readonly relevance: number;
  readonly usageCount: number;
  readonly lastUsedAt: number | null;
  readonly action: () => void;
}

/** Query submitted to the search engine. */
export interface SearchQuery {
  readonly text: string;
  readonly domains: readonly SearchDomain[] | null;
  readonly limit: number;
}

/** Provider contract plugged into the search engine (008 section 20). */
export interface SearchProvider {
  readonly id: string;
  readonly domain: SearchDomain;
  search(text: string, limit: number): readonly SearchResultItem[];
}
