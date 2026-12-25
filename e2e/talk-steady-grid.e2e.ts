import type { Page } from '@playwright/test';
import type { TalkBoard } from '../src/app/core/talk-board';
import { expect, horizontalOverflow, openTalkSettings, test } from './fixtures';
import { storeSchedule } from './own-schedule';
import { storeTalkBoards, talkBoard } from './talk-helpers';

/** The child finds a word by its place, so nothing may move the grid while a sentence grows. */

const VIEWPORTS = {
  'a small phone': { width: 320, height: 568 },
  'a phone': { width: 390, height: 844 },
  'a phone on its side': { width: 844, height: 390 },
  'an upright tablet': { width: 768, height: 1024 },
  'a tablet': { width: 1180, height: 820 },
};

async function openShow(page: Page, topic = 'Базові слова', sentence = true) {
  await page.goto('/talk');
  await page.locator('.topics').getByRole('button', { name: topic }).click();
  if (sentence) {
    await openTalkSettings(page);
    await page.getByLabel('Складати речення').check();
  }
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  await expect(show.locator('.grid')).toBeVisible();
  return show;
}

/** Every word with its place now: of the cell, not of the card, which moves a little under a finger. */
const cells = (page: Page) =>
  page.locator('app-talk-show .grid app-symbol-card').evaluateAll((cards) =>
    cards.map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      const label = card.querySelector('button')!.getAttribute('aria-label')!;
      return { label, x, y, width, height };
    }),
  );

const gridBox = (page: Page) => page.locator('app-talk-show .grid').boundingBox();
const words = (page: Page) => page.locator('app-talk-show .word');
const wordTexts = async (page: Page) =>
  (await words(page).allTextContents()).map((text) => text.trim());

const placesOf = (elements: Element[]) =>
  elements.map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });
const cornerButtons = (page: Page) => page.locator('.corner-btn').evaluateAll(placesOf);

const tapWord = (page: Page, cell: { x: number; y: number; width: number }) =>
  page.touchscreen.tap(cell.x + cell.width / 2, cell.y + 12);

/** The buttons under the sentence whose words do not fit into them. */
const cutButtons = (page: Page) =>
  page
    .locator('.actions button')
    .evaluateAll((buttons) =>
      buttons
        .filter(
          (button) =>
            button.scrollWidth > button.clientWidth || button.scrollHeight > button.clientHeight,
        )
        .map((button) => button.textContent!.trim()),
    );

for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(name, () => {
    test.use({ viewport, hasTouch: true });

    test('the words tapped are the words at the places seen at the start', async ({ page }) => {
      await openShow(page);
      const box = await gridBox(page);
      const start = await cells(page);
      const said: string[] = [];
      // The centre and the upper part of the cells, by turns: 20 words.
      for (let i = 0; i < 20; i++) {
        // The same word again too soon counts as one burst of taps.
        if (i && i % start.length === 0) await page.waitForTimeout(600);
        const cell = start[i % start.length];
        await page.touchscreen.tap(
          cell.x + cell.width / 2,
          cell.y + (i % 2 ? Math.min(8, cell.height / 8) : cell.height / 2),
        );
        said.push(cell.label);
        await expect(words(page)).toHaveCount(said.length);
        if ([1, 7, 20].includes(said.length)) {
          expect(await gridBox(page), `${said.length} words`).toEqual(box);
        }
      }
      expect(await wordTexts(page)).toEqual(said);
      expect(await horizontalOverflow(page)).toBe(0);
      // The newest word is in view, whole.
      const newest = await words(page).last().boundingBox();
      const bar = await page.getByRole('status', { name: 'Слова' }).boundingBox();
      expect(newest!.x).toBeGreaterThanOrEqual(bar!.x - 1);
      expect(newest!.x + newest!.width).toBeLessThanOrEqual(bar!.x + bar!.width + 1);
    });

    test('neither the note, erasing nor «Повернути» moves the grid', async ({ page }) => {
      // A device without voices: the note about silent words comes a moment later.
      await page.addInitScript(() =>
        Object.defineProperty(window, 'speechSynthesis', {
          value: Object.assign(new EventTarget(), {
            getVoices: () => [],
            cancel: () => undefined,
            speak: () => undefined,
          }),
        }),
      );
      const show = await openShow(page, 'Лікар');
      const start = await cells(page);
      const places = await page.locator('.actions button').evaluateAll(placesOf);
      const steady = async () => {
        expect(await cells(page)).toEqual(start);
        expect(await page.locator('.actions button').evaluateAll(placesOf)).toEqual(places);
      };
      await tapWord(page, start[0]);
      await tapWord(page, start[1]);
      await expect(show.getByText(/^Без звуку/)).toBeVisible();
      await steady();
      const note = await show.getByText(/^Без звуку/).boundingBox();
      for (const place of [...places, ...(await cornerButtons(page))]) {
        const apart =
          note!.x >= place.x + place.width ||
          note!.x + note!.width <= place.x ||
          note!.y >= place.y + place.height ||
          note!.y + note!.height <= place.y;
        expect(apart, 'the note covers no button').toBe(true);
      }
      await show.getByRole('button', { name: 'Стерти', exact: true }).tap();
      await expect(show.getByRole('button', { name: 'Повернути' })).toBeVisible();
      await steady();
      expect(await cutButtons(page)).toEqual([]);
    });

    test('text at 200 %: whole buttons, a steady grid and no sideways scroll', async ({ page }) => {
      const show = await openShow(page);
      await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
      const start = await cells(page);
      for (const cell of start.slice(0, 3)) await tapWord(page, cell);
      await expect(words(page)).toHaveCount(3);
      expect(await cells(page)).toEqual(start);
      expect(await cutButtons(page)).toEqual([]);
      await show.getByRole('button', { name: 'Стерти', exact: true }).tap();
      await expect(show.getByRole('button', { name: 'Повернути' })).toBeVisible();
      expect(await cells(page)).toEqual(start);
      expect(await cutButtons(page)).toEqual([]);
      const wide = await page.locator('.show-stage').evaluate((el) => el.scrollWidth - innerWidth);
      expect(wide).toBeLessThanOrEqual(0);
      expect(await horizontalOverflow(page)).toBe(0);
      const bar = (await page.getByRole('status', { name: 'Слова' }).boundingBox())!;
      for (const corner of await cornerButtons(page)) {
        const apart = bar.x + bar.width <= corner.x || bar.y >= corner.y + corner.height;
        expect(apart, 'no word under a corner button').toBe(true);
      }
      const grid = await gridBox(page);
      expect(grid!.height).toBeGreaterThan(viewport.height * 0.5);
    });
  });
}

