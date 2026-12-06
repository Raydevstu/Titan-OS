import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 7 productivity E2E (016-MVP-Implementation-Roadmap acceptance):
 * "Persistent Notes" - the Notepad (real Monaco editor, autosave,
 * FTS5 search) and the Sticky Notes board (create, edit, delete, pin,
 * colour) persist through full page reloads via the Phase 3
 * repositories (SQLite image in IndexedDB).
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

/**
 * The browser driver persists the SQLite image to IndexedDB
 * asynchronously after every committed write (007 persistence layer).
 * Reloads immediately following a write must let that flush land; the
 * export + IndexedDB put of these small test databases finishes well
 * inside this window.
 */
async function settlePersistence(page: Page): Promise<void> {
  await page.waitForTimeout(600);
}

test.describe('TitanOS Notepad (Monaco + autosave + FTS5 search)', () => {
  test('creates a note, edits in Monaco, autosaves and persists across a reload (Persistent Notes)', async ({
    page,
  }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Notepad', 'notepad-view');

    // New note from the rail; an Untitled note opens in the editor.
    await page.getByTestId('notepad-new-note').click();
    await expect(page.getByTestId('notepad-note-item')).toHaveCount(1);

    // The real Monaco editor mounts (workers + themes from the loader).
    await expect(page.getByTestId('notepad-monaco-editor')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('notepad-monaco-editor')).toHaveAttribute(
      'data-editor-state',
      'ready',
      { timeout: 30_000 },
    );

    // Title + content edits mark the draft dirty (016: File Save state).
    await page.getByTestId('notepad-title').fill('Roadmap note');
    await page.getByTestId('notepad-monaco-editor').click();
    await page.keyboard.type('phase seven giraffe content');
    await expect(page.getByTestId('notepad-save-status')).toContainText('Unsaved changes');

    // Autosave fires after the 800 ms debounce (016: Autosave).
    await expect(page.getByTestId('notepad-save-status')).toContainText('All changes saved', {
      timeout: 10_000,
    });
    await settlePersistence(page);

    // Full reload: the note, its title and content restore (Persistent Notes).
    await page.reload();
    await openApp(page, 'Notepad', 'notepad-view');
    await expect(page.getByTestId('notepad-note-item')).toHaveCount(1);
    await expect(page.getByTestId('notepad-note-item')).toContainText('Roadmap note');
    await expect(page.getByTestId('notepad-monaco-editor')).toHaveAttribute(
      'data-editor-state',
      'ready',
      { timeout: 30_000 },
    );
    // Monaco restores the persisted content into the model.
    await page.getByTestId('notepad-monaco-editor').click();
    await expect(page.getByTestId('notepad-word-count')).toContainText(/4 words/);
  }, 90_000);

  test('FTS5 search narrows the note rail by content term', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Notepad', 'notepad-view');

    await page.getByTestId('notepad-new-note').click();
    await page.getByTestId('notepad-title').fill('Search target');
    // The editor must be ready before typing (Monaco loads lazily).
    await expect(page.getByTestId('notepad-monaco-editor')).toHaveAttribute(
      'data-editor-state',
      'ready',
      { timeout: 30_000 },
    );
    await page.getByTestId('notepad-monaco-editor').click();
    await page.keyboard.type('unique pineapples exist here');
    await expect(page.getByTestId('notepad-save-status')).toContainText('All changes saved', {
      timeout: 10_000,
    });
    await expect(page.getByTestId('notepad-word-count')).toContainText(/4 words/);

    await page.getByTestId('notepad-search').fill('pineapples');
    await expect(page.getByTestId('notepad-note-item')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByTestId('notepad-note-item')).toContainText('Search target');

    // Clearing the query restores the full list.
    await page.getByTestId('notepad-search').fill('');
    await expect(page.getByTestId('notepad-note-item')).toHaveCount(1);
  }, 60_000);

  test('Save now writes immediately and delete removes the note', async ({ page }) => {
    await page.goto('/');
    await openApp(page, 'Notepad', 'notepad-view');

    await page.getByTestId('notepad-new-note').click();
    // The editor must be ready before typing (Monaco loads lazily).
    await expect(page.getByTestId('notepad-monaco-editor')).toHaveAttribute(
      'data-editor-state',
      'ready',
      { timeout: 30_000 },
    );
    await page.getByTestId('notepad-monaco-editor').click();
    await page.keyboard.type('explicit save content');
    await page.getByTestId('notepad-save').click();
    await expect(page.getByTestId('notepad-save-status')).toContainText('All changes saved', {
      timeout: 10_000,
    });

    // Deleting removes it from the rail; the empty state returns.
    await page.getByTestId('notepad-delete').click();
    await expect(page.getByTestId('notepad-note-item')).toHaveCount(0);
    await expect(page.getByTestId('notepad-empty-state')).toBeVisible();
  }, 60_000);
});

