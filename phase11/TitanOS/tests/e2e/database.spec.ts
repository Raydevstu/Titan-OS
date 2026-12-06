import { expect, test } from '@playwright/test';

/**
 * Phase 3 persistence E2E (016-MVP-Implementation-Roadmap acceptance):
 *  - sessions persist through SQLite (IndexedDB-backed image), not
 *    localStorage
 *  - Delete Database -> Restart Application -> Database Recreates
 *  - database health is visible in the status bar
 */
test.describe('TitanOS persistence layer', () => {
  test('shows the database health status in the status bar', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
    const pill = page.getByTestId('status-database');
    await expect(pill).toBeVisible({ timeout: 10_000 });
    // healthy or degraded both render; the pill proves the DB booted.
    await expect(pill.locator('span.bg-emerald-500, span.bg-amber-500')).toBeVisible();
  });

  test('persists a session across reload through SQLite, not localStorage', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: /Welcome/ }).first().click();
    await expect(page.getByRole('tab', { name: /Welcome/ })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('tab', { name: /Welcome/ })).toBeVisible({ timeout: 10_000 });

    // The session was restored from the SQLite image in IndexedDB: no
    // localStorage session keys exist (the Phase 2 fallback is inactive).
    const sessionKeys = await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith('titan.session')).length,
    );
    expect(sessionKeys).toBe(0);
  });

  test('recreates the database after deletion (016 verification)', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('status-database')).toBeVisible({ timeout: 10_000 });
    // Open a tab so the database carries data.
    await page.getByRole('button', { name: /Welcome/ }).first().click();
    await expect(page.getByRole('tab', { name: /Welcome/ })).toBeVisible();

    // "Delete the database": remove the persisted SQLite image before
    // the application boots on the next navigation.
    await page.addInitScript(async () => {
      await new Promise<void>((resolve) => {
        const request = indexedDB.deleteDatabase('titanos');
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
        request.onblocked = () => resolve();
      });
    });

    await page.reload();
    // The shell boots, migrations re-run and the default workspace comes
    // back with an empty layout (the deleted database is recreated).
    await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('status-database')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('tab', { name: /Welcome/ })).toHaveCount(0);
    // The recreated database still serves a new tab.
    await page.getByRole('button', { name: /Welcome/ }).first().click();
    await expect(page.getByRole('tab', { name: /Welcome/ })).toBeVisible();
  });
});
