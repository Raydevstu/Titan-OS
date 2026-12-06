import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Phase 9 delivery screenshots: boot the dev server externally, then
 * capture the Projects app — the Kanban board with workflow columns
 * and the roadmap timeline with milestones + sprints.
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

// --- The Aurora project: milestone, sprint, tasks with mixed states.
await openApp('Projects', 'project-view');

// Create + name the project.
await page.getByTestId('project-new').click();
await page.getByTestId('project-item').first().waitFor({ timeout: 10_000 });
await page.getByTestId('project-name').fill('Aurora launch');
await page.getByTestId('project-status').selectOption('ACTIVE');
await page.getByTestId('project-priority').selectOption('HIGH');
await page.getByTestId('project-save').click();
await page.waitForTimeout(300);

// Milestone + sprint.
await page.getByTestId('milestone-title').fill('MVP complete');
await page.getByTestId('milestone-create').click();
await page.getByTestId('sprint-name').fill('Sprint 1');
await page.getByTestId('sprint-create').click();
await page.waitForTimeout(300);
const startButton = page.getByTestId('sprint-start').first();
if (await startButton.isVisible()) {
  await startButton.click();
}
await page.waitForTimeout(300);

// --- Board: tasks across the workflow columns.
await page.getByTestId('project-tab-board').click();

async function addTask(title, priority) {
  await page.getByTestId('task-new-title').fill(title);
  await page.getByTestId('task-new').click();
  await page.getByTestId('task-card').last().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(250);
}

await addTask('Design the project schema', 'HIGH');
await addTask('Ship the REST API', 'CRITICAL');
await addTask('Write the user docs', 'TRIVIAL');
await addTask('Harden the sandbox', 'MEDIUM');
await addTask('Benchmark the boot', 'LOW');

// Walk two tasks through the workflow and open one for the detail shot.
await page.getByTestId('task-card').filter({ hasText: 'Design the project schema' }).first().click();
await page.getByTestId('task-detail').waitFor({ timeout: 10_000 });
await page.getByTestId('task-status').selectOption('DONE');
await page.waitForTimeout(300);

await page.getByTestId('task-card').filter({ hasText: 'Ship the REST API' }).first().click();
await page.getByTestId('task-move-right').click();
await page.waitForTimeout(200);
await page.getByTestId('task-move-right').click();
await page.waitForTimeout(200);
await page.getByTestId('task-assignee').fill('ada');
await page.getByTestId('task-due').fill('2027-01-08');
await page.getByTestId('task-save').click();
await page.waitForTimeout(300);

await page.getByTestId('task-card').filter({ hasText: 'Harden the sandbox' }).first().click();
await page.getByTestId('task-status').selectOption('BLOCKED');
await page.waitForTimeout(300);

// A dependency: schema → API (readiness panel lights up).
await page.getByTestId('task-card').filter({ hasText: 'Ship the REST API' }).first().click();
await page.getByTestId('dependency-target').selectOption({ label: 'Design the project schema' });
await page.getByTestId('dependency-add').click();
await page.waitForTimeout(400);

await page.screenshot({ path: `${OUT}/18-projects-kanban.png` });

// --- Roadmap: milestones + sprints + due dates on the timeline.
await page.getByTestId('project-tab-roadmap').click();
await page.getByTestId('roadmap-view').waitFor({ timeout: 10_000 });
await page.getByTestId('roadmap-granularity-QUARTERLY').click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/19-project-roadmap.png` });

await browser.close();
console.log('Phase 9 screenshots captured.');
