import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Phase 6 delivery screenshots: boot the dev server externally, then
 * capture the Dashboard app (System Operations template with the
 * CPU/RAM/Disk widgets), the add-widget picker and a resized layout.
 */
const OUT = '/home/z/my-project/download/titanos-screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://localhost:5173/');

// Wait for the shell to be ready.
await page.getByRole('banner').waitFor({ timeout: 15_000 });
await page.getByText(/Web runtime · ready/).waitFor({ timeout: 15_000 });

// Open the Dashboard app from the sidebar.
await page
  .getByRole('complementary', { name: 'Primary navigation' })
  .locator('nav')
  .getByRole('button', { name: 'Dashboard' })
  .first()
  .click();
await page.getByTestId('dashboard-view').first().waitFor({ timeout: 15_000 });

// Let the monitoring pipeline flow and the charts draw.
await page.waitForTimeout(3_500);
await page.screenshot({ path: `${OUT}/10-dashboard-system-operations.png` });

// The add-widget picker with the system widget catalog.
await page.getByTestId('add-widget-toggle').click();
await page.getByTestId('add-widget-picker').waitFor({ timeout: 5_000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/11-dashboard-add-widget.png` });

// A resized layout: narrow the disk widget to half width.
await page.getByTestId('add-widget-toggle').click();
const disk = page.getByTestId('dashboard-widget-metrics.disk');
const diskId = (
  await disk.locator('[data-testid^="widget-refreshes-"]').first().getAttribute('data-testid')
).replace('widget-refreshes-', '');
await page.getByTestId(`widget-narrow-${diskId}`).click();
await page.getByTestId(`widget-narrow-${diskId}`).click();
await page.waitForTimeout(1_200);
await page.screenshot({ path: `${OUT}/12-dashboard-layout-edited.png` });

await browser.close();
console.log('Phase 6 screenshots captured.');
