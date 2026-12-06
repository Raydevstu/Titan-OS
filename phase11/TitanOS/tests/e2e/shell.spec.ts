import { expect, test } from '@playwright/test';

/**
 * TitanOS Core Shell E2E (Phase 2 acceptance, 016 roadmap):
 * shell launches, workspace renders, layout persists across reload.
 */
test.describe('TitanOS Core Shell', () => {
  test('launches and renders the shell layout', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Primary navigation' })).toBeVisible();
    await expect(page.getByRole('status')).toBeVisible();
    await expect(page.getByRole('contentinfo', { name: 'Application dock' })).toBeVisible();
    await expect(page.getByText('TitanOS')).toBeVisible();
  });

  test('opens the command palette via keyboard and executes a command', async ({ page }) => {
    await page.goto('/');
    // Wait for the shell to reach ready state before firing shortcuts.
    await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Control+Shift+p');
    const input = page.getByLabel('Search commands');
    await expect(input).toBeVisible();
    await input.fill('toggle sidebar');
    await expect(page.getByRole('option', { name: /Toggle Sidebar/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
  });

  test('opens an app from the dock into the workspace area', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Welcome/ }).first().click();
    await expect(page.getByRole('tab', { name: /Welcome/ })).toBeVisible();
    await expect(page.getByText('Welcome to TitanOS')).toBeVisible();
  });

  test('opens global search via Ctrl+K and finds the settings app', async ({ page }) => {
    await page.goto('/');
    // Wait for the shell to reach ready state before firing shortcuts.
    await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press('Control+k');
    const input = page.getByLabel('Global search input');
    await expect(input).toBeVisible();
    await input.fill('settings');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: /Settings/ })).toBeVisible();
  });

  test('persists the layout across a reload (crash recovery)', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Welcome/ }).first().click();
    await expect(page.getByRole('tab', { name: /Welcome/ })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('tab', { name: /Welcome/ })).toBeVisible({
      timeout: 10_000,
    });
  });
});
