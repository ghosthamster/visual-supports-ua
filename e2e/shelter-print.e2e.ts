import type { Page } from '@playwright/test';
import { damagedLabels, expect, horizontalOverflow, test } from './fixtures';

/** The size of every page of a Chromium PDF, in order: 'portrait' or 'landscape'. */
function pdfPages(pdf: Buffer): string[] {
  const boxes = pdf.toString('latin1').matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g);
  return [...boxes].map(([, w, h]) => (Number(w) > Number(h) ? 'landscape' : 'portrait'));
}

async function openPrint(page: Page): Promise<void> {
  await page.goto('/shelter');
  await page.getByRole('button', { name: 'Створити набір' }).click();
  await page.getByRole('link', { name: 'Надрукувати весь набір' }).click();
  await page.waitForURL(/\/shelter\/print$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Друк набору' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(5);
}

/** Every sheet on the page is one PDF page: no blank page, and no two sheets sharing one. */
async function expectPdfMatchesSheets(page: Page): Promise<string[]> {
  const sheets = await page.locator('.print-sheet').count();
  await expect(page.locator('.go')).toContainText(`Разом: ${sheets} `);
  await page.emulateMedia({ media: 'print' });
  const pages = pdfPages(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  await page.emulateMedia({ media: 'screen' });
  expect(pages).toHaveLength(sheets);
  return pages;
}

test.describe('the shelter pack in one print job', () => {
  test('prints every part, each sheet on its own page', async ({ page }) => {
    await openPrint(page);
    await expect(page.locator('app-board-print-pages .print-sheet').first()).toBeVisible();
    await expect(page.locator('app-talk-print .print-sheet')).toBeVisible();
    expect(await damagedLabels(page, 'app-talk-print .paper-cell span')).toEqual([]);
    await expect(page.locator('app-scale-poster .poster-level')).toHaveCount(5);
    await expect(page.locator('app-story-sheets')).toHaveCount(2);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(new Set(await expectPdfMatchesSheets(page))).toEqual(new Set(['portrait']));

    await page.evaluate(() => {
      window.print = () => document.body.setAttribute('data-printed', 'yes');
    });
    await page.getByRole('button', { name: 'Друкувати' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');
  });

  test('prints only the ticked parts, and nothing when none is ticked', async ({ page }) => {
    await openPrint(page);
    await page.getByRole('checkbox', { name: /^Розклад/ }).uncheck();
    await page.getByRole('checkbox', { name: /^Дошка спілкування/ }).uncheck();
    await page.getByRole('checkbox', { name: /^Історія 2/ }).uncheck();
    await expect(page.locator('app-board-print-pages, app-talk-print')).toHaveCount(0);
    await expect(page.locator('app-story-sheets')).toHaveCount(1);
    const before = (await expectPdfMatchesSheets(page)).length;
    await page.getByLabel('Сторінок історії на аркуші').selectOption('1');
    expect((await expectPdfMatchesSheets(page)).length).toBeGreaterThan(before);

    await page.getByRole('checkbox', { name: /^Шкала/ }).uncheck();
    await page.getByRole('checkbox', { name: /^Історія 1/ }).uncheck();
    await expect(page.getByText('Нічого не вибрано.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Друкувати' })).toBeDisabled();
  });

  test('a landscape schedule keeps the other parts upright', async ({ page }) => {
    await openPrint(page);
    await page.getByRole('link', { name: '← До укриття' }).click();
    await page.locator('details.more summary').click();
    await page.getByRole('link', { name: /^Друк: Розклад/ }).click();
    await page.getByLabel('Формат друку').selectOption('whiteboard');
    await expect(page.locator('.sheet--landscape').first()).toBeVisible();
    await page.goBack();
    await page.getByRole('link', { name: 'Надрукувати весь набір' }).click();
    await expect(page.locator('.sheet--landscape').first()).toBeVisible();
    const wide = await page.locator('.sheet--landscape').count();
    const pages = await expectPdfMatchesSheets(page);
    expect(pages.slice(0, wide).every((side) => side === 'landscape')).toBe(true);
    expect(pages.slice(wide).every((side) => side === 'portrait')).toBe(true);
  });

  test('without a pack it says so and leads back', async ({ page }) => {
    await page.goto('/shelter/print');
    await expect(page.getByText('У наборі ще нічого немає.')).toBeVisible();
    await expect(page.locator('.print-sheet')).toHaveCount(0);
    await page.getByRole('link', { name: '← До укриття' }).click();
    await page.waitForURL(/\/shelter$/);
  });

  for (const width of [320, 390]) {
    test(`fits a ${width}px phone`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openPrint(page);
      await expect.poll(() => horizontalOverflow(page)).toBe(0);
    });
  }
});
