import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 5 monitoring E2E (016-MVP-Implementation-Roadmap acceptance):
 * "Open System Monitor / Metrics Change In Real Time".
 */

async function shellReady(page: Page): Promise<void> {
  await expect(page.getByRole('banner')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Web runtime · ready/)).toBeVisible({ timeout: 10_000 });
}

async function openSystemMonitor(page: Page): Promise<void> {
  await shellReady(page);
  await page
    .getByRole('complementary', { name: 'Primary navigation' })
    .getByRole('button', { name: 'Monitoring' })
    .click();
  await expect(page.getByRole('tab', { name: /System Monitor/ }).first()).toBeVisible();
}

test.describe('TitanOS monitoring platform', () => {
  test('status bar streams live CPU metrics from the pipeline', async ({ page }) => {
    await page.goto('/');
    await shellReady(page);

    const metrics = page.getByTestId('status-metrics');
    await expect(metrics).toBeVisible({ timeout: 10_000 });
    // The CPU slot shows a real percentage once the stream flows.
    await expect(metrics).toContainText('%', { timeout: 10_000 });
  });

  test('opens the System Monitor from the sidebar and shows live metrics', async ({ page }) => {
    await page.goto('/');
    await openSystemMonitor(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Health badge and the metric cards render.
    await expect(page.getByTestId('monitor-health')).toBeVisible({ timeout: 10_000 });
    const healthText = await page.getByTestId('monitor-health').textContent();
    expect(healthText).toMatch(/\d+\/100/);
    await expect(page.getByTestId('metric-cpu-value')).toContainText(/%$/);
    await expect(page.getByText('Disks')).toBeVisible();
    await expect(page.getByText('Processes')).toBeVisible();
    await expect(page.getByText(/browser-observable metrics/)).toBeVisible();
  });

  test('metrics change in real time (016 acceptance: Live Metrics Update)', async ({ page }) => {
    await page.goto('/');
    await openSystemMonitor(page);
    await expect(page.getByTestId('monitor-health')).toBeVisible({ timeout: 10_000 });

    // Read the "N samples collected" counter twice, ~2.5 s apart: the
    // 1-second sampling loop must keep ticking between the reads.
    const readSamples = async (): Promise<number> => {
      const text = await page.getByText(/samples collected/).textContent();
      const match = /(\d+) samples/.exec(text ?? '');
      return match ? Number(match[1]) : -1;
    };

    const first = await readSamples();
    await page.waitForTimeout(2_500);
    const second = await readSamples();

    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);

    // The updated-at timestamp renders and the sparkline drew points.
    await expect(page.getByText(/updated \d/).first()).toBeVisible();
    await expect(page.getByTestId('sparkline').first()).toBeVisible();
  });

  test('the persisted SQLite image carries the monitoring schema across a reload', async ({
    page,
  }) => {
    await page.goto('/');
    await shellReady(page);
    // Let the pipeline run and persist at least one batch (every 10th
    // sample) so the database image carries monitoring rows.
    await page.waitForTimeout(11_500);

    await page.reload();
    await openSystemMonitor(page);
    await expect(page.getByTestId('monitor-health')).toBeVisible({ timeout: 10_000 });

    // The SQLite image persisted through IndexedDB contains the
    // monitoring tables (migration 0007 ran in this real browser).
    // Row-level persistence is proven by the integration suite on
    // real database files (tests/integration/monitoring.test.ts).
    const schemaMarker = await page.evaluate(() =>
      new Promise<boolean>((resolve) => {
        const request = indexedDB.open('titanos');
        request.onsuccess = () => {
          const db = request.result;
          try {
            const getRequest = db
              .transaction('titan-images', 'readonly')
              .objectStore('titan-images')
              .get('titanos');
            getRequest.onsuccess = () => {
              const image = getRequest.result as Uint8Array | undefined;
              if (!image) {
                resolve(false);
                return;
              }
              // Decode the raw SQLite image and look for the table marker.
              const decoder = new TextDecoder('latin1');
              const text = decoder.decode(image);
              resolve(text.includes('system_metrics'));
            };
            getRequest.onerror = () => resolve(false);
          } catch {
            resolve(false);
          }
        };
        request.onerror = () => resolve(false);
      }),
    );
    expect(schemaMarker).toBe(true);
  }, 45_000);
});
