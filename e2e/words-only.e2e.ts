import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import type { Board } from '../src/app/core/models';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';
import { setStyle, storeSchedule, type ScheduleStep } from './own-schedule';
import { openPrinted, pdfPages, printedBoxes, storePrintedBoards } from './print-boards';

// A schedule or a first-then board for a pupil who reads: words without the pictures.

const DAY = ['Математика', 'Їмо', 'Музично-ритмічне заняття', 'Прогулянка', 'Самообслуговування'];
const steps = (labels: (string | undefined)[], more: Partial<ScheduleStep>[] = []) =>
  labels.map((label, i): ScheduleStep => ({ label, photo: true, ...more[i] }));

async function store(
  page: Page,
  list: ScheduleStep[],
  style: Partial<Board['style']> = {},
  type: Board['type'] = 'schedule',
) {
  await storeSchedule(page, 'day', 'Мій день', list, type);
  await setStyle(page, 'day', { wordsOnly: true, ...style });
}

async function show(page: Page, count = 1) {
  await page.goto('/board/day/show');
  const words = page.locator('dialog[open] .card-word .card-label');
  await expect(words.nth(count - 1)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return words;
}

/** Words that stick out of their card or lie over its tick, heading or listen button. */
const misplaced = (words: Locator) =>
  words.evaluateAll((labels) =>
    labels.flatMap((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const card = label.closest('.symbol-card')!;
      const box = card.getBoundingClientRect();
      const slot = card.parentElement!.parentElement!;
      const spare = 2;
      const over = [
        ...card.querySelectorAll('.word-mark, .card-heading'),
        ...slot.querySelectorAll('.step-hear app-voice-icon'),
      ].some((other) => {
        const { left, right, top, bottom } = other.getBoundingClientRect();
        return (
          text.left < right && text.right > left && text.top < bottom - 6 && text.bottom > top + 6
        );
      });
      const out =
        text.left < box.left - spare ||
        text.right > box.right + spare ||
        text.top < box.top - spare ||
        text.bottom > box.bottom + spare;
      return over || out ? [`${label.textContent}: ${over ? 'over another part' : 'out'}`] : [];
    }),
  );

const fontSizes = (words: Locator) =>
  words.evaluateAll((all) => all.map((word) => parseFloat(getComputedStyle(word).fontSize)));

const cardBoxes = (page: Page) =>
  page.locator('dialog[open] .symbol-card').evaluateAll((cards) =>
    cards.map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return [x, y, width, height].map(Math.round);
    }),
  );

const SIZES = [
  [320, 640],
  [390, 844],
  [844, 390],
  [1024, 768],
  [1920, 1080],
];

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
});

