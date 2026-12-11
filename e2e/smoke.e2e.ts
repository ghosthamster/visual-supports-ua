import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Creates a «Спочатку → Потім» board from the library and returns its editor URL. */
async function createFirstThenBoard(page: Page): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Fills card number `n` through the symbol picker with a Ukrainian search query. */
async function addCard(page: Page, n: number, query: string, label: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^Картка ${n}:`) }).click();
  await page
    .getByRole('dialog', { name: `Картка ${n}` })
    .getByRole('button', { name: 'Обрати символ' })
    .click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox', { name: 'Що шукати' }).fill(query);
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByLabel('Підпис під символом').fill(label);
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
}

test.describe('boards', () => {
  test('first-then board: symbol search, autosave, reload keeps the cards', async ({ page }) => {
    const editor = await createFirstThenBoard(page);

    await addCard(page, 1, 'пити', 'пити');
    await addCard(page, 2, 'їсти', 'їсти');
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('button', { name: /^Картка 1: пити/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Картка 2: їсти/ })).toBeVisible();

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Збережені дошки' })).toBeVisible();
    await expect(page.locator(`a[href="${editor}"]`).first()).toBeVisible();
  });

  test('show route renders the board', async ({ page }) => {
    const editor = await createFirstThenBoard(page);
    await addCard(page, 1, 'пити', 'пити');
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.goto(editor.replace('/edit', '/show'));
    await expect(page.getByText('пити').first()).toBeVisible();
    await expect(page.locator('img').first()).toBeVisible();
  });

  test('print route renders A4 sheets with attribution', async ({ page }) => {
    const editor = await createFirstThenBoard(page);
    await addCard(page, 1, 'пити', 'пити');
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.goto(editor.replace('/edit', '/print'));
    const sheets = page.locator('.print-sheet');
    await expect(sheets.first()).toBeVisible();
    expect(await sheets.count()).toBeGreaterThan(0);
    await expect(sheets.first().locator('.attribution-text')).toContainText('ARASAAC');
  });
});

test.describe('card sets', () => {
  test('«Прохання» opens a print view with sheets', async ({ page }) => {
    await page.goto('/sets');
    await page.getByRole('link', { name: /Прохання/ }).click();
    await page.waitForURL('**/sets/requests');
    await expect(page.getByRole('heading', { level: 1, name: 'Прохання' })).toBeVisible();

    const sheets = page.locator('app-card-sets-print-pages .print-sheet');
    expect(await sheets.count()).toBeGreaterThan(0);
    await expect(sheets.first().locator('.attribution-text')).toContainText('ARASAAC');
    expect(await sheets.first().locator('.print-card').count()).toBeGreaterThan(0);

    // The print stylesheet shows the sheets and hides the editing controls.
    await page.emulateMedia({ media: 'print' });
    await expect(sheets.first()).toBeVisible();
    await expect(page.locator('.set-detail-page')).toBeHidden();
  });
});

test.describe('app shell', () => {
  test('night theme survives a reload', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Тема/ }).click();
    await page.getByRole('menuitemradio', { name: 'Ніч' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
  });

  test('settings: backup export downloads a JSON file with the saved boards', async ({
    page,
  }) => {
    await createFirstThenBoard(page);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.goto('/settings');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Зберегти резервну копію' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^vizualni-pidtrymky-\d{4}-\d{2}-\d{2}\.json$/);

    const backup = JSON.parse(await readFile((await file.path())!, 'utf8')) as {
      app: string;
      boards: { type: string }[];
    };
    expect(backup.app).toBe('visual-supports-ua');
    expect(backup.boards.map((board) => board.type)).toEqual(['firstThen']);
  });
});
