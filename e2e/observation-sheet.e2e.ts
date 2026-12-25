import type { Page } from '@playwright/test';
import type { Board } from '../src/app/core/models';
import { seedChildren } from './children-helpers';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';
import { KID_SESSION_KEY } from './kid-helpers';
import { type ScheduleStep, storeSchedule } from './own-schedule';
import { asFirefox, pdfPages, storePrintedBoards } from './print-boards';

const LABELS = [
  'мити руки',
  'одягнути теплу куртку, шапку й рукавиці',
  'сільськогосподарський',
  'снідати',
];
const what = (page: Page) => page.getByRole('combobox', { name: 'Що друкувати' });
const days = (page: Page) => page.getByRole('combobox', { name: 'Скільки днів' });
const sheets = (page: Page) => page.locator('app-observation-sheet .print-sheet');

async function store(page: Page, id: string, title: string, steps: ScheduleStep[]): Promise<void> {
  await page.goto('/');
  // The app makes the database: opened too early, it would have no tables.
  await page.getByRole('heading', { name: 'Мої дошки' }).waitFor();
  await storeSchedule(page, id, title, steps);
}

async function openSheet(page: Page, id: string): Promise<void> {
  await page.goto(`/board/${id}/print`);
  await what(page).selectOption('observation');
  await expect(sheets(page).first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
}

/** Everything on a printed sheet that sticks out of the room it has, and texts wider than planned. */
function cutParts(page: Page): Promise<string[]> {
  return sheets(page).evaluateAll((all) =>
    all.flatMap((sheet, i) => {
      const room = sheet.querySelector('.sheet-body')!.getBoundingClientRect();
      const parts = [...sheet.querySelectorAll('header, h2, .key li, tr, h3, .note-line')];
      const out = parts.filter((part) => {
        const box = part.getBoundingClientRect();
        return (
          box.top < room.top - 1 ||
          box.bottom > room.bottom + 1 ||
          box.left < room.left - 1 ||
          box.right > room.right + 1
        );
      });
      const planned = [...sheet.querySelectorAll<HTMLElement>('tr, header')].filter(
        (part) =>
          Math.abs(
            (part.getBoundingClientRect().height * 25.4) / 96 - parseFloat(part.style.height),
          ) > 0.6,
      );
      // Safari and Firefox draw half of the outer border outside the table, where the sheet cuts it.
      const table = sheet.querySelector('table')!.getBoundingClientRect();
      const border = table.left < room.left + 0.5 || table.right > room.right - 0.5;
      return [
        ...(border ? [`sheet ${i + 1}: the border of the table is cut`] : []),
        ...out.map((part) => `sheet ${i + 1}: ${part.tagName} outside`),
        ...planned.map((part) => `sheet ${i + 1}: ${part.tagName} not as high as planned`),
      ];
    }),
  );
}

for (const { count, expected } of [
  { count: 3, expected: 1 },
  { count: 10, expected: 1 },
  { count: 20, expected: 2 },
]) {
  test(`${count} steps print on ${expected} A4 at full size, nothing cut`, async ({ page }) => {
    await storePrintedBoards(page, [
      { id: 'day', type: 'schedule', count, title: 'Збираюся на прогулянку', labels: LABELS },
    ]);
    await openSheet(page, 'day');
    for (const columns of ['5', '10']) {
      await days(page).selectOption(columns);
      await expect(sheets(page)).toHaveCount(expected);
      // The head of the table is on every sheet, and every step is there once, in order.
      await expect(page.locator('thead .day')).toHaveCount(expected * Number(columns));
      await expect(page.locator('tbody .number')).toHaveText(
        Array.from({ length: count }, (_, i) => String(i + 1)),
      );
      await expect(page.locator('tbody td')).toHaveCount(count * Number(columns));
      await expect(page.locator('app-observation-sheet h3')).toHaveCount(1);
      expect(await pdfPages(page)).toEqual(Array(expected).fill({ mm: [210, 297], scale: 1 }));
      await page.emulateMedia({ media: 'print' });
      expect(await cutParts(page)).toEqual([]);
      expect(await brokenWords(page.locator('.word, h2'))).toEqual([]);
      await page.emulateMedia({ media: 'screen' });
    }
    // Firefox prints a shorter sheet: the same table has to fit there.
    expect(await asFirefox(page)).toBeGreaterThan(0);
    await page.emulateMedia({ media: 'print' });
    expect(await cutParts(page)).toEqual([]);
  });
}

test('in the contrast theme the frame of the sheet cuts nothing', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('vs-ua-theme', 'contrast'));
  await storePrintedBoards(page, [
    { id: 'day', type: 'schedule', count: 20, title: 'Мій день', labels: LABELS },
  ]);
  await openSheet(page, 'day');
  for (const columns of ['5', '10']) {
    await days(page).selectOption(columns);
    for (const media of ['screen', 'print'] as const) {
      await page.emulateMedia({ media });
      expect(await cutParts(page)).toEqual([]);
    }
    await page.emulateMedia({ media: 'screen' });
  }
  await asFirefox(page);
  await page.emulateMedia({ media: 'print' });
  expect(await cutParts(page)).toEqual([]);
});

