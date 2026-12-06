import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 10 agent system E2E (016-MVP-Implementation-Roadmap
 * acceptance: "Agent Delegation Works"): the Agents app delegates a
 * research goal through the Task Router, the runtime streams its
 * PLAN / ACT / OBSERVE / REPORT phases into the live console, the
 * artifact persists with the run, a Builder delegation creates a
 * real task in the Projects app, and the run history survives a full
 * page reload (Phase 10 repository -> SQLite image in IndexedDB).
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

test.describe('TitanOS Agents (registry · delegation · run console · history)', () => {
  test('seeds the registry with the four initial agents', async ({ page }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Agents', 'agents-view');

    await page.getByTestId('agent-tab-roster').click();
    await expect(page.getByTestId('agent-card')).toHaveCount(4, { timeout: 15_000 });
    await expect(page.getByText('Research Agent')).toBeVisible();
    await expect(page.getByText('Builder Agent')).toBeVisible();
    await expect(page.getByText('Memory Agent')).toBeVisible();
    await expect(page.getByText('Monitoring Agent')).toBeVisible();
    await expect(page.getByTestId('agent-stats').first()).toContainText(/active/);
  });

  test('delegates a research goal and streams the run console (Agent Delegation Works)', async ({ page }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Agents', 'agents-view');

    // Delegate a research goal; the Task Router picks the Research agent.
    await page.getByTestId('agent-objective').fill('Research the Aurora launch timeline');
    await page.getByTestId('agent-delegate').click();

    // The console streams every phase, then the run lands SUCCEEDED
    // with a research summary artifact.
    await expect(page.getByTestId('agent-run-status')).toHaveText('SUCCEEDED', { timeout: 20_000 });
    await expect(page.getByTestId('agent-step')).toHaveCount(6, { timeout: 10_000 });
    await expect(page.getByTestId('agent-step-title').first()).toHaveText('Decompose the objective');
    await expect(page.getByTestId('agent-artifact')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByTestId('agent-run-result')).toContainText('Research complete');

    // The run history lists the delegation.
    await page.getByTestId('agent-tab-runs').click();
    await expect(page.getByTestId('agent-run')).toHaveCount(1, { timeout: 10_000 });
  });

  test('a builder delegation creates a real task in the Projects app', async ({ page }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });

    // Delegate a build goal through the Agents app.
    await openApp(page, 'Agents', 'agents-view');
    await page.getByTestId('agent-objective').fill('Create a task for the API bug');
    await page.getByTestId('agent-priority').selectOption('HIGH');
    await page.getByTestId('agent-delegate').click();
    await expect(page.getByTestId('agent-run-status')).toHaveText('SUCCEEDED', { timeout: 20_000 });
    await expect(page.getByTestId('agent-run-result')).toContainText('READY');

    // The Projects app shows the real project + READY task the agent
    // created (the Builder agent's actions went through the project
    // engine, not a simulation).
    await openApp(page, 'Projects', 'project-view');
    const projectView = page.getByTestId('project-view');
    await expect(
      projectView.getByTestId('project-item').filter({ hasText: 'Agent Workspace' }).first(),
    ).toBeVisible({ timeout: 10_000 });
    await projectView.getByTestId('project-tab-board').click();
    await expect(
      projectView.getByText('Create a task for the API bug').first(),
    ).toBeVisible({ timeout: 10_000 });
  });

  test('the run history persists across a full reload', async ({ page }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Agents', 'agents-view');

    await page.getByTestId('agent-objective').fill('Research the deployment pipeline');
    await page.getByTestId('agent-delegate').click();
    await expect(page.getByTestId('agent-run-status')).toHaveText('SUCCEEDED', { timeout: 20_000 });

    // The browser driver persists the SQLite image asynchronously
    // after every committed write; settle that flush window first.
    await page.waitForTimeout(600);

    await page.reload();
    await openApp(page, 'Agents', 'agents-view');
    await page.getByTestId('agent-tab-runs').click();
    await expect(page.getByTestId('agent-run').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Research the deployment pipeline').first()).toBeVisible();

    // The persisted steps restore with the run detail.
    await page.getByTestId('agent-run').first().click();
    await expect(page.getByTestId('agent-step').first()).toBeVisible({ timeout: 10_000 });
  });

  test('disabling an agent blocks delegation of its capability', async ({ page }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Agents', 'agents-view');

    await page.getByTestId('agent-tab-roster').click();
    const researchCard = page
      .getByTestId('agent-card')
      .filter({ hasText: 'Research Agent' })
      .first();
    await researchCard.getByTestId('agent-toggle').click();
    await expect(researchCard.getByTestId('agent-status')).toHaveText('DISABLED', {
      timeout: 10_000,
    });

    await page.getByTestId('agent-tab-delegate').click();
    await page.getByTestId('agent-objective').fill('Research the timeline');
    await page.getByTestId('agent-delegate').click();
    await expect(page.getByTestId('agent-error')).toContainText(
      'no enabled agent provides the RESEARCH capability',
      { timeout: 10_000 },
    );

    // Re-enable for later sessions.
    await page.getByTestId('agent-tab-roster').click();
    await researchCard.getByTestId('agent-toggle').click();
    await expect(researchCard.getByTestId('agent-status')).toHaveText('AVAILABLE', {
      timeout: 10_000,
    });
  });
});
