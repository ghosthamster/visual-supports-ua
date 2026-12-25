import type { Page } from '@playwright/test';
import { damagedLabels, expect, horizontalOverflow, test } from './fixtures';
import {
  openPrinted,
  pdfPageCount,
  printedBoxes,
  storePrintedBoards,
  type PrintedBoard,
} from './print-boards';

// Only Chromium makes PDFs. In Firefox these tests check what is on the sheets.

const LONG_LABELS = ['образотворче мистецтво', 'взяти з собою теплу ковдру', 'температура'];

/** How much the A4 layout is scaled to fit A5. */
const A5_SCALE = 0.673;

test('A5 labels are 9 pt or more and whole, on cards of the same size', async ({ page }) => {
  test.slow(); // Opens 16 print pages.
  const boards: PrintedBoard[] = [
    { id: 'choice', type: 'choice', count: 3 },
    { id: 'choice-long', type: 'choice', count: 3, labels: LONG_LABELS },
    { id: 'choice-l', type: 'choice', count: 4, style: { symbolSize: 'L' } },
    {
      id: 'choice-contrast',
      type: 'choice',
      count: 3,
      style: { highContrast: true, fontFamily: 'Andika', labelPosition: 'above' },
    },
    { id: 'choice-lower', type: 'choice', count: 3, style: { letterCase: 'lower' } },
    { id: 'schedule', type: 'schedule', count: 4, headings: true, style: { showDoneColumn: true } },
    { id: 'token', type: 'token', count: 5 },
  ];
  await storePrintedBoards(
    page,
    boards.flatMap((board) => [
      board,
      { ...board, id: `${board.id}-a5`, style: { ...board.style, paperSize: 'a5' } },
    ]),
  );
  for (const { id } of boards) {
    await openPrinted(page, id);
    const a4 = await printedBoxes(page, '.symbol-card');
    await openPrinted(page, `${id}-a5`);
    const a5 = await printedBoxes(page, '.symbol-card');
    expect(a5, id).toHaveLength(a4.length);
    a5.forEach((card, i) => {
      expect(Math.abs(card.widthMm - a4[i].widthMm * A5_SCALE), id).toBeLessThan(0.3);
      expect(Math.abs(card.heightMm - a4[i].heightMm * A5_SCALE), id).toBeLessThan(0.3);
    });
    const small = (await printedBoxes(page, '.card-label, .card-heading')).filter((l) => l.pt < 9);
    expect(small, id).toEqual([]);
    expect(await damagedLabels(page, '.card-label'), id).toEqual([]);
  }
});

test('on the smallest A5 cards labels grow as far as the words allow', async ({ page }) => {
  test.slow(); // Opens 10 print pages.
  const style = { symbolSize: 'S', paperSize: 'a5' } as const;
  const labelsS = ['спілкування', 'конструктор', 'послухати музику', 'мити руки'];
  const contrast = { ...style, highContrast: true };
  const words: PrintedBoard[] = [
    { id: 'plain', type: 'choice', count: 4, labels: labelsS, style },
    { id: 'contrast', type: 'choice', count: 4, labels: labelsS, style: contrast },
    {
      id: 'contrast-andika',
      type: 'choice',
      count: 3,
      labels: LONG_LABELS,
      style: { ...contrast, fontFamily: 'Andika' },
    },
    {
      id: 'contrast-m',
      type: 'choice',
      count: 2,
      labels: ['перевдягнутися', 'фізкультура'],
      style: { ...contrast, symbolSize: 'M' },
    },
  ];
  await storePrintedBoards(page, [
    { id: 's', type: 'choice', count: 4, labels: ['вода', ...LONG_LABELS], style },
    ...words,
  ]);
  for (const { id } of words) {
    for (const textSize of [100, 150]) {
      await openPrinted(page, id);
      await page.addStyleTag({ content: `html { font-size: ${textSize}% !important; }` });
      expect(await damagedLabels(page, '.card-label'), `${id} ${textSize}%`).toEqual([]);
    }
  }
  await openPrinted(page, 's');
  const labels = await printedBoxes(page, '.card-label');
  expect(labels[0].pt).toBe(9);
  // 5.7 pt is the A4 size (8.5 pt) scaled to A5.
  for (const label of labels) expect(label.pt, label.text).toBeGreaterThan(5.9);
  expect(await damagedLabels(page, '.card-label')).toEqual([]);
});