test('the usual plan prints, and the sheet changes nothing in the board', async ({ page }) => {
  await store(page, 'plan', 'Після школи', [
    { label: 'обідати', photo: true, done: true },
    { label: 'гуляти', photo: true, cancelled: true },
    { label: 'малювати', photo: true, replaces: true },
  ]);
  const stored = () =>
    page.evaluate(
      () =>
        new Promise<Board>((resolve, reject) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const get = open.result.transaction('boards').objectStore('boards').get('plan');
            get.onsuccess = () => (open.result.close(), resolve(get.result));
          };
        }),
    );
  const { updatedAt, items } = await stored();
  await openSheet(page, 'plan');
  await expect(page.locator('.word')).toHaveText(['обідати', 'гуляти']);
  await expect(page.getByText('Застосунок цих позначок не зберігає.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Місця для липучок' })).toHaveCount(0);
  await expect(page.locator('app-print-hint')).toContainText('формат A4, книжкову орієнтацію');
  await days(page).selectOption('10');
  await page.reload();
  await expect(page.locator('app-print-sheet').first()).toBeVisible();
  await expect(page.locator('app-observation-sheet')).toHaveCount(0);
  expect(await stored()).toMatchObject({ updatedAt, items });
});

test('the child’s name prints only when asked, clear of the notes', async ({ page }) => {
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
    [page.locator('.note-line').last(), name].map(async (part) => (await part.boundingBox())!),
  );
  expect(line.y + line.height).toBeLessThanOrEqual(box.y);
  expect(await cutParts(page)).toEqual([]);
});

test('only a schedule with steps offers the sheet, a landscape one prints it portrait', async ({
  page,
}) => {
  await storePrintedBoards(page, [
    { id: 'choice', type: 'choice', count: 2 },
    { id: 'empty', type: 'schedule', count: 0 },
    { id: 'wide', type: 'schedule', count: 4, style: { printFormat: 'whiteboard' } },
    { id: 'small', type: 'schedule', count: 4, style: { paperSize: 'a5' } },
  ]);
  for (const id of ['choice', 'empty']) {
    await page.goto(`/board/${id}/print`);
    await expect(page.locator('app-print-sheet').first()).toBeVisible();
    await expect(what(page)).toHaveCount(0);
  }
  for (const [id, mm] of [
    ['wide', [297, 210]],
    ['small', [148, 210]],
  ] as const) {
    await openSheet(page, id);
    expect(await pdfPages(page)).toEqual([{ mm: [210, 297], scale: 1 }]);
    // Back on the child's schedule, its own paper is back too.
    await what(page).selectOption('board');
    await expect(page.locator('app-board-print-pages')).toBeVisible();
    expect((await pdfPages(page))[0]).toEqual({ mm, scale: 1 });
  }
});

test('a child session never reaches the sheet', async ({ page }) => {
  await store(page, 'day', 'Ранок', [{ label: 'снідати', photo: true }]);
  await page.goto('/board/day/show');
  await expect(page.locator('app-schedule-board')).toBeVisible();
  await expect(page.getByText('Аркуш спостереження')).toHaveCount(0);
  await page.evaluate((key) => sessionStorage.setItem(key, '1'), KID_SESSION_KEY);
  await page.goto('/board/day/print');
  await expect(page).toHaveURL(/\/kid$/);
  await expect(what(page)).toHaveCount(0);
});

test.describe('320 px with 200 % text', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('the page of the sheet does not scroll sideways', async ({ page }) => {
    await store(page, 'day', 'Ранок', [{ label: 'снідати', photo: true }]);
    await openSheet(page, 'day');
    expect(await horizontalOverflow(page)).toBe(0);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await expect.poll(() => horizontalOverflow(page)).toBe(0);
  });
});
