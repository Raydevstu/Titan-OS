import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 9 project engine E2E (016-MVP-Implementation-Roadmap
 * acceptance: "Project Lifecycle Operational"): the Projects app
 * creates a project, works tasks through the Kanban workflow, links
 * dependencies, reaches a milestone, runs a sprint and reads the
 * roadmap + intelligence views - everything persisted through the
 * Phase 9 repositories (SQLite image in IndexedDB) across a full
 * page reload.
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

/** Let the asynchronous SQLite image flush land before a reload. */
async function settlePersistence(page: Page): Promise<void> {
  await page.waitForTimeout(600);
}

test.describe('TitanOS Projects (lifecycle · Kanban · dependencies · roadmap)', () => {
  test('runs the full project lifecycle and persists across a reload (Project Lifecycle Operational)', async ({
    page,
  }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Projects', 'project-view');

    // ---- Create the project through the toolbar.
    await page.getByTestId('project-new').click();
    await expect(page.getByTestId('project-item')).toHaveCount(1, { timeout: 10_000 });

    // Name it through the detail editor and save.
    await page.getByTestId('project-name').fill('Aurora launch');
    await page.getByTestId('project-status').selectOption('ACTIVE');
    await page.getByTestId('project-save').click();
    await expect(page.getByRole('tab', { name: /^Projects/ })).toBeVisible();
    await expect(page.getByTestId('project-item').first()).toContainText('Aurora launch', {
      timeout: 10_000,
    });

    // ---- A milestone (012 section 16) and a sprint (section 18).
    await page.getByTestId('milestone-title').fill('MVP complete');
    await page.getByTestId('milestone-date').fill('2027-01-15');
    await page.getByTestId('milestone-create').click();
    await expect(page.getByTestId('milestone-item')).toHaveCount(1, { timeout: 10_000 });

    await page.getByTestId('sprint-name').fill('Sprint 1');
    await page.getByTestId('sprint-create').click();
    await expect(page.getByTestId('sprint-item')).toHaveCount(1, { timeout: 10_000 });
    await page.getByTestId('sprint-start').click();
    await expect(page.getByTestId('sprint-item').first()).toContainText('active', {
      timeout: 10_000,
    });

    // ---- The board (012 section 19): two tasks, workflow, dependency.
    await page.getByTestId('project-tab-board').click();
    await page.getByTestId('task-new-title').fill('Design the project schema');
    await page.getByTestId('task-new').click();
    await expect(page.getByTestId('task-card')).toHaveCount(1, { timeout: 10_000 });

    await page.getByTestId('task-new-title').fill('Ship the REST API');
    await page.getByTestId('task-new').click();
    await expect(page.getByTestId('task-card')).toHaveCount(2, { timeout: 10_000 });

    // Open the first card and walk it through the workflow: Backlog →
    // Ready → In Progress via the move buttons, then straight to Done
    // through the status select (012 section 11 workflow).
    await page.getByTestId('task-card').first().click();
    await expect(page.getByTestId('task-detail')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('task-move-right').click();
    await expect(page.getByTestId('task-status')).toHaveValue('READY', { timeout: 10_000 });
    await page.getByTestId('task-move-right').click();
    await expect(page.getByTestId('task-status')).toHaveValue('IN_PROGRESS', { timeout: 10_000 });
    await page.getByTestId('task-status').selectOption('DONE');
    await expect(page.getByTestId('task-status')).toHaveValue('DONE', { timeout: 10_000 });

    // The done card shows the completion check.
    const doneColumn = page.getByTestId('board-column').filter({ has: page.getByText('Done', { exact: true }) });
    await expect(doneColumn.getByTestId('task-card')).toHaveCount(1, { timeout: 10_000 });

    // ---- Intelligence (012 sections 27-28, 37): progress, health, risks.
    await page.getByTestId('project-tab-intelligence').click();
    await expect(page.getByTestId('intelligence-view')).toBeVisible({ timeout: 10_000 });
    // 50% task completion blended with an unreached milestone:
    // 50*0.7 + 0*0.3 = 35% (012 section 27).
    await expect(page.getByTestId('progress-label')).toContainText('35%', { timeout: 10_000 });
    await expect(page.getByTestId('health-category')).toBeVisible();

    // Record a decision; it lands in the project memory log (012
    // sections 25-26) through the Phase 8 memory engine.
    await page.getByTestId('decision-text').fill('SQLite over Postgres');
    await page.getByTestId('decision-rationale').fill('Offline-first desktop runtime');
    await page.getByTestId('decision-record').click();
    await expect(page.getByTestId('project-memory').first()).toContainText('SQLite over Postgres', {
      timeout: 10_000,
    });

    // ---- Roadmap (012 section 17): groups + granularity switching.
    await page.getByTestId('project-tab-roadmap').click();
    await expect(page.getByTestId('roadmap-view')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('roadmap-milestone').first()).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('roadmap-granularity-QUARTERLY').click();
    await expect(page.getByTestId('roadmap-sprint').first()).toBeVisible({ timeout: 10_000 });

    // ---- Reload: the whole workspace persists (SQLite in IndexedDB).
    await settlePersistence(page);
    await page.reload();
    await openApp(page, 'Projects', 'project-view');

    await expect(page.getByTestId('project-item').first()).toContainText('Aurora launch', {
      timeout: 15_000,
    });

    // Milestones and sprints survived.
    await expect(page.getByTestId('milestone-item')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByTestId('sprint-item')).toHaveCount(1, { timeout: 10_000 });

    // The board kept both cards and the done status.
    await page.getByTestId('project-tab-board').click();
    await expect(page.getByTestId('task-card')).toHaveCount(2, { timeout: 10_000 });
    await expect(doneColumn.getByTestId('task-card')).toHaveCount(1, { timeout: 10_000 });

    // Intelligence still reads 50%.
    await page.getByTestId('project-tab-intelligence').click();
    await expect(page.getByTestId('progress-label')).toContainText('35%', { timeout: 10_000 });
    await expect(page.getByTestId('project-memory').first()).toContainText('SQLite over Postgres', {
      timeout: 10_000,
    });
  });

  test('rejects cyclic dependencies in the board detail panel (012 section 15)', async ({ page }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Projects', 'project-view');

    await page.getByTestId('project-new').click();
    await expect(page.getByTestId('project-item')).toHaveCount(1, { timeout: 10_000 });

    await page.getByTestId('project-tab-board').click();
    await page.getByTestId('task-new-title').fill('First task');
    await page.getByTestId('task-new').click();
    await page.getByTestId('task-new-title').fill('Second task');
    await page.getByTestId('task-new').click();
    await expect(page.getByTestId('task-card')).toHaveCount(2, { timeout: 10_000 });

    // Link the second task onto the first (BLOCKS).
    await page.getByTestId('task-card').nth(1).click();
    await expect(page.getByTestId('task-detail')).toBeVisible({ timeout: 10_000 });
    const firstTitle = 'First task';
    await page.getByTestId('dependency-target').selectOption({ label: firstTitle });
    await page.getByTestId('dependency-add').click();
    await expect(page.getByTestId('dependency-item').first()).toContainText('First task', {
      timeout: 10_000,
    });

    // Now open the first card and try to close the ring onto the
    // second: the engine rejects the cycle with an honest error.
    await page.getByTestId('task-card').first().click();
    await page.getByTestId('dependency-target').selectOption({ label: 'Second task' });
    await page.getByTestId('dependency-add').click();
    await expect(page.getByTestId('project-error')).toContainText(/cycle|rejected/i, {
      timeout: 10_000,
    });
  });
});
