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
  await page.getByRole('button', { name: new RegExp(`^Картка ${n}\\b`) }).click();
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
    await expect(page.getByRole('button', { name: /^Картка 1\W+пити/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Картка 2\W+їсти/i })).toBeVisible();

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Збережені дошки' })).toBeVisible();
    await expect(page.locator(`a[href="${editor}"]`).first()).toBeVisible();
  });

  test('ready template: one tap opens a prefilled editor, reload keeps the cards', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeVisible();
    await page.getByRole('button', { name: /^Ранкова рутина/ }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await expect(page.getByLabel('Назва дошки')).toHaveValue('Ранкова рутина');
    const steps = [
      'прокинутися',
      'туалет',
      'мити руки',
      'одягнутися',
      'сніданок',
      'чистити зуби',
      'йти до школи',
    ];
    const expectCards = async () => {
      for (const [i, step] of steps.entries()) {
        await expect(
          page.getByRole('button', { name: new RegExp(`^Картка ${i + 1}\\W+${step}`, 'i') }),
        ).toBeVisible();
      }
    };
    await expectCards();
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.reload();
    await expectCards();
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

  test('workbook strips fill one portrait sheet and remember the copy count', async ({ page }) => {
    const editor = await createFirstThenBoard(page);
    await page.goto(editor.replace('/edit', '/print'));
    const format = page.getByRole('combobox', { name: 'Формат друку' });
    await expect(format).toHaveValue('a4');
    await format.selectOption({ label: 'Смужка для зошита' });
    const strips = page.locator('.workbook-strip');
    await expect(strips).toHaveCount(3);
    await expect(strips.first()).toHaveCSS('outline-style', 'dashed');
    const copies = page.getByRole('combobox', { name: 'Кількість копій на аркуші' });
    await copies.selectOption('2');
    await expect(strips).toHaveCount(2);
    await page.reload();
    await expect(format).toHaveValue('workbook');
    await expect(copies).toHaveValue('2');
    await page.emulateMedia({ media: 'print' });
    const sheets = page.locator('.print-sheet');
    await expect(sheets).toHaveCount(1);
    await expect(sheets.locator('.attribution-text')).toContainText('ARASAAC');
    expect(await sheets.evaluate((el) => el.clientWidth < el.clientHeight)).toBe(true);
    expect(
      await strips.first().evaluate((el) => (el.getBoundingClientRect().width * 25.4) / 96),
    ).toBeCloseTo(160, 1);
  });

  test('whiteboard prints a landscape board or one or two separate cards per sheet', async ({
    page,
  }) => {
    const editor = await createFirstThenBoard(page);
    await addCard(page, 1, 'пити', 'пити');
    await addCard(page, 2, 'їсти', 'їсти');
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.goto(editor.replace('/edit', '/print'));
    const format = page.getByRole('combobox', { name: 'Формат друку' });
    await format.selectOption({ label: 'Для дошки (великий)' });
    const sheets = page.locator('.print-sheet');
    await expect(sheets).toHaveCount(1);
    await expect(sheets.locator('.arrow')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Кожна картка окремо' }).check();
    await expect(sheets).toHaveCount(2);
    await page.emulateMedia({ media: 'print' });
    // The shell must also start on the named page or Chromium adds a blank portrait sheet.
    await expect(page.locator('html')).toHaveCSS('page', 'whiteboard');
    for (const sheet of await sheets.all()) {
      expect(await sheet.evaluate((el) => el.clientWidth > el.clientHeight)).toBe(true);
      await expect(sheet.locator('.crop-mark')).toHaveCount(4);
      await expect(sheet.locator('.attribution-text')).toContainText('ARASAAC');
      await expect(sheet.locator('.symbol-card')).toHaveCount(1);
      await expect(sheet.locator('img')).toHaveAttribute('crossorigin', 'anonymous');
    }
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('combobox', { name: 'Карток на аркуші' }).selectOption({ label: '2' });
    await expect(sheets).toHaveCount(1);
    await expect(sheets.locator('.cell.cut-outline')).toHaveCount(2);
    await format.selectOption('a4');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('html')).toHaveCSS('page', 'auto');
    expect(await sheets.evaluate((el) => el.clientWidth < el.clientHeight)).toBe(true);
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

  test('settings: backup export downloads a JSON file with the saved boards', async ({ page }) => {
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

test('Now/Next keeps both captions inside the stage across screen sizes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Розклад/ }).click();
  await page.getByRole('button', { name: 'Зараз і далі' }).click();
  const labels = ['йти до школи', 'роздягнутися', 'ранкове коло', 'читати книгу', 'зібрати речі'];
  for (const [i, label] of labels.entries()) {
    await addCard(page, i + 1, 'пити', 'пити');
    // These steps share one pictogram, so set the caption on each board item.
    await page.getByRole('button', { name: new RegExp(`^Картка ${i + 1}\\b`) }).click();
    await page.getByLabel('Підпис на цій дошці').fill(label);
    await page.getByRole('dialog').getByRole('button', { name: 'Готово' }).click();
  }
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  const stage = page.locator('.now-next-stage');
  const cards = stage.locator('.symbol-card');
  await expect(stage.locator('.card-label')).toHaveText(labels.slice(0, 2));
  await page.evaluate(() => document.fonts.ready);
  for (const viewport of [
    { width: 667, height: 320 },
    { width: 375, height: 667 },
    { width: 360, height: 740 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    const size = `${viewport.width}×${viewport.height}`;
    const bounds = await stage.boundingBox();
    expect(bounds).not.toBeNull();
    expect.soft(await stage.evaluate((el) => el.scrollHeight - el.clientHeight), size).toBe(0);
    for (const card of await cards.all()) {
      const label = card.locator('.card-label');
      await expect(label).toBeVisible();
      const box = await label.boundingBox();
      expect(box).not.toBeNull();
      const context = `${size} ${await label.innerText()}`;
      expect.soft(box!.x, context).toBeGreaterThanOrEqual(bounds!.x);
      expect.soft(box!.y, context).toBeGreaterThanOrEqual(bounds!.y);
      expect.soft(box!.x + box!.width, context).toBeLessThanOrEqual(bounds!.x + bounds!.width);
      expect.soft(box!.y + box!.height, context).toBeLessThanOrEqual(bounds!.y + bounds!.height);
      expect.soft(await card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
      expect.soft(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    }
    // On larger screens the progress strip can wrap.
    if (viewport.width > 640 && viewport.height > 480) continue;
    const strip = page.locator('.now-next-strip');
    const rows = await strip.evaluate(
      (el) => new Set([...el.children].map((child) => child.getBoundingClientRect().top)).size,
    );
    expect.soft(rows).toBe(1);
  }
});