/** The part of each sheet's height (without the footer) that its content takes: 1 is all of it. */
function sheetFill(page: Page): Promise<number[]> {
  return page.locator('.sheet-body').evaluateAll((bodies) =>
    bodies.map((body) => {
      const box = body.getBoundingClientRect();
      const ends = [...body.querySelectorAll('section')].map(
        (section) => section.getBoundingClientRect().bottom,
      );
      return (Math.max(...ends) - box.top) / box.height;
    }),
  );
}

test('first-then boards fill the sheet and cut nothing', async ({ page, browserName }) => {
  test.slow(); // Opens 7 print pages.
  const header = 'Дуже довга назва дошки для занять у нашому класі сьогодні';
  const boards: PrintedBoard[] = [
    { id: 'two', type: 'firstThen', count: 2 },
    { id: 'three', type: 'firstThen', count: 3, header: 'Наш день' },
    { id: 'long', type: 'firstThen', count: 3, header, labels: LONG_LABELS, headings: true },
    {
      id: 'contrast',
      type: 'firstThen',
      count: 2,
      header,
      labels: LONG_LABELS,
      style: { highContrast: true, fontFamily: 'Andika', labelPosition: 'above' },
    },
    { id: 'a5', type: 'firstThen', count: 3, labels: LONG_LABELS, style: { paperSize: 'a5' } },
    { id: 'a3', type: 'firstThen', count: 2, style: { paperSize: 'a3' } },
  ];
  const veryLong: PrintedBoard = {
    id: 'very-long',
    type: 'firstThen',
    count: 3,
    header,
    labels: ['йти до шкільної бібліотеки разом із вчителькою по нову книжку'],
    style: { highContrast: true, fontFamily: 'Andika', paperSize: 'a5' },
  };
  await storePrintedBoards(page, [...boards, veryLong]);
  await openPrinted(page, 'very-long');
  // As on the smaller cards before: 7 pt, and still a picture above the words.
  for (const { pt } of await printedBoxes(page, '.card-label'))
    expect(pt).toBeGreaterThanOrEqual(7);
  for (const picture of await printedBoxes(page, '.card-media')) {
    expect(picture.heightMm).toBeGreaterThan(12);
  }
  expect(await damagedLabels(page, '.card-label, .board-header')).toEqual([]);
  if (browserName === 'chromium') expect(await pdfPageCount(page)).toBe(1);

  for (const { id } of boards) {
    await openPrinted(page, id);
    const [fill] = await sheetFill(page);
    expect(fill, id).toBeGreaterThan(0.85);
    expect(fill, id).toBeLessThanOrEqual(1);
    expect(await damagedLabels(page, '.card-label, .card-heading, .board-header'), id).toEqual([]);
    const small = (await printedBoxes(page, '.card-label, .card-heading')).filter((l) => l.pt < 9);
    expect(small, id).toEqual([]);
    if (browserName === 'chromium') expect(await pdfPageCount(page), id).toBe(1);
  }

  // The teacher can go back to the board's own card size, and the choice stays.
  await page.emulateMedia({ media: 'screen' });
  await page.goto('/board/two/print');
  const fillSheet = page.getByLabel('Картки на весь аркуш');
  await expect(fillSheet).toBeChecked();
  await fillSheet.uncheck();
  await expect(page.locator('.fills-sheet')).toHaveCount(0);
  await expect
    .poll(async () => {
      await openPrinted(page, 'two');
      return (await printedBoxes(page, 'app-symbol-card')).map((card) => card.widthMm);
    })
    .toEqual([48, 48]);
});

