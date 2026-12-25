import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';
import { storeSchedule } from './own-schedule';
import { asFirefox, pdfPages, printedBoxes, storePrintedBoards } from './print-boards';

const LABELS = [
  'мити руки',
  'одягнути теплу куртку, шапку й рукавиці',
  'сільськогосподарський',
  'снідати',
];
const what = (page: Page) => page.getByRole('combobox', { name: 'Що друкувати' });
const sheets = (page: Page) => page.locator('app-my-day-sheet .print-sheet');

async function openSheet(page: Page, id: string): Promise<void> {
  await page.goto(`/board/${id}/print`);
  await what(page).selectOption('myDay');
  await expect(sheets(page).first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
}

/** Parts that stick out of their sheet, and what sticks out of a card or meets its box to tick. */
function cutParts(page: Page): Promise<string[]> {
  return sheets(page).evaluateAll((all) =>
    all.flatMap((sheet, i) => {
      const inside = (outer: DOMRect, inner: DOMRect) =>
        inner.top >= outer.top - 1 &&
        inner.bottom <= outer.bottom + 1 &&
        inner.left >= outer.left - 1 &&
        inner.right <= outer.right + 1;
      const box = (part: Element) => part.getBoundingClientRect();
      const room = box(sheet.querySelector('.sheet-body')!);
      const parts = [...sheet.querySelectorAll('header, header *, li, section, h3, .tell')];
      const cards = [...sheet.querySelectorAll('li')].filter((card) => {
        const word = card.querySelector('.word')!;
        const mark = card.querySelector('.mark');
        return (
          [...card.querySelectorAll('span')].some((part) => !inside(box(card), box(part))) ||
          (mark && box(word).bottom > box(mark).top + 1)
        );
      });
      return [
        ...parts.filter((part) => !inside(room, box(part))).map((part) => part.tagName),
        ...cards.map((card) => `card ${card.textContent}`),
      ].map((part) => `sheet ${i + 1}: ${part}`);
    }),
  );
}

for (const { count, perSheet, pictureMm } of [
  { count: 3, perSheet: [3], pictureMm: 50 },
  { count: 8, perSheet: [8], pictureMm: 36 },
  { count: 10, perSheet: [10], pictureMm: 28 },
  { count: 14, perSheet: [8, 6], pictureMm: 44 },
]) {
  test(`${count} steps print on ${perSheet.length} A4 at full size, nothing cut`, async ({
    page,
  }) => {
    await storePrintedBoards(page, [{ id: 'day', type: 'schedule', count, labels: LABELS }]);
    await openSheet(page, 'day');
    await expect(sheets(page)).toHaveCount(perSheet.length);
    for (const [i, cards] of perSheet.entries())
      await expect(sheets(page).nth(i).locator('li')).toHaveCount(cards);
    await expect(page.locator('app-my-day-sheet .number')).toHaveText(
      Array.from({ length: count }, (_, i) => String(i + 1)),
    );
    await expect(page.locator('app-my-day-sheet .box')).toHaveCount(count);
    await expect(page.getByRole('heading', { name: 'Мені сподобалось' })).toHaveCount(1);
    await expect(page.getByText('Що розповісти вдома')).toHaveCount(1);
    expect(await pdfPages(page)).toEqual(Array(perSheet.length).fill({ mm: [210, 297], scale: 1 }));
    await page.emulateMedia({ media: 'print' });
    const check = async () => {
      expect(await cutParts(page)).toEqual([]);
      expect(await brokenWords(page.locator('app-my-day-sheet .word'))).toEqual([]);
      for (const { widthMm, heightMm } of await printedBoxes(page, 'app-my-day-sheet .picture')) {
        expect(widthMm).toBeGreaterThanOrEqual(pictureMm);
        expect(heightMm).toBe(widthMm);
      }
      for (const { widthMm } of await printedBoxes(page, 'app-my-day-sheet .box'))
        expect(widthMm).toBeCloseTo(9, 0);
    };
    await check();
    // Firefox prints a shorter sheet: the same cards have to fit there.
    expect(await asFirefox(page)).toBeGreaterThan(0);
    await check();
  });
}

test('shows the change of this day, no ticks of the app, and stores nothing', async ({ page }) => {
  await page.goto('/');
  // The app makes the database: opened too early, it would have no tables.
  await page.getByRole('heading', { name: 'Мої дошки' }).waitFor();
  await storeSchedule(page, 'plan', 'Після школи', [
    { label: 'обідати', photo: true, done: true },
    { label: 'гуляти', photo: true, cancelled: true },
    { label: 'малювати', photo: true, replaces: true },
    { label: 'порожньо' },
  ]);
  const stored = () =>
    page.evaluate(
      () =>
        new Promise<unknown>((resolve, reject) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const get = open.result.transaction('boards').objectStore('boards').get('plan');
            get.onsuccess = () => (open.result.close(), resolve(get.result));
          };
        }),
    );
  const before = await stored();
  await openSheet(page, 'plan');
  await expect(page.locator('app-my-day-sheet .word')).toHaveText([
    'обідати',
    'гуляти',
    'малювати',
  ]);
  await expect(page.locator('app-my-day-sheet .number')).toHaveText(['1', '–', '2']);
  // What did not happen cannot be ticked.
  await expect(page.locator('app-my-day-sheet .box')).toHaveCount(2);
  await expect(page.locator('app-my-day-sheet li').nth(1)).toContainText('Скасовано');
  await expect(page.locator('app-my-day-sheet img')).toHaveCount(3);
  await expect(page.getByRole('checkbox', { name: 'Місця для липучок' })).toHaveCount(0);
  await expect(page.getByText('Позначте ручкою, що дитина сьогодні робила')).toBeVisible();
  await page.reload();
  await expect(page.locator('app-print-sheet').first()).toBeVisible();
  await expect(page.locator('app-my-day-sheet')).toHaveCount(0);
  expect(await stored()).toEqual(before);
});

