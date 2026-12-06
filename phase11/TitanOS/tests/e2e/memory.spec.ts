import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 8 memory engine E2E (016-MVP-Implementation-Roadmap acceptance:
 * "Semantic Search Operational"; gate: "Memory Recall Demonstration"):
 * the Memory app captures memories through the real engine (feature-hash
 * embeddings persisted on the SQLite rows), recalls them with semantic
 * search across full page reloads, links them into the knowledge graph
 * and reflects the graph into insights.
 */

async function shellReady(page: Page): Promise<void> {
  await expect(page.getByRole('banner')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Web runtime · ready/)).toBeVisible({ timeout: 15_000 });
}

async function openApp(page: Page, label: string, testId: string): Promise<void> {
  await shellReady(page);
  const existingTab = page.getByRole('tab', { name: new RegExp(`^${label}`) }).first();
  if (await existingTab.isVisible()) {
    await existingTab.click();
  } else {
    await page
      .getByRole('complementary', { name: 'Primary navigation' })
      .locator('nav')
      .getByRole('button', { name: label })
      .first()
      .click();
  }
  await expect(page.getByTestId(testId).first()).toBeVisible({ timeout: 15_000 });
}

/**
 * The browser driver persists the SQLite image to IndexedDB
 * asynchronously after every committed write (007 persistence layer);
 * reload-racing assertions settle that flush window first.
 */
async function settlePersistence(page: Page): Promise<void> {
  await page.waitForTimeout(600);
}

test.describe('TitanOS Memory Engine (capture · semantic search · graph · insights)', () => {
  test('captures memories and recalls them semantically across a reload (Memory Recall Demonstration)', async ({
    page,
  }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Memory', 'memory-view');

    // Capture the first memory through the detail editor.
    await page.getByTestId('memory-new').click();
    await expect(page.getByTestId('memory-list-item')).toHaveCount(1, { timeout: 10_000 });
    await page.getByTestId('memory-title').fill('Aurora launch timeline');
    await page
      .getByTestId('memory-content')
      .fill('The Aurora project launch timeline runs through March with the benchmark gate.');
    await page.getByTestId('memory-type').selectOption('PROJECT');
    await page.getByTestId('memory-save').click();

    // A second, unrelated memory to prove ranking discriminates.
    await page.getByTestId('memory-new').click();
    await page.getByTestId('memory-title').fill('Pasta recipe');
    await page.getByTestId('memory-content').fill('Cooking pasta with tomato sauce and basil tonight.');
    await page.getByTestId('memory-save').click();
    await expect(page.getByTestId('memory-list-item')).toHaveCount(2, { timeout: 10_000 });
    await settlePersistence(page);

    // Full reload: both memories restore from SQLite.
    await page.reload();
    await openApp(page, 'Memory', 'memory-view');
    await expect(page.getByTestId('memory-list-item')).toHaveCount(2, { timeout: 10_000 });

    // Semantic search (016 acceptance): a differently worded query about
    // the aurora project plan recalls the timeline memory first.
    await page.getByTestId('memory-search-input').fill('aurora project launch');
    await expect(page.getByTestId('memory-search-result').first()).toContainText(
      'Aurora launch timeline',
      { timeout: 10_000 },
    );
    await expect(page.getByTestId('memory-search-result').first()).toContainText('semantic');

    // Keyword mode reaches the same memory through FTS5.
    await page.getByTestId('memory-search-mode').selectOption('KEYWORD');
    await page.getByTestId('memory-search-input').fill('basil');
    await expect(page.getByTestId('memory-search-result').first()).toContainText('Pasta recipe', {
      timeout: 10_000,
    });
  }, 90_000);

  test('links memories into the knowledge graph and reflects them into insights', async ({ page }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Memory', 'memory-view');

    // Two memories, linked from the detail panel.
    await page.getByTestId('memory-new').click();
    await page.getByTestId('memory-title').fill('Qdrant deployment');
    await page.getByTestId('memory-content').fill('Qdrant runs as the vector store sidecar.');
    await page.getByTestId('memory-save').click();

    await page.getByTestId('memory-new').click();
    await page.getByTestId('memory-title').fill('Benchmarks');
    await page.getByTestId('memory-content').fill('The benchmark suite gates every release.');
    await page.getByTestId('memory-save').click();
    await expect(page.getByTestId('memory-list-item')).toHaveCount(2, { timeout: 10_000 });

    // Select the Qdrant memory and link it to the benchmarks memory
    // (CONTRADICTS keeps the edge typed while guaranteeing the
    // reflection engine a contradiction to surface, 010 section 24).
    await page
      .getByTestId('memory-list-item')
      .filter({ hasText: 'Qdrant deployment' })
      .first()
      .click();
    await page.getByTestId('memory-link-target').selectOption({ index: 1 });
    await page.getByTestId('memory-link-type').selectOption('CONTRADICTS');
    await page.getByTestId('memory-add-link').click();
    await expect(page.getByTestId('memory-links').locator('li')).toHaveCount(1, {
      timeout: 10_000,
    });

    // The knowledge graph renders both nodes and the typed edge.
    await page.getByTestId('memory-tab-graph').click();
    await expect(page.getByTestId('memory-graph')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('memory-graph-edge')).toHaveCount(1);
    await expect(page.getByTestId('memory-graph').locator('g')).toHaveCount(2 + 1);

    // Graph search reaches the linked neighbor through the edge.
    await page.getByTestId('memory-tab-library').click();
    await page.getByTestId('memory-search-mode').selectOption('GRAPH');
    await page.getByTestId('memory-search-input').fill('vector store sidecar');
    await expect(page.getByTestId('memory-search-result')).toHaveCount(2, { timeout: 10_000 });

    // Reflection surfaces the contradiction as an insight.
    await page.getByTestId('memory-tab-insights').click();
    await page.getByTestId('memory-reflect').click();
    await expect(page.getByTestId('memory-insight').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('memory-insight').first()).toContainText(/contradicts/i);
  }, 90_000);
});