test('a token board and its pieces share a sheet at their full size', async ({
  page,
  browserName,
}) => {
  test.slow(); // Opens 9 print pages.
  const long = { labels: LONG_LABELS, header: 'Я працюю, щоб отримати свою улюблену нагороду' };
  const boards: (PrintedBoard & { sheets: number })[] = [
    { id: 'three', type: 'token', count: 3, sheets: 1 },
    { id: 'five', type: 'token', count: 5, sheets: 1 },
    { id: 'five-xl', type: 'token', count: 5, style: { symbolSize: 'XL' }, ...long, sheets: 1 },
    {
      id: 'ten-l',
      type: 'token',
      count: 10,
      style: { symbolSize: 'L', highContrast: true },
      labels: LONG_LABELS,
      sheets: 1,
    },
    { id: 'five-a5', type: 'token', count: 5, style: { paperSize: 'a5' }, sheets: 1 },
    // At full size these need 263 mm of the 258 mm on a sheet.
    { id: 'ten-xl', type: 'token', count: 10, style: { symbolSize: 'XL' }, sheets: 2 },
  ];
  await storePrintedBoards(page, boards);
  for (const { id, count, style, sheets } of boards) {
    await openPrinted(page, id);
    await expect(page.locator('.print-sheet'), id).toHaveCount(sheets);
    for (const fill of await sheetFill(page)) expect(fill, id).toBeLessThanOrEqual(1);
    const scale = style?.paperSize === 'a5' ? A5_SCALE : 1;
    const pieces = await printedBoxes(page, '.cutout-token');
    expect(pieces).toHaveLength(count);
    for (const piece of pieces) expect(piece.widthMm, id).toBeCloseTo(25 * scale, 0);
    const [slot] = await printedBoxes(page, '.token-slot');
    expect(slot.widthMm, id).toBeCloseTo((count === 3 ? 32 : 28) * scale, 0);
    expect(await damagedLabels(page, '.card-label, .reward-heading, .cutout-title'), id).toEqual(
      [],
    );
    if (browserName === 'chromium') expect(await pdfPageCount(page), id).toBe(sheets);
  }
});

test('a schedule of 5 or more steps goes on one sheet when the teacher asks', async ({
  page,
  browserName,
}) => {
  test.slow(); // Opens 9 print pages.
  const boards: PrintedBoard[] = [
    { id: 'five', type: 'schedule', count: 5 },
    {
      id: 'ten',
      type: 'schedule',
      count: 10,
      headings: true,
      labels: LONG_LABELS,
      style: { symbolSize: 'XL', showDoneColumn: true, highContrast: true },
    },
    { id: 'ten-a5', type: 'schedule', count: 10, style: { paperSize: 'a5' } },
    { id: 'four', type: 'schedule', count: 4 },
  ];
  await storePrintedBoards(page, boards);
  const choice = page.getByLabel('Усі кроки на одному аркуші');
  for (const { id, count } of boards.slice(0, 3)) {
    await openPrinted(page, id);
    expect(await page.locator('.print-sheet').count(), id).toBeGreaterThan(1);
    await page.emulateMedia({ media: 'screen' });
    await expect(choice).not.toBeChecked();
    await choice.check();
    await expect(page.locator('.print-sheet')).toHaveCount(1);
    // The choice is stored with the board.
    await expect
      .poll(async () => {
        await openPrinted(page, id);
        return page.locator('.print-sheet').count();
      })
      .toBe(1);
    await expect(page.locator('.step-index')).toHaveText(
      Array.from({ length: count }, (_, i) => String(i + 1)),
    );
    for (const fill of await sheetFill(page)) expect(fill, id).toBeLessThanOrEqual(1);
    expect(await damagedLabels(page, '.card-label'), id).toEqual([]);
    if (browserName === 'chromium') expect(await pdfPageCount(page), id).toBe(1);
  }
  await openPrinted(page, 'five');
  // The cards are not cut smaller than on two sheets.
  expect((await printedBoxes(page, '.symbol-card'))[0]).toMatchObject({
    widthMm: 48,
    heightMm: 48,
  });

  await openPrinted(page, 'four');
  await expect(page.locator('.print-sheet')).toHaveCount(1);
  await expect(choice).toHaveCount(0);
});