const LABELS = 'я,хочу,ще,так,ні,стоп,їсти,пити,туалет,гратися,допоможи,готово'.split(',');
const twelve = (id: string, title: string, more: Partial<TalkBoard> = {}) =>
  talkBoard(id, title, LABELS, {
    size: '3×4',
    cells: LABELS.map((label) => ({ label, symbolId: `photo:none-${label}` })),
    ...more,
  });

for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`the way to other boards on ${name}`, () => {
    test.use({ viewport, hasTouch: true });

    for (const large of [false, true]) {
      test(`takes nothing from the grid and moves no word, large text: ${large}`, async ({
        page,
      }) => {
        await page.goto('/');
        await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
        const open = async () => {
          await page.goto('/talk/one/show');
          if (large) {
            await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
          }
          await expect(page.locator('app-talk-show .grid')).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
        };
        await storeTalkBoards(page, twelve('one', 'Перша'));
        await open();
        const alone = await cells(page);
        const box = await gridBox(page);

        await storeTalkBoards(
          page,
          twelve('two', 'Друга', { createdAt: 2 }),
          twelve('three', 'Третя', { createdAt: 3, sentence: false }),
        );
        await open();
        const opener = page.getByRole('button', { name: 'Інші дошки' });
        await expect(opener).toBeVisible();
        const place = await opener.boundingBox();
        expect(place!.height).toBeGreaterThanOrEqual(44);
        expect(place!.width).toBeGreaterThanOrEqual(44);
        const steady = async () => {
          expect(await cells(page)).toEqual(alone);
          expect(await gridBox(page)).toEqual(box);
          expect(await opener.boundingBox()).toEqual(place);
          expect(await horizontalOverflow(page)).toBe(0);
        };
        await steady();
        await tapWord(page, alone[0]);
        await expect(words(page)).toHaveCount(1);

        const picker = page.getByRole('dialog', { name: 'Дошки', exact: true });
        const goTo = async (title: string) => {
          await opener.tap();
          await expect(picker).toBeVisible();
          expect(await picker.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
          await page.waitForTimeout(600); // A choice under the opener is kept from a burst of taps.
          await picker.getByRole('button', { name: title, exact: true }).tap();
          await expect(picker).toBeHidden();
          await page.waitForTimeout(600);
        };
        await goTo('Друга');
        await steady();
        await tapWord(page, alone[1]);
        await expect(words(page)).toHaveCount(2);
        await steady();
        const bar = (await page.getByRole('status', { name: 'Слова' }).boundingBox())!;
        for (const corner of [...(await cornerButtons(page)), place!]) {
          const apart = bar.x + bar.width <= corner.x || bar.y >= corner.y + corner.height;
          expect(apart, 'no word under a corner button').toBe(true);
        }
        // The button stays also where the board has no sentence.
        await goTo('Третя');
        expect(await opener.boundingBox()).toEqual(place);
        await goTo('Перша');
        await steady();
        expect(await wordTexts(page)).toEqual(['я', 'хочу']);
      });
    }
  });
}