test('the child’s name prints only when asked, clear of the last line', async ({ page }) => {
  await seedChildren(page, {
    children: { m: 'Марійка' },
    pictures: { p1: 'мити руки' },
    boards: [{ id: 'day', title: 'Ранок', child: 'm', symbols: Array(10).fill('p1') }],
  });
  await openSheet(page, 'day');
  const name = page.locator('.owner');
  await expect(name).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Надрукувати ім’я дитини' }).check();
  await expect(name).toHaveText('Марійка');
  await page.emulateMedia({ media: 'print' });
  const [line, box] = await Promise.all(
    [page.locator('.tell .line'), name].map(async (part) => (await part.boundingBox())!),
  );
  expect(line.y + line.height).toBeLessThanOrEqual(box.y);
});

test('a landscape or small schedule still goes home on a portrait A4', async ({ page }) => {
  await storePrintedBoards(page, [
    { id: 'wide', type: 'schedule', count: 4, style: { printFormat: 'whiteboard' } },
    { id: 'small', type: 'schedule', count: 4, style: { paperSize: 'a5', fontFamily: 'Andika' } },
  ]);
  for (const id of ['wide', 'small']) {
    await openSheet(page, id);
    expect(await pdfPages(page)).toEqual([{ mm: [210, 297], scale: 1 }]);
    await page.emulateMedia({ media: 'print' });
    expect(await cutParts(page)).toEqual([]);
    await page.emulateMedia({ media: 'screen' });
  }
});

test('a text that fits on no sheet leaves the box to tick in its card', async ({ page }) => {
  await storePrintedBoards(page, [
    { id: 'endless', type: 'schedule', count: 4, labels: [...LABELS.slice(0, 3), 'щ'.repeat(900)] },
  ]);
  await openSheet(page, 'endless');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('app-my-day-sheet .box')).toHaveCount(4);
  expect(await cutParts(page)).toEqual([]);
});

test.describe('320 px with 200 % text', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('the page of the sheet does not scroll sideways', async ({ page }) => {
    await storePrintedBoards(page, [{ id: 'day', type: 'schedule', count: 8, labels: LABELS }]);
    await openSheet(page, 'day');
    expect(await horizontalOverflow(page)).toBe(0);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await expect.poll(() => horizontalOverflow(page)).toBe(0);
  });
});
