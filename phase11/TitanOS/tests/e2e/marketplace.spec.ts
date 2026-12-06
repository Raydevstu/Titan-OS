import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 11 Marketplace E2E (016-MVP-Implementation-Roadmap):
 *  - Marketplace UI + Package Registry + Install Workflow + Updates +
 *    Ratings (the phase deliverables)
 *  - Gate: Install External Extension - a real signed .titanpkg file
 *    is imported through the file input, validated, security-scanned,
 *    permission-reviewed, installed and activated.
 *
 * The external package below is signed exactly like the core signer
 * signs it: SHA-256 over the canonical JSON (sorted keys, no
 * whitespace) of { manifest, asset, documentation }.
 */

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`;
}

interface ExternalPackage {
  manifest: Record<string, unknown>;
  asset: Record<string, unknown> | null;
  documentation: string;
  signature: string;
}

function signExternal(): ExternalPackage {
  const manifest = {
    id: 'titan.theme.midnight-amber',
    name: 'Midnight Amber',
    version: '1.0.0',
    author: 'External Publisher',
    description: 'Warm amber highlights on deep midnight surfaces.',
    category: 'theme',
    entry: '',
    icon: 'palette',
    permissions: [],
    dependencies: [],
    minTitanVersion: '0.2.0',
    maxTitanVersion: '2.0.0',
    tags: ['theme', 'amber'],
    publisher: 'External Publisher',
  };
  const asset = { tokens: { '--primary': '38 92% 50%', '--ring': '38 92% 50%' } };
  const documentation = 'An externally distributed theme package, signed by the publisher.';
  const signature = createHash('sha256')
    .update(canonicalJson({ manifest, asset, documentation }), 'utf8')
    .digest('hex');
  return { manifest, asset, documentation, signature };
}

let workDir: string;
let externalPkgPath: string;

test.beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'titanos-phase11-e2e-'));
  externalPkgPath = join(workDir, 'titan.theme.midnight-amber.titanpkg');
  writeFileSync(externalPkgPath, JSON.stringify(signExternal()));
});

test.afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

/** Wait until the boot sequence reached the ready state. */
async function shellReady(page: Page): Promise<void> {
  await expect(page.getByRole('banner')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Web runtime · ready/)).toBeVisible({ timeout: 15_000 });
}

/** Close the open marketplace modal (detail / permission dialogs). */
async function closeModal(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(
    page.locator(
      '[data-testid^="marketplace-detail-"], [data-testid="marketplace-permission-dialog"]',
    ),
  ).toHaveCount(0, { timeout: 5_000 });
}

/** Bring an app to the front through the marketplace view's helpers. */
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

test.describe('TitanOS marketplace', () => {
  test('boots the package registry with all six categories (Phase 11 UI)', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');
    await expect(page.getByTestId('marketplace-view')).toBeVisible();

    // All eight catalog packages render (014 section 6).
    await expect(page.getByTestId('marketplace-results-count')).toContainText('8 packages');
    for (const packageId of [
      'titan.clock',
      'titan.units',
      'titan.theme.ocean-blue',
      'titan.theme.cyberpunk',
      'titan.agent.research-pro',
      'titan.widget.ram-gauge',
      'titan.template.executive',
      'titan.connector.github',
    ]) {
      await expect(page.getByTestId(`marketplace-card-${packageId}`)).toBeVisible();
    }

    // Search narrows to the ocean theme (014 section 10).
    await page.getByTestId('marketplace-search').fill('ocean');
    await expect(page.getByTestId('marketplace-results-count')).toContainText('1 package');
    await expect(page.getByTestId('marketplace-card-titan.theme.ocean-blue')).toBeVisible();

    // The category filter works (014 section 11).
    await page.getByTestId('marketplace-search').fill('');
    await page.getByTestId('marketplace-category-theme').click();
    await expect(page.getByTestId('marketplace-results-count')).toContainText('2 packages');
  });

  test('shows versions, permissions and ratings in the detail dialog', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');
    await page.getByTestId('marketplace-open-titan.clock').click();
    const detail = page.getByTestId('marketplace-detail-titan.clock');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Versions (014 section 21)');
    await expect(detail).toContainText('v1.0.0');
    await expect(detail).toContainText('v1.1.0');
    await expect(detail).toContainText('no permissions requested');

    // Rate the package 5 stars (014 section 24).
    await page.getByTestId('marketplace-star-5').click();
    await page.getByTestId('marketplace-review-input').fill('The zone selector is perfect.');
    await page.getByTestId('marketplace-rate-button').click();
    await expect(detail).toContainText('★★★★★');
  });

  test('installs an application package that registers and runs (real work)', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');

    // Install clock v1.0.0 through the version history.
    await page.getByTestId('marketplace-open-titan.clock').click();
    await page.getByTestId('marketplace-install-version-1.0.0').click();
    await expect(page.getByTestId('marketplace-notice')).toContainText(
      'installed and activated',
      { timeout: 15_000 },
    );
    await closeModal(page);

    // The Clock app is a real registered application now.
    await openApp(page, 'Titan Clock', 'titan.clock');
    await expect(page.getByTestId('clock-view')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('clock-digital')).toHaveText(/\d{2}:\d{2}:\d{2}/);
    await expect(page.getByTestId('clock-title')).toBeVisible();
  });

  test('updates and rolls back with the retained previous version', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');

    // Install the older release first.
    await page.getByTestId('marketplace-open-titan.clock').click();
    await page.getByTestId('marketplace-install-version-1.0.0').click();
    await expect(page.getByTestId('marketplace-notice')).toContainText(
      'installed and activated',
      { timeout: 15_000 },
    );
    await closeModal(page);

    await page.getByTestId('marketplace-tab-installed').click();
    const card = page.getByTestId('marketplace-install-titan.clock');
    await expect(card).toContainText('v1.0.0');
    await expect(card.getByTestId('marketplace-update-badge-titan.clock')).toContainText(
      'v1.1.0 available',
    );

    // Update to 1.1.0 (014 section 13).
    await card.getByTestId('marketplace-update-titan.clock').click();
    await expect(card).toContainText('v1.1.0', { timeout: 15_000 });
    await expect(card).toContainText('Previous version retained: v1.0.0');

    // Rollback restores 1.0.0 (014 section 37).
    await card.getByTestId('marketplace-rollback-titan.clock').click();
    await expect(card).toContainText('v1.0.0', { timeout: 15_000 });
  });

  test('requires the permission review for privileged packages (014 section 19)', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');

    await page.getByTestId('marketplace-open-titan.connector.github').click();
    await page.getByTestId('marketplace-detail-install').click();
    const approval = page.getByTestId('marketplace-permission-dialog');
    await expect(approval).toBeVisible();
    await expect(approval).toContainText('network.http');

    // Declining installs nothing.
    await approval.getByTestId('marketplace-approve-decline').click();
    await expect(approval).not.toBeVisible();
    await closeModal(page);
    await page.getByTestId('marketplace-tab-installed').click();
    await expect(page.getByTestId('marketplace-install-titan.connector.github')).toHaveCount(0);

    // Approving installs the connector.
    await page.getByTestId('marketplace-tab-browse').click();
    await page.getByTestId('marketplace-open-titan.connector.github').click();
    await page.getByTestId('marketplace-detail-install').click();
    const secondApproval = page.getByTestId('marketplace-permission-dialog');
    await secondApproval.getByTestId('marketplace-approve-accept').click();
    await expect(page.getByTestId('marketplace-notice')).toContainText(
      'installed and activated',
      { timeout: 15_000 },
    );
    await closeModal(page);
    await page.getByTestId('marketplace-tab-installed').click();
    await expect(page.getByTestId('marketplace-install-titan.connector.github')).toBeVisible({
      timeout: 15_000,
    });
  });

  test('installs stay installed after a reload (SQLite persistence)', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');
    await page.getByTestId('marketplace-open-titan.units').click();
    await page.getByTestId('marketplace-detail-install').click();
    await expect(page.getByTestId('marketplace-notice')).toContainText(
      'installed and activated',
      { timeout: 15_000 },
    );
    await closeModal(page);

    await page.reload();
    await openApp(page, 'Marketplace', 'titan.marketplace');
    await page.getByTestId('marketplace-tab-installed').click();
    await expect(page.getByTestId('marketplace-install-titan.units')).toContainText(
      'titan.units',
      { timeout: 15_000 },
    );
  });

  test('publishes a package through the developer console (014 sections 22-23)', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');
    await page.getByTestId('marketplace-tab-console').click();

    const consolePanel = page.getByTestId('marketplace-console');
    await consolePanel.getByTestId('console-id').fill('titan.theme.e2e-publish');
    await consolePanel.getByTestId('console-publish').click();
    await expect(page.getByTestId('marketplace-notice')).toContainText('Package published');

    // The published package is browsable and installable from the registry.
    await page.getByTestId('marketplace-tab-browse').click();
    await page.getByTestId('marketplace-search').fill('e2e-publish');
    await expect(page.getByTestId('marketplace-card-titan.theme.e2e-publish')).toBeVisible();
    await page.getByTestId('marketplace-open-titan.theme.e2e-publish').click();
    await page.getByTestId('marketplace-detail-install').click();
    await expect(page.getByTestId('marketplace-notice')).toContainText(
      'installed and activated',
      { timeout: 15_000 },
    );
    await closeModal(page);
  });

  test('GATE: Install External Extension (signed .titanpkg import)', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');

    // Import the real signed external package through the file input.
    await page.setInputFiles('#root input[type="file"]', externalPkgPath);
    await expect(page.getByTestId('marketplace-notice')).toContainText(
      'External package imported and activated',
      { timeout: 15_000 },
    );

    // The install record lists the package with the external source.
    await page.getByTestId('marketplace-tab-installed').click();
    const card = page.getByTestId('marketplace-install-titan.theme.midnight-amber');
    await expect(card).toBeVisible();
    await expect(card).toContainText('titan.theme.midnight-amber');
    await expect(card).toContainText('external');

    // The theme tokens are applied to the shell live.
    const primary = await page.evaluate(
      () => document.documentElement.style.getPropertyValue('--primary'),
    );
    expect(primary).toBe('38 92% 50%');

    // Removing the package reverts the tokens and the record.
    await card.getByTestId('marketplace-remove-titan.theme.midnight-amber').click();
    await expect(page.getByTestId('marketplace-install-titan.theme.midnight-amber')).toHaveCount(
      0,
      { timeout: 15_000 },
    );
    const reverted = await page.evaluate(
      () => document.documentElement.style.getPropertyValue('--primary'),
    );
    expect(reverted).toBe('');
  });

  test('rejects tampered external packages (signature verification, 014 section 18)', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Marketplace', 'titan.marketplace');

    const tampered = {
      ...signExternal(),
      manifest: { ...signExternal().manifest, version: '9.9.9' },
    };
    const tamperedPath = join(workDir, 'tampered.titanpkg');
    writeFileSync(tamperedPath, JSON.stringify(tampered));

    await page.setInputFiles('#root input[type="file"]', tamperedPath);
    await expect(page.getByTestId('marketplace-notice')).toContainText(
      'Import rejected',
      { timeout: 15_000 },
    );
    await expect(page.getByTestId('marketplace-notice')).toContainText(
      /signature does not match/,
    );

    await page.getByTestId('marketplace-tab-installed').click();
    await expect(page.getByTestId('marketplace-install-titan.theme.midnight-amber')).toHaveCount(0);
  });
});
