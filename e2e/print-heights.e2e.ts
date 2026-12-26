import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  asFirefox,
  openPrinted,
  pdfPageCount,
  type PrintedBoard,
  storePrintedBoards,
} from './print-boards';

/*
 * Firefox raises the page margin to what the printer cannot print, so there the sheets are shorter
 * (`print-sheet.scss`). In Chromium these tests turn those rules on; in Firefox they are always on.
 */

const wide = { printFormat: 'whiteboard' } as const;
const header = 'Спочатку робота, а потім відпочинок разом із друзями на вулиці біля школи';
/** The fullest boards of every type. */
const BOARDS: PrintedBoard[] = [
  { id: 'first', type: 'firstThen', count: 3, header, style: { highContrast: true } },
  { id: 'steps', type: 'schedule', count: 10, headings: true, style: { symbolSize: 'L' } },
  { id: 'small', type: 'schedule', count: 10, headings: true, style: { symbolSize: 'S' } },
  { id: 'words', type: 'firstThen', count: 3, header, style: { wordsOnly: true } },
  {
    id: 'steps-words',
    type: 'schedule',
    count: 10,
    headings: true,
    style: { symbolSize: 'L', wordsOnly: true },
  },
  { id: 'choice', type: 'choice', count: 4, header, style: { symbolSize: 'XL' } },
  { id: 'tokens', type: 'token', count: 10 },
  { id: 'strips', type: 'schedule', count: 10, style: { printFormat: 'workbook' } },
  { id: 'wide', type: 'schedule', count: 8, style: wide },
  { id: 'wide-token', type: 'token', count: 10, style: wide },
  { id: 'wide-cards', type: 'choice', count: 4, style: { ...wide, printCardMode: 'cards2' } },
];

/** Printed sizes in mm, and what of the cards does not fit into its sheet. */
function sheets(page: Page) {
  return page.locator('.print-sheet').evaluateAll((elements) => {
    const mm = (px: number) => Math.round((px * 25.4) / 96);
    const size = (el: Element) => {
      const { width, height } = el.getBoundingClientRect();
      return `${mm(width)}×${mm(height)}`;
    };
    return elements.map((sheet) => {
      const body = sheet.querySelector('.sheet-body')!.getBoundingClientRect();
      const cards = [...sheet.querySelectorAll('.symbol-card, .cutout-cell, .workbook-strip')];
      return {
        size: size(sheet),
        cards: cards.map(size).join(),
        cut: cards.filter((card) => {
          const box = card.getBoundingClientRect();
          return (
            box.bottom > body.bottom + 1 ||
            box.top < body.top - 1 ||
            box.left < body.left - 1 ||
            box.right > body.right + 1
          );
        }).length,
      };
    });
  });
}

for (const landscape of [false, true]) {
  const boards = BOARDS.filter(({ style }) => (style?.printFormat === 'whiteboard') === landscape);
  const [size, short] = landscape ? ['277×188', '277×184'] : ['190×275', '190×269'];

  test(`${size} mm sheets keep their size, and the ${short} ones of Firefox cut no card`, async ({
    page,
    browserName,
  }) => {
    const firefox = browserName === 'firefox';
    test.slow(); // Opens 3 or 8 print pages.
    await storePrintedBoards(page, boards);
    for (const { id } of boards) {
      await openPrinted(page, id);
      const usual = await sheets(page);
      expect
        .soft(new Set(usual.map((sheet) => sheet.size)), id)
        .toEqual(new Set([firefox ? short : size]));
      if (!firefox) expect.soft(await pdfPageCount(page), id).toBe(usual.length);

      expect(await asFirefox(page), id).toBeGreaterThan(0);
      const lower = await sheets(page);
      expect.soft(new Set(lower.map((sheet) => sheet.size)), id).toEqual(new Set([short]));
      expect
        .soft(
          lower.map(({ cut }) => cut),
          id,
        )
        .toEqual(lower.map(() => 0));
      expect
        .soft(
          lower.map(({ cards }) => cards),
          id,
        )
        .toEqual(usual.map(({ cards }) => cards));
    }
  });
}

test('turned sheets of a job of several boards cut no card in Firefox either', async ({
  page,
  browserName,
}) => {
  await storePrintedBoards(page, BOARDS);
  // A landscape sheet lies on its side, and its cards need 268 mm of the height.
  await page.goto('/board/print?' + BOARDS.map(({ id }) => `id=${id}`).join('&'));
  await expect(page.locator('.print-sheet').first()).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  const usual = await sheets(page);
  const sizes = browserName === 'firefox' ? ['190×269', '184×271'] : ['190×275', '188×275'];
  expect(new Set(usual.map(({ size }) => size))).toEqual(new Set(sizes));
  await asFirefox(page);
  const short = await sheets(page);
  expect(new Set(short.map(({ size }) => size))).toEqual(new Set(['190×269', '184×271']));
  expect(short.map(({ cut }) => cut)).toEqual(short.map(() => 0));
  expect(short.map(({ cards }) => cards)).toEqual(usual.map(({ cards }) => cards));
});

test('card sets keep the card size that the page names, in Firefox too', async ({ page }) => {
  await page.goto('/sets/emotions');
  for (const [name, width, height] of [
    ['S (4×6)', 42, 39],
    ['M (3×4)', 56, 59],
    ['L (2×3)', 84, 79],
  ] as const) {
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('button', { name }).click();
    await page.emulateMedia({ media: 'print' });
    const card = () =>
      page
        .locator('.print-card')
        .first()
        .evaluate((el) => {
          const box = el.getBoundingClientRect();
          return [box.width, box.height].map((px) => (px * 25.4) / 96);
        });
    for (const firefox of [false, true]) {
      if (firefox) expect(await asFirefox(page)).toBeGreaterThan(0);
      const [w, h] = await card();
      expect(Math.abs(w - width), `${name} width ${w}`).toBeLessThan(1);
      expect(Math.abs(h - height), `${name} height ${h}`).toBeLessThan(1);
    }
    await page.reload();
  }
});
