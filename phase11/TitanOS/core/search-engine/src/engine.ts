import type { SearchDomain, SearchProvider, SearchQuery, SearchResultItem } from '@titan/types';

/**
 * SearchEngine - global search pipeline (002 section 14 / 008 section 20):
 * input -> provider chain -> ranked results. Ranking blends relevance with
 * recency and usage frequency, matching the spec's ranking rules.
 */
export class SearchEngine {
  private readonly providers = new Map<SearchDomain, SearchProvider[]>();
  private readonly usage = new Map<string, { count: number; lastUsedAt: number }>();

  registerProvider(provider: SearchProvider): void {
    const existing = this.providers.get(provider.domain) ?? [];
    if (existing.some((entry) => entry.id === provider.id)) {
      throw new Error(`Search provider already registered: ${provider.id}`);
    }
    this.providers.set(provider.domain, [...existing, provider]);
  }

  unregisterProvider(providerId: string): void {
    for (const [domain, list] of this.providers) {
      const filtered = list.filter((entry) => entry.id !== providerId);
      if (filtered.length === 0) this.providers.delete(domain);
      else this.providers.set(domain, filtered);
    }
  }

  providerCount(): number {
    return [...this.providers.values()].reduce((sum, list) => sum + list.length, 0);
  }

  /** Query the provider chain and merge ranked, deduplicated results. */
  search(query: SearchQuery): readonly SearchResultItem[] {
    const text = query.text.trim().toLowerCase();
    const domains = query.domains ?? [...this.providers.keys()];
    const collected: SearchResultItem[] = [];
    const seen = new Set<string>();

    for (const domain of domains) {
      for (const provider of this.providers.get(domain) ?? []) {
        for (const item of provider.search(text, query.limit)) {
          const key = `${item.domain}:${item.id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          collected.push(item);
        }
      }
    }

    if (text.length === 0) {
      return [...collected]
        .sort((a, b) => this.usageScore(b) - this.usageScore(a))
        .slice(0, query.limit);
    }

    return collected
      .map((item) => ({ item, score: this.score(item, text) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
      .slice(0, query.limit)
      .map((entry) => entry.item);
  }

  /** Record result usage (called when the user activates a result). */
  recordUsage(resultId: string): void {
    const record = this.usage.get(resultId) ?? { count: 0, lastUsedAt: 0 };
    this.usage.set(resultId, { count: record.count + 1, lastUsedAt: Date.now() });
  }

  usageOf(resultId: string): { count: number; lastUsedAt: number } {
    return this.usage.get(resultId) ?? { count: 0, lastUsedAt: 0 };
  }

  private score(item: SearchResultItem, text: string): number {
    const title = item.title.toLowerCase();
    const subtitle = item.subtitle.toLowerCase();
    let score = 0;
    if (title.startsWith(text)) score = 100;
    else if (title.includes(text)) score = 75;
    else if (subtitle.includes(text)) score = 55;
    else if (isSubsequence(text, title)) score = 30;
    if (score === 0) return 0;
    // relevance from provider + usage + recency bonuses (002 section 14)
    const usage = this.usageOf(`${item.domain}:${item.id}`);
    const usageBonus = Math.min(15, usage.count * 3);
    const recencyBonus = usage.lastUsedAt > 0 ? (Date.now() - usage.lastUsedAt < 600_000 ? 10 : 3) : 0;
    return score + item.relevance * 0.2 + usageBonus + recencyBonus;
  }

  private usageScore(item: SearchResultItem): number {
    const usage = this.usageOf(`${item.domain}:${item.id}`);
    return usage.count;
  }
}

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0;
  for (const char of haystack) {
    if (char === needle[index]) index += 1;
    if (index === needle.length) return true;
  }
  return false;
}
