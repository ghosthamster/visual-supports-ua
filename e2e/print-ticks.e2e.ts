import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';
import { type ScheduleStep, storeSchedule } from './own-schedule';
import { pdfPages } from './print-boards';

const box = (page: Page) => page.getByRole('checkbox', { name: 'Позначки виконаного' });
const sheets = (page: Page) => page.locator('app-print-sheet');
const ticks = (page: Page) => page.locator('app-print-sheet .done-overlay');
const steps = (done: number, count: number): ScheduleStep[] =>
  Array.from({ length: count }, (_, i) => ({
    label: `крок ${i + 1}`,
    photo: true,
    done: i < done,
  }));

async function open(page: Page): Promise<void> {
  await page.goto('/');
  // The app makes the database: opened too early, it would have no tables.
  await page.getByRole('heading', { name: 'Мої дошки' }).waitFor();
}

/** Where every card is on the printed sheets. */
async function cards(page: Page): Promise<number[][]> {
  await page.emulateMedia({ media: 'print' });
  const places = await page.locator('app-print-sheet app-symbol-card').evaluateAll((all) =>
    all.map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return [x, y, width, height].map(Math.round);
    }),
  );
  await page.emulateMedia({ media: 'screen' });
  return places;
}

test('a ticked schedule prints as before, or as new on the same sheets', async ({ page }) => {
  await open(page);
  await storeSchedule(page, 'day', 'Ранок', steps(3, 9));
  await page.goto('/board/day/print');
  await expect(box(page)).toBeChecked();
  await expect(ticks(page)).toHaveCount(3);
  const before = { pdf: await pdfPages(page), cards: await cards(page) };
  expect(before.pdf.length).toBeGreaterThan(1);
  expect(before.cards).toHaveLength(9);

  await box(page).uncheck();
  await expect(ticks(page)).toHaveCount(0);
  await expect(page.locator('app-print-sheet .is-done')).toHaveCount(0);
  await expect(page.locator('app-print-sheet .card-image').first()).toHaveCSS('opacity', '1');
  expect({ pdf: await pdfPages(page), cards: await cards(page) }).toEqual(before);

  // It is a choice for this print only: the board keeps its ticks.
  await page.reload();
  await expect(box(page)).toBeChecked();
  await expect(ticks(page)).toHaveCount(3);
});

test('only a board that prints something ticked offers it', async ({ page }) => {
  await open(page);
  await storeSchedule(page, 'day', 'Ранок', steps(1, 4));
  await storeSchedule(page, 'fresh', 'Вечір', steps(0, 4));
  await storeSchedule(page, 'choice', 'Перерва', steps(1, 2), 'choice');
  await storeSchedule(page, 'first', 'Спершу зошит', steps(1, 2), 'firstThen');
  for (const id of ['choice', 'first']) {
    await page.goto(`/board/${id}/print`);
    await expect(ticks(page)).toHaveCount(1);
    await box(page).uncheck();
    await expect(ticks(page)).toHaveCount(0);
  }
  await page.goto('/board/fresh/print');
  await expect(sheets(page).first()).toBeVisible();
  await expect(box(page)).toHaveCount(0);

  await page.goto('/board/day/print');
  await expect(box(page)).toBeVisible();
  await page.getByRole('combobox', { name: 'Що друкувати' }).selectOption('observation');
  await expect(box(page)).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Що друкувати' }).selectOption('board');
  await expect(box(page)).toBeVisible();
  // The strip never prints ticks.
  await page.getByRole('combobox', { name: 'Формат друку' }).selectOption('workbook');
  await expect(page.locator('.workbook-strip').first()).toBeVisible();
  await expect(box(page)).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('one choice for several boards, on the same sheets', async ({ page }) => {
    await open(page);
    await storeSchedule(page, 'day', 'Ранок', steps(2, 4));
    await storeSchedule(page, 'choice', 'Перерва', steps(1, 2), 'choice');
    await page.goto('/board/print?id=day&id=choice');
    await expect(ticks(page)).toHaveCount(3);
    expect(await horizontalOverflow(page)).toBe(0);
    const before = await pdfPages(page);
    expect(before).toEqual(Array(before.length).fill({ mm: [210, 297], scale: 1 }));
    await box(page).uncheck();
    await expect(ticks(page)).toHaveCount(0);
    expect(await pdfPages(page)).toEqual(before);
  });
});
