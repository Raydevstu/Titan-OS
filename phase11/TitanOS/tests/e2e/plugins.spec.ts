import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 4 plugin framework E2E (016-MVP-Implementation-Roadmap):
 *  - Install Plugin / Load Plugin / Unload Plugin (acceptance criteria)
 *  - Example Plugin Loads (verification)
 *  - plugin state persists across reloads (SQLite plugin store)
 */

/** Wait until the boot sequence reached the ready state (stable dock). */
async function shellReady(page: Page): Promise<void> {
  await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Web runtime · ready/)).toBeVisible({ timeout: 10_000 });
}

/**
 * Bring an app to the front: focus its tab when one is already open,
 * otherwise launch it through the App Catalog.
 */
async function openApp(page: Page, appName: string, appId: string): Promise<void> {
  await shellReady(page);
  const tab = page.getByRole('tab', { name: new RegExp(`^${appName}`) }).first();
  if (await tab.isVisible()) {
    await tab.click();
    return;
  }
  await page
    .getByRole('contentinfo', { name: 'Application dock' })
    .getByRole('button', { name: /App Catalog/ })
    .first()
    .click();
  await expect(page.getByRole('tab', { name: /^App Catalog/ }).first()).toBeVisible();
  await page.locator(`[data-app-id="${appId}"]`).getByRole('button', { name: 'Open' }).click();
}

/** The example plugin's card in the plugin manager (single tab focus). */
function pluginCard(page: Page): ReturnType<Page['locator']> {
  return page.locator('[data-plugin-id="titan.hello-titan"]');
}

test.describe('TitanOS plugin framework', () => {
  test('loads the bundled example plugin at boot (016 verification)', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Plugins', 'titan.plugins');

    // The plugin manager shows hello-titan installed, active, official,
    // with its granted permission and live sandbox metrics.
    await expect(pluginCard(page)).toBeVisible();
    await expect(pluginCard(page).locator('span').filter({ hasText: /^active$/ })).toBeVisible();
    await expect(pluginCard(page).getByText('official')).toBeVisible();
    await expect(pluginCard(page).getByText('notes.read')).toBeVisible();
    await expect(pluginCard(page).getByText(/Sandbox: \d+ calls/)).toBeVisible();
  });

  test('registers the plugin app in the catalog and opens its view', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Hello Titan', 'titan.hello-titan');
    await expect(page.getByRole('tab', { name: /^Hello Titan/ }).first()).toBeVisible();
    // The plugin view renders through the dynamic view registry.
    await expect(page.getByText(/This view is served by a plugin/)).toBeVisible();
    await expect(page.getByText('titan.hello-titan')).toBeVisible();
  });

  test('unload removes the plugin app; install brings it back (016 acceptance)', async ({
    page,
  }) => {
    await page.goto('/');

    // Unload from the plugin manager.
    await openApp(page, 'Plugins', 'titan.plugins');
    await pluginCard(page).getByRole('button', { name: 'Unload' }).click();
    await expect(
      pluginCard(page).locator('span').filter({ hasText: /^unloaded$/ }),
    ).toBeVisible({ timeout: 10_000 });

    // The plugin app left the catalog: no Hello Titan card remains.
    await openApp(page, 'App Catalog', 'titan.app-catalog');
    await expect(page.locator('[data-app-id="titan.hello-titan"]')).toHaveCount(0);

    // Install again from the bundled source: the app returns.
    await openApp(page, 'Plugins', 'titan.plugins');
    await pluginCard(page).getByRole('button', { name: 'Install', exact: true }).click();
    await expect(
      pluginCard(page).locator('span').filter({ hasText: /^active$/ }),
    ).toBeVisible({ timeout: 10_000 });
    await openApp(page, 'Hello Titan', 'titan.hello-titan');
    await expect(page.getByRole('tab', { name: /^Hello Titan/ }).first()).toBeVisible();
  });

  test('disabled plugins stay disabled across restarts (SQLite plugin store)', async ({ page }) => {
    await page.goto('/');

    // Disable the example plugin.
    await openApp(page, 'Plugins', 'titan.plugins');
    await pluginCard(page).getByRole('button', { name: 'Disable' }).click();
    await expect(
      pluginCard(page).locator('span').filter({ hasText: /^disabled$/ }),
    ).toBeVisible({ timeout: 10_000 });

    // Restart: the persisted enabled=false decision holds.
    await page.reload();
    await openApp(page, 'Plugins', 'titan.plugins');
    await expect(
      pluginCard(page).locator('span').filter({ hasText: /^disabled$/ }),
    ).toBeVisible({ timeout: 10_000 });

    // Re-enable: the plugin loads again and its app returns.
    await pluginCard(page).getByRole('button', { name: 'Enable' }).click();
    await expect(
      pluginCard(page).locator('span').filter({ hasText: /^active$/ }),
    ).toBeVisible({ timeout: 10_000 });
  });
});
