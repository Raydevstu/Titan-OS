import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Phase 7 delivery screenshots: boot the dev server externally, then
 * capture the Notepad (Monaco editor with a note, autosave status and
 * FTS5 search) and the Sticky Notes board (colour palette, pin,
 * geometry).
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

async function editorReady() {
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="notepad-monaco-editor"]')?.getAttribute('data-editor-state') ===
      'ready',
    null,
    { timeout: 30_000 },
  );
}

async function waitForSave() {
  await page
    .getByTestId('notepad-save-status')
    .filter({ hasText: 'All changes saved' })
    .waitFor({ timeout: 10_000 });
}

// --- Notepad: a note edited in Monaco with autosave + version status.
await openApp('Notepad', 'notepad-view');
await page.getByTestId('notepad-new-note').click();
await page.getByTestId('notepad-title').fill('Launch checklist');
await editorReady();
await page.getByTestId('notepad-monaco-editor').click();
await page.keyboard.type(
  '# Phase 7 launch\n\n- [x] Monaco editor boots\n- [x] Autosave persists notes\n- [x] FTS5 search finds content',
);
await page.getByTestId('notepad-format').selectOption('MD');
await waitForSave();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/13-notepad-monaco.png` });

// The search rail driven by FTS5.
await page.getByTestId('notepad-new-note').click();
await page.getByTestId('notepad-title').fill('Reading list');
await editorReady();
await page.getByTestId('notepad-monaco-editor').click();
await page.keyboard.type('the giraffe keeps a list of pineapples');
await waitForSave();
await page.getByTestId('notepad-search').fill('pineapples');
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/14-notepad-search.png` });

// --- Sticky Notes: the board with colour + pin + geometry.
await openApp('Sticky Notes', 'sticky-notes-view');

async function newestCardId(excludeIds = []) {
  // Stable per-card identity: the sticky id survives title commits.
  const ids = await page.getByTestId('sticky-card').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-sticky-id')),
  );
  return ids.find((id) => id !== null && !excludeIds.includes(id));
}

await page.getByTestId('sticky-new-blue').click();
const firstId = await newestCardId();
const first = page.locator(`[data-sticky-id="${firstId}"]`);
await first.getByTestId('sticky-card-title').fill('Ship review');
await first.getByTestId('sticky-card-title').press('Enter');
await first.getByTestId('sticky-card-content').fill('demo the Notepad autosave at 10:00\npin the colour palette ticket');
await first.getByTestId('sticky-pin').click();
await first.getByTestId('sticky-color-green').click();
await page.waitForTimeout(400);

await page.getByTestId('sticky-new').click();
const secondId = await newestCardId([firstId]);
const second = page.locator(`[data-sticky-id="${secondId}"]`);
await second.getByTestId('sticky-card-title').fill('Follow-ups');
await second.getByTestId('sticky-card-title').press('Enter');
await second.getByTestId('sticky-card-content').fill('export the phase report');
await second.getByTestId('sticky-color-orange').click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/15-sticky-notes-board.png` });

await browser.close();
console.log('Phase 7 screenshots captured.');
