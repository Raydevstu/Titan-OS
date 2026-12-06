import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Phase 8 delivery screenshots: boot the dev server externally, then
 * capture the Memory app — the library with semantic search results
 * and the knowledge graph with typed edges + the reflection insights.
 */
const OUT = '/home/z/my-project/download/titanos-screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://localhost:5173/');

// Wait for the shell to be ready.
await page.getByRole('banner').waitFor({ timeout: 15_000 });
await page.getByText(/Web runtime · ready/).waitFor({ timeout: 15_000 });

async function openApp(label, testId) {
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
  await page.getByTestId(testId).first().waitFor({ timeout: 15_000 });
}

async function capture(title, content, type, importance) {
  await page.getByTestId('memory-new').click();
  await page.getByTestId('memory-title').fill(title);
  await page.getByTestId('memory-content').fill(content);
  await page.getByTestId('memory-type').selectOption(type);
  if (importance !== undefined) {
    await page.getByTestId('memory-importance').evaluate((element, value) => {
      const input = element;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, String(importance));
  }
  await page.getByTestId('memory-save').click();
  await page.waitForTimeout(300);
}

// --- Memory library: memories captured + semantic search + graph link.
await openApp('Memory', 'memory-view');

await capture('Aurora launch timeline', 'The Aurora project launch timeline runs through March with the benchmark gate.', 'PROJECT', 80);
await capture('Qdrant sidecar deployment', 'Qdrant serves the embedding collection as the desktop sidecar.', 'DECISION', 70);
await capture('Pasta recipe', 'Cooking pasta with tomato sauce and basil tonight.', 'OBSERVATION');
await capture('Loopback security', 'Loopback binding keeps the sidecar port unreachable remotely.', 'FACT', 40);

// Link the deployment decision to the loopback fact.
await page
  .getByTestId('memory-list-item')
  .filter({ hasText: 'Qdrant sidecar deployment' })
  .first()
  .click();
await page.getByTestId('memory-link-target').selectOption({ label: 'Loopback security' });
await page.getByTestId('memory-link-type').selectOption('SUPPORTS');
await page.getByTestId('memory-add-link').click();
await page.waitForTimeout(400);

// Semantic search: a differently worded query recalls the right memory.
await page.getByTestId('memory-search-input').fill('aurora project launch');
await page.getByTestId('memory-search-result').first().waitFor({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/16-memory-semantic-search.png` });

// --- Knowledge graph: typed edges, category palette, hub growth.
await page.getByTestId('memory-tab-graph').click();
await page.getByTestId('memory-graph').waitFor({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/17-memory-knowledge-graph.png` });

await browser.close();
console.log('Phase 8 screenshots captured.');