for (const [width, textSize] of [
  [320, 100],
  [390, 100],
  [320, 150],
  [390, 150],
]) {
  test(`board print pages never scroll sideways at ${width}px, text ${textSize}%`, async ({
    page,
  }) => {
    test.slow(); // Opens 6 print pages.
    const style = { printFormat: 'whiteboard', printCardMode: 'cards1' } as const;
    const boards: PrintedBoard[] = [
      { id: 'first-then', type: 'firstThen', count: 2 },
      { id: 'schedule', type: 'schedule', count: 6 },
      { id: 'token', type: 'token', count: 10, style: { paperSize: 'a3' } },
      { id: 'choice', type: 'choice', count: 4, style: { printFormat: 'workbook' } },
      { id: 'landscape', type: 'schedule', count: 6, style },
    ];
    await storePrintedBoards(page, boards);
    await page.setViewportSize({ width, height: 700 });
    const overflow: Record<string, unknown> = {};
    for (const { id } of boards) {
      await page.goto(`/board/${id}/print`);
      await expect(page.locator('.print-sheet').first()).toBeVisible();
      await page.addStyleTag({ content: `html { font-size: ${textSize}% !important; }` });
      const scroll = await horizontalOverflow(page);
      const wide = await page
        .locator('.print-tools *, .print-options *')
        .evaluateAll((elements) =>
          elements
            .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth)
            .map((el) => el.tagName + el.textContent!.trim().slice(0, 20)),
        );
      if (scroll || wide.length) overflow[id] = { scroll, wide };
    }
    expect(overflow).toEqual({});
  });
}

const LONG_LEVEL = {
  label: 'Дуже голосно, як на стадіоні під час гри',
  description:
    'Голос такий сильний, що його чути в сусідніх класах, у коридорі та надворі біля школи, і всім навколо стає незручно.',
  strategy:
    'Зупиняюся, роблю три глибокі вдихи, показую картку «Перерва» і йду з дорослим у тихе місце, доки голос знову не стане спокійним. Потім повертаюся до класу.',
};

for (const orientation of ['vertical', 'horizontal'] as const) {
  test(`a ${orientation} scale poster is big, whole and on one sheet`, async ({
    page,
    browserName,
  }) => {
    await page.goto('/scales');
    await page.getByRole('button', { name: /^Мій голос/ }).click();
    await page.waitForURL(/\/scales\/[^/]+$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    const path = new URL(page.url()).pathname;
    for (const long of [false, true]) {
      await page.evaluate(
        ([id, orientation, level]) =>
          new Promise<void>((resolve, reject) => {
            const open = indexedDB.open('visual-supports-ua');
            open.onsuccess = () => {
              const tx = open.result.transaction('scales', 'readwrite');
              const store = tx.objectStore('scales');
              const read = store.get(id as string);
              read.onsuccess = () => {
                const scale = read.result;
                const levels = scale.levels.map((old: object) => ({
                  ...old,
                  ...(level as object),
                }));
                store.put({ ...scale, orientation, levels });
              };
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            };
          }),
        [path.split('/').pop()!, orientation, long ? LONG_LEVEL : {}] as const,
      );
      await page.emulateMedia({ media: 'screen' });
      await page.goto(`${path}/print`);
      await expect(page.locator('.poster-level')).toHaveCount(5);
      await page.evaluate(() => document.fonts.ready);
      await page.emulateMedia({ media: 'print' });
      const labels = await printedBoxes(page, '.poster-label');
      const texts = await printedBoxes(page, '.poster-desc, .poster-strategy');
      if (!long) {
        const vertical = orientation === 'vertical';
        for (const { pt } of labels) expect(pt).toBeGreaterThanOrEqual(vertical ? 20 : 14.5);
        for (const { pt } of texts) expect(pt).toBeGreaterThanOrEqual(vertical ? 14 : 12);
        expect(await damagedLabels(page, '.poster-label, .poster-desc')).toEqual([]);
      } else {
        // Never smaller than before the poster grew.
        for (const { pt } of labels) expect(pt).toBeGreaterThanOrEqual(14);
        for (const { pt } of texts) expect(pt).toBeGreaterThanOrEqual(10);
      }
      const cut = await page
        .locator('.poster-level')
        .evaluateAll((levels) =>
          levels.map((level) => level.scrollHeight - level.clientHeight).filter((px) => px > 1),
        );
      expect(cut, `long: ${long}`).toEqual([]);
      if (browserName === 'chromium') expect(await pdfPageCount(page)).toBe(1);
    }
  });
}