test.describe('TitanOS Sticky Notes (create, edit, pin, colour, persist)', () => {
  test('creates a sticky, edits it, pins it, recolours it and the board persists across reloads', async ({
    page,
  }) => {
    await page.goto('/');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, 'Sticky Notes', 'sticky-notes-view');

    // Create (toolbar) - staggered geometry, default colour.
    await page.getByTestId('sticky-new').click();
    await expect(page.getByTestId('sticky-card')).toHaveCount(1);

    // Edit the title and content (016: Edit).
    const card = page.getByTestId('sticky-card');
    await card.getByTestId('sticky-card-title').fill('Board note');
    await card.getByTestId('sticky-card-content').click();
    await card.getByTestId('sticky-card-content').fill('remember the giraffe');
    await card.getByTestId('sticky-card-title').press('Enter');

    // Pin (016: Pin) - the badge counts it.
    await card.getByTestId('sticky-pin').click();
    await expect(page.getByText('1 pinned')).toBeVisible();

    // Colour (016: Colour) - the palette re-paints the card.
    await card.getByTestId('sticky-color-blue').click();
    await expect(card).toHaveCSS('background-color', /rgb\(191, 219, 254\)/, {
      timeout: 10_000,
    });
    await settlePersistence(page);

    // Full reload: content, colour, pin state and geometry restore.
    await page.reload();
    await openApp(page, 'Sticky Notes', 'sticky-notes-view');
    const restored = page.getByTestId('sticky-card');
    await expect(restored).toHaveCount(1, { timeout: 15_000 });
    await expect(restored.getByTestId('sticky-card-title')).toHaveValue('Board note');
    await expect(restored.getByTestId('sticky-card-content')).toHaveValue('remember the giraffe');
    await expect(page.getByText('1 pinned')).toBeVisible();
    await expect(restored).toHaveCSS('background-color', /rgb\(191, 219, 254\)/);

    // Drag the sticky by its header: the board geometry persists.
    const before = await restored.boundingBox();
    const handle = restored.getByTestId('sticky-drag-handle');
    const handleBox = await handle.boundingBox();
    const startX = handleBox!.x + handleBox!.width / 2;
    const startY = handleBox!.y + 4;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 160, startY + 120, { steps: 8 });
    await page.mouse.up();
    const after = await restored.boundingBox();
    expect(Math.round(after!.x)).toBeGreaterThanOrEqual(Math.round(before!.x) + 150);
    await settlePersistence(page);

    // Reload: the moved position survived (Persistent Notes).
    await page.reload();
    await openApp(page, 'Sticky Notes', 'sticky-notes-view');
    const moved = page.getByTestId('sticky-card');
    await expect(moved).toHaveCount(1, { timeout: 15_000 });
    const movedBox = await moved.boundingBox();
    expect(Math.round(movedBox!.x)).toBeGreaterThanOrEqual(Math.round(before!.x) + 150);

    // Delete (016: Delete) - hard delete, board empties.
    await moved.getByTestId('sticky-delete').click();
    await expect(page.getByTestId('sticky-card')).toHaveCount(0);
    await expect(page.getByText(/0 sticky/)).toBeVisible();
  }, 90_000);
});
