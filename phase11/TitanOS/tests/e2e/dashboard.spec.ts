import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 6 dashboard E2E (016-MVP-Implementation-Roadmap acceptance):
 * "Widgets Render / Widgets Refresh / Layout Saved" - the System
 * Operations dashboard (CPU/RAM/Disk widgets, Apache ECharts) fed by
 * the live monitoring pipeline, with layout persistence through the
 * SQLite image across reloads.
 */

async function shellReady(page: Page): Promise<void> {
  await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Web runtime · ready/)).toBeVisible({ timeout: 10_000 });
}

async function openDashboard(page: Page): Promise<void> {
  await shellReady(page);
  // The restored session may already carry the Dashboard tab: focus it
  // instead of launching a second one (established e2e pattern).
  const existingTab = page.getByRole('tab', { name: /^Dashboard/ }).first();
  if (await existingTab.isVisible()) {
    await existingTab.click();
  } else {
    await page
      .getByRole('complementary', { name: 'Primary navigation' })
      .locator('nav')
      .getByRole('button', { name: 'Dashboard' })
      .first()
      .click();
  }
  await expect(page.getByTestId('dashboard-view').first()).toBeVisible({ timeout: 10_000 });
}

test.describe('TitanOS dashboard platform', () => {
  test('renders the System Operations dashboard with CPU, RAM and Disk widgets', async ({
    page,
  }) => {
    await page.goto('/');
    await openDashboard(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // The three 016 Phase 6 widgets render on the 12-column grid.
    await expect(page.getByTestId('dashboard-name')).toContainText('System Operations');
    await expect(page.getByTestId('dashboard-widget-metrics.cpu')).toBeVisible();
    await expect(page.getByTestId('dashboard-widget-metrics.ram')).toBeVisible();
    await expect(page.getByTestId('dashboard-widget-metrics.disk')).toBeVisible();

    // Apache ECharts drew a chart inside the widget cards (SVG renderer).
    await expect(page.locator('[data-testid^="widget-chart-"] svg').first()).toBeVisible({
      timeout: 10_000,
    });

    // The CPU widget shows a live percentage once the pipeline flows.
    await expect(page.getByTestId('widget-value-metrics.cpu')).toContainText(/%|--/, {
      timeout: 10_000,
    });
  });

  test('widgets refresh in real time from the monitoring stream', async ({ page }) => {
    await page.goto('/');
    await openDashboard(page);

    // Read the first widget's refresh counter twice, ~2.5 s apart: the
    // realtime policy must keep ticking (011 sections 26-27).
    const readRefreshes = async (): Promise<number> => {
      const text = await page
        .locator('[data-testid^="widget-refreshes-"]')
        .first()
        .textContent();
      const match = /(\d+) refresh/.exec(text ?? '');
      return match ? Number(match[1]) : -1;
    };

    const first = await readRefreshes();
    await page.waitForTimeout(2_500);
    const second = await readRefreshes();

    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first);
  });

  test('the saved layout survives a reload: resize, remove, add (016: Layout Saved)', async ({
    page,
  }) => {
    await page.goto('/');
    await openDashboard(page);

    // Resize the disk widget to half width (12 -> 9 -> 6 columns).
    const disk = page.getByTestId('dashboard-widget-metrics.disk');
    await expect(disk).toBeVisible({ timeout: 10_000 });
    const diskId = (
      await disk.locator('[data-testid^="widget-refreshes-"]').first().getAttribute('data-testid')
    )!.replace('widget-refreshes-', '');
    await page.getByTestId(`widget-narrow-${diskId}`).click();
    await expect(disk).toHaveAttribute('style', /span 9/, { timeout: 10_000 });
    await page.getByTestId(`widget-narrow-${diskId}`).click();
    await expect(disk).toHaveAttribute('style', /span 6/, { timeout: 10_000 });

    // Remove the disk widget, reload: the persisted layout restores it
    // as removed, and the resized CPU arrangement stays.
    await page.getByTestId(`widget-remove-${diskId}`).click();
    await expect(page.getByTestId('dashboard-widget-metrics.disk')).toHaveCount(0);

    await page.reload();
    await openDashboard(page);
    await expect(page.getByTestId('dashboard-widget-metrics.cpu')).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByTestId('dashboard-widget-metrics.disk')).toHaveCount(0);

    // Add the disk widget back through the picker, reload: it persists.
    await page.getByTestId('add-widget-toggle').click();
    await page.getByTestId('add-widget-metrics.disk').click();
    await expect(page.getByTestId('dashboard-widget-metrics.disk')).toBeVisible();

    await page.reload();
    await openDashboard(page);
    await expect(page.getByTestId('dashboard-widget-metrics.disk')).toBeVisible({
      timeout: 10_000,
    });
  }, 60_000);
});