/** Stores a full 4×6 board with pictures; the fourth word is a long one. */
async function openFullBoard(page: Page, sentence: boolean) {
  const words =
    'я хочу,їсти,пити,хочу піти в туалет зараз,допоможи,не хочу,туалет,гратися,так,ні,мама,тато,' +
    'боляче,втомився,гуляти,книга,мультфільми,дякую,стоп,чекати,додому,вчителька,радію,перерва';
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  await storeSchedule(page, 'pictures', 'Малюнки', [{ label: 'малюнок', photo: true }]);
  const board: TalkBoard = {
    id: 'full',
    title: 'Багато слів',
    size: '4×6',
    cells: words.split(',').map((label) => ({ symbolId: 'photo:pictures-0', label })),
    sound: true,
    sentence,
    createdAt: 1,
    updatedAt: 1,
  };
  await storeTalkBoards(page, board);
  await page.goto('/talk/full/show');
  await expect(page.locator('app-talk-show .grid .card-image')).toHaveCount(24);
  await page.evaluate(() => document.fonts.ready);
}

/** Labels that stick out of their card. */
const cutLabels = (page: Page) =>
  page
    .locator('app-talk-show .grid .card-label')
    .evaluateAll((labels) =>
      labels
        .filter(
          (label) =>
            label.getBoundingClientRect().bottom >
            label.closest('.symbol-card')!.getBoundingClientRect().bottom,
        )
        .map((label) => label.textContent!.trim()),
    );

test.describe('24 words, one of them long', () => {
  test.use({ hasTouch: true });

  for (const sentence of [true, false]) {
    test(`all rows are in view on a phone, sentence: ${sentence}`, async ({ page }) => {
      await openFullBoard(page, sentence);
      for (const [width, height] of [
        [360, 640],
        [375, 667],
        [390, 844],
        [844, 390],
      ]) {
        await page.setViewportSize({ width, height });
        const grid = page.locator('app-talk-show .grid');
        const at = `${width}×${height}`;
        await expect
          .poll(() => grid.evaluate((el) => el.scrollHeight - el.clientHeight), { message: at })
          .toBe(0);
        const start = await cells(page);
        const box = (await gridBox(page))!;
        for (const cell of start) {
          expect(cell.height, `${at} ${cell.label}`).toBeGreaterThanOrEqual(56);
          expect(cell.y + cell.height, `${at} ${cell.label}`).toBeLessThanOrEqual(
            box.y + box.height,
          );
        }
        expect(await cutLabels(page), at).toEqual([]);
        await expect(page.locator('app-talk-show .more')).toHaveCount(0);
        for (const index of [3, 23]) {
          await tapWord(page, start[index]);
          await expect(words(page).last()).toHaveText(start[index].label);
          expect(await cells(page), at).toEqual(start);
        }
        await page.waitForTimeout(600); // The same word again too soon counts as one tap.
      }
    });
  }

  test('where they cannot be, a sign shows that there is more below', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await openFullBoard(page, true);
    const grid = page.locator('app-talk-show .grid');
    const sign = page.locator('app-talk-show .more');
    await expect(sign).toBeVisible();
    const start = await cells(page);
    const place = (await sign.boundingBox())!;
    await page.touchscreen.tap(place.x + place.width / 2 + 8, place.y + 4);
    await expect(words(page)).toHaveCount(1); // The sign lets a tap through to the word.
    expect(await cells(page)).toEqual(start);
    await grid.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(sign).toHaveCount(0);
    await grid.evaluate((el) => el.scrollTo(0, 0));
    await expect(sign).toBeVisible();
    expect(await cells(page)).toEqual(start);
  });
});

test('a board without sentences keeps its grid still too', async ({ page }) => {
  for (const viewport of [VIEWPORTS['a phone'], VIEWPORTS['a tablet']]) {
    await page.setViewportSize(viewport);
    await openShow(page, 'Базові слова', false);
    const start = await cells(page);
    for (const cell of start.slice(0, 3)) await page.mouse.click(cell.x + 30, cell.y + 12);
    await expect(words(page)).toHaveText(start[2].label);
    expect(await wordTexts(page)).toEqual([start[2].label]);
    expect(await cells(page)).toEqual(start);
  }
});