test('the teacher hides the pictures in the editor and gets them back', async ({ page }) => {
  await store(page, steps(['Читання', undefined, 'Гра']), {
    wordsOnly: undefined,
    labelPosition: 'above',
  });
  await page.goto('/board/day/edit');
  const canvas = page.locator('app-board-view');
  const choice = page.getByRole('group', { name: 'Що на картках' });
  const pictures = choice.getByRole('button', { name: 'З малюнками' });
  const only = choice.getByRole('button', { name: 'Лише слова' });
  const position = page.getByRole('group', { name: 'Розташування підпису' });
  await expect(canvas.locator('.card-image')).toHaveCount(3);
  await expect(pictures).toHaveAttribute('aria-pressed', 'true');

  await only.click();
  await expect(only).toBeFocused();
  await expect(only).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas.locator('.card-image')).toHaveCount(0);
  // A card without a caption of its own shows the word of its picture.
  await expect(canvas.locator('.card-label')).toHaveText(['Читання', 'моє фото', 'Гра']);
  expect(await brokenWords(canvas.locator('.card-label'))).toEqual([]);
  await expect(position).toHaveCount(0);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await expect(canvas.locator('.card-label')).toHaveCount(3);
  await expect(canvas.locator('.card-image')).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).include('.workspace').analyze();
  expect(violations.filter(({ impact }) => /serious|critical/.test(impact ?? ''))).toEqual([]);

  await pictures.click();
  await expect(canvas.locator('.card-image')).toHaveCount(3);
  await expect(position.getByRole('button', { name: 'Зверху' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('only schedules and first-then boards offer it', async ({ page }) => {
  for (const type of ['firstThen', 'choice'] as const) {
    await store(page, steps(['Гра', 'Сон']), { wordsOnly: undefined }, type);
    await page.goto('/board/day/edit');
    await expect(page.getByRole('group', { name: 'Розмір символів' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Лише слова' })).toHaveCount(
      type === 'choice' ? 0 : 1,
    );
  }
});

const VIEWS: [string, Board['type'], Partial<Board['style']>, number][] = [
  ['list', 'schedule', {}, 5],
  ['list with a done column', 'schedule', { showDoneColumn: true }, 5],
  ['row', 'schedule', { orientation: 'horizontal' }, 5],
  ['now and next', 'schedule', { showMode: 'nowNext' }, 2],
  ['one step', 'schedule', { showMode: 'step' }, 1],
  ['first-then', 'firstThen', {}, 2],
];
for (const [name, type, style, count] of VIEWS) {
  test(`${name}: large whole words, no pictures`, async ({ page }, info) => {
    test.slow();
    const list = type === 'firstThen' ? [DAY[2], DAY[1]] : DAY;
    for (const letterCase of ['asTyped', 'upper'] as const) {
      // «Без підпису» is about the pictures: a card is never blank.
      await store(
        page,
        steps(
          list,
          list.map(() => ({ recorded: true })),
        ),
        { ...style, letterCase, labelPosition: 'none' },
        type,
      );
      const words = await show(page, count);
      await expect(words).toHaveCount(count);
      await expect(page.locator('dialog[open] .card-image')).toHaveCount(0);
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        const at = `${width}×${height} ${letterCase}`;
        await expect.poll(() => misplaced(words), { message: at }).toEqual([]);
        await expect.poll(() => brokenWords(words), { message: at }).toEqual([]);
        // After a resize the row counts its columns anew: wait for that.
        const smallest = async () => Math.min(...(await fontSizes(words)));
        await expect.poll(smallest, { message: at }).toBeGreaterThan(12);
        expect(await horizontalOverflow(page), at).toBe(0);
        await page.screenshot({ path: info.outputPath(`${width}-${letterCase}.png`) });
      }
    }
    const { violations } = await new AxeBuilder({ page }).include('dialog[open]').analyze();
    expect(violations.filter(({ impact }) => /serious|critical/.test(impact ?? ''))).toEqual([]);
  });
}

test('with 200 % text on a phone the words stay whole, readable and clear of a heading', async ({
  page,
}) => {
  test.slow();
  const voices = DAY.map((_, i) => ({ recorded: true, heading: i ? undefined : '8:30' }));
  const cases: [string[], Partial<Board['style']>, Board['type']][] = [
    [DAY, { showDoneColumn: true }, 'schedule'],
    [[DAY[2], DAY[1]], {}, 'firstThen'],
    [DAY.slice(2), {}, 'firstThen'],
  ];
  for (const [labels, style, type] of cases) {
    await store(page, steps(labels, voices), style, type);
    const words = await show(page, labels.length);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    for (const [width, height] of SIZES.slice(0, 3)) {
      await page.setViewportSize({ width, height });
      const at = `${type} ${labels.length} ${width}×${height}`;
      await expect.poll(() => misplaced(words), { message: at }).toEqual([]);
      await expect.poll(() => brokenWords(words), { message: at }).toEqual([]);
      const smallest = async () => Math.min(...(await fontSizes(words)));
      await expect.poll(smallest, { message: at }).toBeGreaterThan(10);
    }
  }
});

test('a word too long for a phone goes on in a new line rather than get tiny', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const word = 'ЕЛЕКТРОЕНЦЕФАЛОГРАФІЧНИЙ'.repeat(2);
  await store(page, steps([word, 'Гра']), { showDoneColumn: true });
  const words = await show(page, 2);
  await expect.poll(async () => Math.min(...(await fontSizes(words)))).toBeGreaterThanOrEqual(9);
  expect(await misplaced(words)).toEqual([]);
});

test('the words are larger than under pictures', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  for (const [name, type, style] of VIEWS) {
    const list = type === 'firstThen' ? ['Читання', 'Гра'] : ['Читання', 'Гра', 'Обід'];
    await store(page, steps(list), style, type);
    const [alone] = await fontSizes(await show(page));
    await setStyle(page, 'day', { wordsOnly: undefined });
    await page.goto('/board/day/show');
    const label = page.locator('dialog[open] .card-image ~ *, dialog[open] .card-label').first();
    await expect(label).toBeVisible();
    const [under] = await fontSizes(page.locator('dialog[open] .card-label'));
    expect(alone, name).toBeGreaterThan(under * 1.15);
  }
});

test('a tick on a first-then board shows, and moves no card', async ({ page }) => {
  await store(page, steps(['Читання', 'Гра', 'Обід']), {}, 'firstThen');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await show(page, 3);
  const cards = page.locator('dialog[open] button.symbol-card');
  const before = await cardBoxes(page);
  await cards.last().click();
  await expect(cards.last()).toHaveAttribute('aria-pressed', 'true');
  await expect(cards.last().locator('.done-check')).toBeVisible();
  expect((await cardBoxes(page)).slice(0, 2)).toEqual(before.slice(0, 2));
});

test('a cancelled step, its replacement, numbers and voices are as with pictures', async ({
  page,
}) => {
  const list = steps(DAY, [
    { heading: '8:30', recorded: true },
    { cancelled: true },
    { replaces: true },
  ]);
  await store(page, list);
  await show(page, 5);
  const rows = page.locator('dialog[open] .schedule-row');
  await expect(rows.locator('.step-index')).toHaveText(['1', '–', '2', '3', '4']);
  await expect(rows.nth(1).getByText('Скасовано')).toBeVisible();
  await expect(rows.nth(1).locator('.card-label')).toHaveCSS(
    'text-decoration-line',
    'line-through',
  );
  await expect(rows.nth(0).getByRole('button', { name: 'Прослухати: Математика' })).toBeVisible();
  await expect(rows.nth(0).locator('.card-heading')).toHaveText('8:30');

  await setStyle(page, 'day', { orientation: 'horizontal' });
  await show(page, 5);
  const cancelled = page.locator('dialog[open] .schedule-col').nth(1);
  await expect(cancelled.locator('.cancel-word')).toHaveText('Скасовано');

  await setStyle(page, 'day', { showMode: 'nowNext' });
  await show(page, 2);
  await expect(page.locator('app-plan-change-note')).toContainText('Їмо');
  await expect(page.locator('dialog[open] img')).toHaveCount(0);
});

test('on paper: whole words, the same sheets as with pictures', async ({ page, browserName }) => {
  test.slow();
  const labels = [...DAY, 'взяти з собою теплу ковдру'];
  const kinds: [string, Board['type'], number, Partial<Board['style']>][] = [
    ['list', 'schedule', 6, { showDoneColumn: true }],
    ['small', 'schedule', 6, { symbolSize: 'S', orientation: 'horizontal' }],
    ['a5', 'schedule', 6, { paperSize: 'a5', highContrast: true }],
    ['first', 'firstThen', 2, {}],
    ['row', 'firstThen', 3, { fitSheet: false, highContrast: true, fontFamily: 'Andika' }],
    ['strip', 'schedule', 6, { printFormat: 'workbook', fontFamily: 'Andika' }],
    ['wide', 'schedule', 6, { printFormat: 'whiteboard' }],
  ];
  await storePrintedBoards(
    page,
    kinds.flatMap(([id, type, count, style]) =>
      [false, true].map((wordsOnly) => ({
        id: wordsOnly ? `${id}-words` : id,
        type: type as 'schedule' | 'firstThen',
        count,
        labels,
        headings: id === 'small',
        style: { ...style, wordsOnly },
      })),
    ),
  );
  for (const [id] of kinds) {
    await openPrinted(page, id);
    const cards = await printedBoxes(page, '.symbol-card');
    const usual = await printedBoxes(page, '.card-label');
    const sheets = browserName === 'chromium' ? await pdfPages(page) : null; // Only Chromium makes a PDF.
    await openPrinted(page, `${id}-words`);
    await page.screenshot({ path: test.info().outputPath(`${id}.png`), fullPage: true });
    await expect(page.locator('.card-image')).toHaveCount(0);
    const alone = await printedBoxes(page, '.symbol-card');
    expect(alone.length, id).toBe(cards.length);
    alone.forEach((card, i) => {
      expect(Math.abs(card.widthMm - cards[i].widthMm), id).toBeLessThan(0.3);
      // Under a picture two lines may make a card taller.
      expect(card.heightMm - cards[i].heightMm, id).toBeLessThan(0.3);
    });
    const words = await printedBoxes(page, '.card-label');
    expect(words[0].pt, id).toBeGreaterThan(usual[0].pt);
    expect(await misplaced(page.locator('.card-label')), id).toEqual([]);
    expect(await brokenWords(page.locator('.card-label')), id).toEqual([]);
    if (sheets) {
      expect(await pdfPages(page), id).toEqual(sheets);
      expect(sheets.every(({ scale }) => scale === sheets[0].scale)).toBe(true);
    }
  }
});
