import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Phase 10 delivery screenshots: boot the dev server externally, then
 * capture the Agents app — the registry roster, a live delegation
 * (run console with PLAN / ACT / OBSERVE / REPORT steps + artifact)
 * and the persisted run history.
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

/** Poll until a test-id element's text equals the value. */
async function waitText(testId, value, timeout = 25_000) {
  await page.waitForFunction(
    ([id, text]) => document.querySelector(`[data-testid="${id}"]`)?.textContent === text,
    [testId, value],
    { timeout, polling: 100 },
  );
}

// --- Roster: the Agent Registry with the four initial agents.
await openApp('Agents', 'agents-view');
await page.getByTestId('agent-tab-roster').click();
await page.getByTestId('agent-card').first().waitFor({ timeout: 15_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/20-agents-roster.png` });

// --- Delegation: a research goal streaming through the run console.
await page.getByTestId('agent-tab-delegate').click();
await page.getByTestId('agent-objective').fill('Research the Aurora launch timeline');
await page.getByTestId('agent-priority').selectOption('HIGH');
await page.getByTestId('agent-delegate').click();
await waitText('agent-run-status', 'SUCCEEDED');
await page.getByTestId('agent-step').first().waitFor({ timeout: 10_000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/21-agent-delegation-run.png` });

// --- Builder delegation: an agent-created task, ready on the board.
await page.getByTestId('agent-objective').fill('Create a task for the launch checklist');
await page.getByTestId('agent-delegate').click();
await waitText('agent-run-status', 'SUCCEEDED');
await page.waitForTimeout(300);

// --- Run history: both delegations persisted with their outcomes.
await page.getByTestId('agent-tab-runs').click();
await page.getByTestId('agent-run').first().waitFor({ timeout: 10_000 });
await page.getByTestId('agent-run').first().click();
await page.getByTestId('agent-step').first().waitFor({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/22-agents-run-history.png` });

await browser.close();
console.log('Phase 10 screenshots captured.');
