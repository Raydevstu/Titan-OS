import { describe, expect, it, vi } from 'vitest';
import type { SearchProvider, SearchResultItem } from '@titan/types';
import { SearchEngine } from './engine';

function item(id: string, title: string, domain: 'apps' | 'commands' = 'apps'): SearchResultItem {
  return {
    id,
    domain,
    title,
    subtitle: `${domain} result`,
    icon: 'circle',
    relevance: 5,
    usageCount: 0,
    lastUsedAt: null,
    action: vi.fn(),
  };
}

function provider(id: string, domain: 'apps' | 'commands', items: SearchResultItem[]): SearchProvider {
  return {
    id,
    domain,
    search: (text) => (text ? items.filter((entry) => entry.title.toLowerCase().includes(text)) : items),
  };
}

describe('SearchEngine', () => {
  it('collects from multiple providers and deduplicates by domain:id', () => {
    const engine = new SearchEngine();
    const welcome = item('welcome', 'Welcome');
    engine.registerProvider(provider('apps-1', 'apps', [welcome, item('settings', 'Settings')]));
    engine.registerProvider(provider('apps-2', 'apps', [welcome]));
    engine.registerProvider(provider('cmds', 'commands', [item('toggle-sidebar', 'Toggle Sidebar', 'commands')]));

    const results = engine.search({ text: '', domains: null, limit: 20 });
    expect(results).toHaveLength(3);
    expect(engine.providerCount()).toBe(3);
  });

  it('ranks prefix matches above substring matches', () => {
    const engine = new SearchEngine();
    engine.registerProvider(
      provider('apps', 'apps', [item('welcome', 'Welcome'), item('welcome-2', 'Another Welcome Thing')]),
    );
    const results = engine.search({ text: 'wel', domains: null, limit: 10 });
    expect(results[0]?.title).toBe('Welcome');
  });

  it('boosts used results', () => {
    const engine = new SearchEngine();
    engine.registerProvider(
      provider('apps', 'apps', [item('welcome', 'Welcome'), item('welcome-alt', 'Welcome Alternative')]),
    );
    engine.recordUsage('apps:welcome-alt');
    const results = engine.search({ text: 'welcome', domains: null, limit: 10 });
    expect(results[0]?.title).toBe('Welcome Alternative');
    expect(engine.usageOf('apps:welcome-alt').count).toBe(1);
  });

  it('filters by domain', () => {
    const engine = new SearchEngine();
    engine.registerProvider(provider('apps', 'apps', [item('welcome', 'Welcome')]));
    engine.registerProvider(
      provider('cmds', 'commands', [item('toggle-sidebar', 'Toggle Sidebar', 'commands')]),
    );
    const results = engine.search({ text: '', domains: ['commands'], limit: 10 });
    expect(results.map((entry) => entry.domain)).toEqual(['commands']);
  });

  it('rejects duplicate provider ids', () => {
    const engine = new SearchEngine();
    engine.registerProvider(provider('dup', 'apps', []));
    expect(() => engine.registerProvider(provider('dup', 'apps', []))).toThrow(/already registered/);
    engine.unregisterProvider('dup');
    expect(engine.providerCount()).toBe(0);
  });
});