test.describe('erasing the sentence', () => {
  test.use({ viewport: VIEWPORTS['a phone'], hasTouch: true });

  test('«Повернути» brings it back until the next word; a burst of taps counts once', async ({
    page,
  }) => {
    const show = await openShow(page);
    const start = await cells(page);
    for (const cell of start.slice(0, 3)) await tapWord(page, cell);
    const sentence = start.slice(0, 3).map(({ label }) => label);
    await expect(words(page)).toHaveCount(3);
    expect(await wordTexts(page)).toEqual(sentence);
    const erase = show.getByRole('button', { name: 'Стерти', exact: true });
    const restore = show.getByRole('button', { name: 'Повернути' });
    const place = (await erase.boundingBox())!;
    const burst = async () => {
      for (let i = 0; i < 4; i++) {
        await page.touchscreen.tap(place.x + place.width / 2, place.y + place.height / 2);
      }
    };

    await burst();
    await expect(words(page)).toHaveCount(0);
    expect(await restore.boundingBox()).toEqual(place);
    await expect(show.getByText('Речення стерто. Його можна повернути.')).toHaveRole('status');
    await page.waitForTimeout(600);
    await burst();
    await expect(erase).toBeVisible();
    expect(await wordTexts(page)).toEqual(sentence);

    await page.waitForTimeout(600);
    await erase.tap();
    await expect(restore).toBeVisible();
    await tapWord(page, start[4]);
    await expect(restore).toHaveCount(0);
    expect(await wordTexts(page)).toEqual([start[4].label]);
  });

  test('works from the keyboard, and the focus stays on the button', async ({ page }) => {
    const show = await openShow(page);
    const start = await cells(page);
    for (const { label } of start.slice(0, 8)) {
      await show.getByRole('button', { name: label, exact: true }).press('Enter');
    }
    // A long sentence can be scrolled without a pointer.
    const bar = show.getByRole('status', { name: 'Слова' });
    await bar.focus();
    await expect(bar).toBeFocused();
    const before = await bar.evaluate((el) => el.scrollLeft);
    expect(before).toBeGreaterThan(0);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => bar.evaluate((el) => el.scrollLeft)).toBeLessThan(before);

    await show.getByRole('button', { name: 'Стерти', exact: true }).focus();
    // A held key repeats: only its first press counts.
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    const restore = show.getByRole('button', { name: 'Повернути' });
    await expect(restore).toBeFocused();
    await expect(words(page)).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(show.getByRole('button', { name: 'Стерти', exact: true })).toBeFocused();
    await expect(words(page)).toHaveCount(8);
  });
});

test.describe('a browser whose bars come and go', () => {
  test.use({ viewport: VIEWPORTS['a phone'], hasTouch: true });

  test('the show keeps the height it has with the bars, and the page behind stays', async ({
    page,
  }) => {
    await openShow(page);
    const start = await cells(page);
    // Playwright has no such bars: when they hide, only the dialog (100dvh) becomes taller.
    await page.addStyleTag({ content: '.show-dialog { height: calc(100svh + 90px) !important }' });
    expect(await cells(page)).toEqual(start);

    const scrolled = () => page.evaluate(() => scrollY);
    const before = await scrolled();
    await page.mouse.move(100, 90);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(300);
    expect(await scrolled()).toBe(before);
  });
});

test.describe('a held key and quick taps', () => {
  test.use({ viewport: VIEWPORTS['a phone'], hasTouch: true });

  test('count once on a word and on «Стерти останнє»; the last word can come back', async ({
    page,
  }) => {
    const show = await openShow(page);
    const start = await cells(page);
    const word = show.getByRole('button', { name: start[0].label, exact: true });
    await word.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(words(page)).toHaveCount(1);
    await tapWord(page, start[1]);
    await tapWord(page, start[2]);
    await expect(words(page)).toHaveCount(3);

    const eraseLast = show.getByRole('button', { name: 'Стерти останнє' });
    const place = (await eraseLast.boundingBox())!;
    for (let i = 0; i < 4; i++) {
      await page.touchscreen.tap(place.x + place.width / 2, place.y + place.height / 2);
    }
    await expect(words(page)).toHaveCount(2);

    await eraseLast.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(words(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(words(page)).toHaveCount(0);
    // The button pressed is off now: the focus goes to the one that helps.
    const restore = show.getByRole('button', { name: 'Повернути' });
    await expect(restore).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => wordTexts(page)).toEqual([start[0].label]);
  });
});
