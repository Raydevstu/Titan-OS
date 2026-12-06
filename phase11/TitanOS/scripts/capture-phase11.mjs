import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Phase 11 delivery screenshots: boot the dev server externally, then
 * capture the Marketplace — the package registry browse + search
 * surface, the listing detail with versions + ratings, the installed
 * ledger with update / rollback controls, the external .titanpkg
 * import (the acceptance gate) and a marketplace-installed application
 * running as a real shell app.
 */
const OUT = '/home/z/my-project/download/titanos-screenshots';
mkdirSync(OUT, { recursive: true });

/** Canonical JSON + SHA-256 signing, mirroring core/marketplace signing.ts. */
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  }
  return `{${Object.keys(value)
    .sort()
    .filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    .join(',')}}`;
}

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

const workDir = mkdtempSync(join(tmpdir(), 'titanos-p11-capture-'));
const externalPath = join(workDir, 'titan.theme.midnight-amber.titanpkg');
writeFileSync(externalPath, JSON.stringify({ manifest, asset, documentation, signature }));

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

// --- Browse: the package registry with category + trust filters.
await openApp('Marketplace', 'marketplace-view');
await page.getByTestId('marketplace-results-count').waitFor({ timeout: 15_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/23-marketplace-browse.png` });

// --- Detail: versions, permissions and the rate form.
await page.getByTestId('marketplace-open-titan.clock').click();
await page.getByTestId('marketplace-detail-titan.clock').waitFor({ timeout: 15_000 });
await page.getByTestId('marketplace-star-5').click();
await page.getByTestId('marketplace-review-input').fill('The zone selector is perfect.');
await page.getByTestId('marketplace-rate-button').click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/24-marketplace-detail.png` });

// --- Install clock v1.0.0, then update + rollback (the install ledger).
await page.getByTestId('marketplace-install-version-1.0.0').click();
await page.getByTestId('marketplace-notice').filter({ hasText: 'installed and activated' }).waitFor({ timeout: 15_000 });
await page.keyboard.press('Escape');
await page.getByTestId('marketplace-tab-installed').click();
await page.getByTestId('marketplace-install-titan.clock').waitFor({ timeout: 15_000 });
await page.getByTestId('marketplace-update-titan.clock').click();
await page.getByTestId('marketplace-notice').filter({ hasText: 'Updated to 1.1.0' }).waitFor({ timeout: 15_000 });
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/25-marketplace-installed-updates.png` });

// --- The external .titanpkg import (the Phase 11 acceptance gate).
await page.getByTestId('marketplace-tab-browse').click();
await page.getByTestId('marketplace-results-count').waitFor({ timeout: 15_000 });
await page.setInputFiles('#root input[type="file"]', externalPath);
await page.getByTestId('marketplace-notice').filter({ hasText: 'External package imported' }).waitFor({ timeout: 15_000 });
await page.getByTestId('marketplace-tab-installed').click();
await page.getByTestId('marketplace-install-titan.theme.midnight-amber').waitFor({ timeout: 15_000 });
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/26-marketplace-external-import.png` });

// --- A marketplace-installed application running as a real app.
await page.getByTestId('marketplace-tab-browse').click();
await page.getByTestId('marketplace-open-titan.clock').click();
await page.getByTestId('marketplace-detail-titan.clock').waitFor({ timeout: 15_000 });
await page.getByTestId('marketplace-install-version-1.0.0').waitFor({ timeout: 5_000 }).catch(() => undefined);
await page.keyboard.press('Escape');
await page
  .getByRole('complementary', { name: 'Primary navigation' })
  .locator('nav')
  .getByRole('button', { name: 'Apps' })
  .first()
  .click();
await page.getByRole('tab', { name: /^App Catalog/ }).first().waitFor({ timeout: 15_000 });
await page.locator('[data-app-id="titan.clock"]').getByRole('button', { name: 'Open' }).click();
await page.getByTestId('clock-view').waitFor({ timeout: 15_000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/27-marketplace-clock-app.png` });

await browser.close();
rmSync(workDir, { recursive: true, force: true });
console.log('Phase 11 screenshots captured.');
