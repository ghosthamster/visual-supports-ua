import { inflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { COLOUR_PNG, expect, test } from './fixtures';

const SIZES = ['S', 'M', 'L', 'XL'] as const;
const ORIENTATIONS = ['vertical', 'horizontal'] as const;

interface Variant {
  id: string;
  size: (typeof SIZES)[number];
  orientation: (typeof ORIENTATIONS)[number];
  done: boolean;
  headings: boolean;
}

const BOTH = [false, true];

/** All in high contrast: its thicker borders make every sheet taller than the ordinary colours. */
const variantsOf = (orientation: Variant['orientation']): Variant[] =>
  SIZES.flatMap((size) =>
    BOTH.flatMap((done) =>
      BOTH.map((headings) => ({
        id: [size, orientation, done ? 'done' : 'plain', headings ? 'headings' : 'bare'].join('-'),
        size,
        orientation,
        done,
        headings,
      })),
    ),
  );

/** Both wrap to two lines on paper. */
const LONG_TITLE = 'Дуже довга назва розкладу для укриття під час повітряної тривоги в нашій школі';
const LONG_LABEL = 'взяти з собою теплу ковдру';

/** Stores a full schedule (10 steps, with pictures) for every variant, copied from a real one. */
async function storeVariants(page: Page, variants: Variant[], long: boolean): Promise<void> {
  // Real pictograms are bigger than a printed card. The tiny default fixture never stretches one.
  await page.route('https://static.arasaac.org/**', (route) =>
    route.fulfill({
      body: COLOUR_PNG,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.goto('/shelter');
  await page.getByRole('button', { name: 'Створити набір' }).click();
  await expect(page.getByRole('link', { name: /^Розклад / })).toBeVisible();
  await page.evaluate(
    ({ variants, title, label }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('boards', 'readwrite');
          const store = tx.objectStore('boards');
          const read = store.getAll();
          read.onsuccess = () => {
            const board = read.result[0];
            for (const v of variants) {
              store.put({
                ...board,
                id: v.id,
                ...(title ? { title } : {}),
                items: Array.from({ length: 10 }, (_, i) => ({
                  ...board.items[i % board.items.length],
                  ...(label ? { label } : {}),
                  ...(v.headings ? { heading: `Крок ${i + 1}` } : {}),
                })),
                style: {
                  ...board.style,
                  symbolSize: v.size,
                  orientation: v.orientation,
                  showDoneColumn: v.done,
                  highContrast: true,
                },
              });
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    { variants, title: long ? LONG_TITLE : '', label: long ? LONG_LABEL : '' },
  );
}

/** What is wrong with the sheets as printed: a frame off the paper, or a card over its neighbour. */
function printFaults(page: Page): Promise<string[]> {
  return page.locator('.print-sheet').evaluateAll((sheets) =>
    sheets.flatMap((sheet, index) => {
      const faults: string[] = [];
      const check = (what: string, px: number) => {
        const mm = Math.round((px * 254) / 96) / 10;
        if (mm > 0.1) faults.push(`sheet ${index + 1}: ${what} by ${mm} mm`);
      };
      const box = (el: Element) => el.getBoundingClientRect();
      const body = box(sheet.querySelector('.sheet-body')!);
      check(
        'frame off the sheet',
        box(sheet.querySelector('.schedule-board')!).bottom - body.bottom,
      );
      for (const card of sheet.querySelectorAll('.symbol-card')) {
        const row = card.closest('.schedule-row, .schedule-col')!;
        check('card out of its row', box(card).bottom - box(row).bottom);
        const label = card.querySelector('.card-label');
        if (label) check('label out of its card', box(label).bottom - box(card).bottom);
      }
      return [...new Set(faults)];
    }),
  );
}

for (const orientation of ORIENTATIONS) {
  for (const long of [false, true]) {
    const texts = long ? 'long' : 'short';
    test(`a ${orientation} schedule with ${texts} texts fits every printed sheet`, async ({
      page,
    }) => {
      test.slow(); // Opens 16 print pages.
      const variants = variantsOf(orientation);
      await storeVariants(page, variants, long);
      const faulty: Record<string, string[]> = {};
      for (const { id } of variants) {
        await page.emulateMedia({ media: 'screen' });
        await page.goto(`/board/${id}/print`);
        await expect(page.locator('.schedule-board').first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.emulateMedia({ media: 'print' });
        const faults = await printFaults(page);
        if (faults.length) faulty[id] = faults;
      }
      expect(faulty).toEqual({});
    });
  }
}

/**
 * Heights in mm of the pictures a Chromium PDF really draws. Its print engine can lay a card out
 * differently from the emulated print view, so what the page reports is not proof.
 */
function pdfPictureHeights(pdf: Buffer): number[] {
  const heights: number[] = [];
  for (const [, data] of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(data, 'latin1')).toString('latin1');
    } catch {
      continue; // Not a compressed stream.
    }
    // Only the vertical scale is followed: nothing on these sheets is rotated.
    let scale = 1;
    const saved: number[] = [];
    for (const [, state, matrix] of content.matchAll(
      /(?:^|\s)(?:([qQ])(?=\s|$)|((?:-?[\d.]+\s+){6})cm(?=\s|$)|\/\S+ Do(?=\s|$))/g,
    )) {
      if (state === 'q') saved.push(scale);
      else if (state === 'Q') scale = saved.pop() ?? 1;
      else if (matrix) scale *= Number(matrix.trim().split(/\s+/)[3]);
      else heights.push((Math.abs(scale) * 25.4) / 72);
    }
  }
  // Hairlines are drawn as images too.
  return heights.filter((mm) => mm > 5);
}

test('on paper a two-line label shrinks the picture, not the card', async ({ page }) => {
  await storeVariants(
    page,
    ORIENTATIONS.flatMap((orientation) => variantsOf(orientation)),
    true,
  );
  for (const orientation of ORIENTATIONS) {
    await page.goto(`/board/M-${orientation}-done-bare/print`);
    await expect(page.locator('app-symbol-card img')).toHaveCount(10);
    await page.waitForLoadState('networkidle');
    const heights = pdfPictureHeights(
      await page.pdf({ preferCSSPageSize: true, printBackground: true }),
    );
    expect(heights, orientation).toHaveLength(10);
    // A 48 mm card less two lines of text; a stretched card draws them at 36 mm or more.
    expect(Math.max(...heights), orientation).toBeLessThan(33);
    expect(Math.min(...heights), orientation).toBeGreaterThan(25);
  }
});
