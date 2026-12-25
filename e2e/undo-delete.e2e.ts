// «Повернути …»: what a teacher deletes by mistake comes back whole, wherever it is deleted.
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { COLOUR_PNG, expect, expectInsideViewport, horizontalOverflow, test } from './fixtures';

const PHOTO = 'photo:undo';
const CLIP = 'undo-clip';
const TITLES = ['Перша', 'Друга', 'Третя'];
const times = (i: number) => ({ createdAt: 1000 + i, updatedAt: Date.now() - i * 60_000 });
const style = {
  symbolSize: 'M',
  labelPosition: 'below',
  letterCase: 'asTyped',
  fontFamily: 'Nunito',
  boardColor: '#ffffff',
  highContrast: false,
};

interface Kind {
  store: string;
  list: string;
  /** In the accusative, as the button says it. */
  thing: string;
  returned: string;
  heading: string;
  card: string;
  /** The child-screen tile, for the kinds that can have one. */
  tile?: (id: string) => object;
  /** The item with this title; `voice` is the id of its recording. */
  item: (title: string, voice?: string) => object;
}

const KINDS: Kind[] = [
  {
    store: 'boards',
    list: '/',
    thing: 'дошку',
    returned: 'Дошку повернуто.',
    heading: 'Збережені дошки',
    card: 'app-board-card',
    tile: (boardId) => ({ kind: 'board', boardId }),
    item: (title, recordingId) => ({
      type: 'choice',
      title,
      items: [{ symbolId: PHOTO, label: 'Мама', done: false, ...(recordingId && { recordingId }) }],
      style,
    }),
  },
  {
    store: 'stories',
    list: '/stories',
    thing: 'історію',
    returned: 'Історію повернуто.',
    heading: 'Збережені історії',
    card: 'app-story-card',
    tile: (storyId) => ({ kind: 'story', storyId }),
    item: (title, recordingId) => ({
      title,
      pages: [{ symbolIds: [PHOTO], text: 'Мама поруч.', ...(recordingId && { recordingId }) }],
      style: { fontSize: 'L', letterCase: 'asTyped', fontFamily: 'Nunito' },
    }),
  },
  {
    store: 'talkBoards',
    list: '/talk',
    thing: 'дошку',
    returned: 'Дошку повернуто.',
    heading: 'Збережені дошки',
    card: '.saved',
    tile: (talkBoardId) => ({ kind: 'talk', talkBoardId }),
    item: (title, recordingId) => ({
      title,
      size: '2×2',
      cells: [
        { symbolId: PHOTO, label: 'мама', ...(recordingId && { recordingId }) },
        null,
        null,
        null,
      ],
      sentence: false,
      sound: true,
    }),
  },
  {
    store: 'scales',
    list: '/scales',
    thing: 'шкалу',
    returned: 'Шкалу повернуто.',
    heading: 'Збережені шкали',
    card: '.saved-card',
    tile: (scaleId) => ({ kind: 'scale', scaleId }),
    item: (title, recordingId) => ({
      title,
      levelCount: 3,
      levels: ['#246b42', '#8c5a0b', '#b8332a'].map((color, i) => ({
        number: i + 1,
        color,
        label: `Рівень ${i + 1}`,
        symbolId: i ? null : PHOTO,
        ...(!i && recordingId && { recordingId }),
      })),
      orientation: 'vertical',
      sound: true,
    }),
  },
  {
    store: 'keyringSets',
    list: '/keyrings',
    thing: 'набір',
    returned: 'Набір повернуто.',
    heading: 'Збережені набори',
    card: '.saved-card',
    item: (title) => ({
      title,
      cards: [{ id: 'c', symbolId: PHOTO, label: 'Мама' }],
      size: 'M',
      labelPosition: 'below',
      letterCase: 'asTyped',
      fontFamily: 'Nunito',
      holeCorner: 'tl',
      rounded: true,
      sides: 'single',
    }),
  },
  {
    store: 'worksheets',
    list: '/activities',
    thing: 'завдання',
    returned: 'Завдання повернуто.',
    // «Мої завдання» once there are some.
    heading: 'авдання',
    card: '.saved-card',
    item: (title) => ({
      title,
      kind: 'pairs',
      pictures: [PHOTO, 'word:кіт', 'word:собака'],
      settings: { count: 3, labels: true, seed: 1, words: false },
    }),
  },
  {
    store: 'passports',
    list: '/passports',
    thing: 'паспорт',
    returned: 'Паспорт повернуто.',
    heading: 'Збережені паспорти',
    card: 'article.saved-card',
    item: (name) => ({
      name,
      age: '7 років',
      photoId: PHOTO,
      sections: {
        communication: [],
        likes: [{ text: 'Гойдалка', symbolId: PHOTO }],
        dislikes: [],
        calming: [],
        unwell: [],
        important: [],
      },
    }),
  },
];
const kindOf = (store: string) => KINDS.find((kind) => kind.store === store)!;

/** Items of the kind (the second has a voice where it can), a photo and the kid tiles. */
async function seed(page: Page, kind: Kind, titles = TITLES): Promise<void> {
  await page.goto('/about');
  await page.goto(kind.list); // Opens, and so creates, the database.
  await expect(page.getByRole('heading', { name: kind.heading })).toBeVisible();
  const items = titles.map((title, i) => ({
    id: `item-${i}`,
    ...times(i),
    ...kind.item(title, i === 1 && kind.tile ? CLIP : undefined),
  }));
  await page.evaluate(
    ({ store, items, png, photo, clip, tiles }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction([store, 'symbols', 'recordings'], 'readwrite');
          for (const item of items) tx.objectStore(store).put(item);
          const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
          tx.objectStore('symbols').put({
            id: photo,
            source: 'photo',
            sourceId: '',
            labelUk: 'мама',
            keywords: [],
            attribution: '',
            imageBlob: new Blob([bytes], { type: 'image/png' }),
            imageVersion: '1',
          });
          if (tiles.length) {
            const sound = new Uint8Array(1500).fill(7);
            sound.set([0x1a, 0x45, 0xdf, 0xa3]);
            tx.objectStore('recordings').put({
              id: clip,
              blob: new Blob([sound], { type: 'audio/webm' }),
              mimeType: 'audio/webm',
              durationMs: 900,
              createdAt: 1000,
            });
            localStorage.setItem('vs-ua-kid-home', JSON.stringify({ tiles }));
          }
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    {
      store: kind.store,
      items,
      png: COLOUR_PNG.toString('base64'),
      photo: PHOTO,
      clip: CLIP,
      tiles: kind.tile ? [kind.tile('item-1'), kind.tile('item-0')] : [],
    },
  );
  await page.reload();
  // «Мої завдання» stands above the form of the page, so a long list starts short.
  if (kind.store === 'worksheets' && titles.length > 4) {
    await page.getByRole('button', { name: /^Показати всі/ }).click();
  }
  await expect(cards(page, kind)).toHaveCount(titles.length);
}

const cards = (page: Page, kind: Kind) => page.locator(kind.card);
const undoButton = (page: Page, kind: Kind) =>
  page.getByRole('button', { name: `Повернути ${kind.thing}`, exact: true });

async function confirmRemoval(page: Page, kind: Kind, title: string): Promise<void> {
  const card = page.locator(kind.card, { hasText: title });
  const more = card.getByRole('button', { name: /^Інші дії/ });
  if (await more.count()) await more.click();
  await card.getByRole('button', { name: /^Видалити/ }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Видалити', exact: true }).click();
}

async function remove(page: Page, kind: Kind, title: string): Promise<void> {
  await confirmRemoval(page, kind, title);
  await expect(page.locator(kind.card, { hasText: title })).toHaveCount(0);
  await expect(undoButton(page, kind)).toBeVisible();
}

/**
 * From the next delete on, the list cannot read its items again until the returned function is
 * called, as on a slow device: a write that another connection queues right behind the delete
 * makes every later read of the store wait.
 */
async function holdListRefresh(page: Page, kind: Kind): Promise<() => Promise<void>> {
  await page.evaluate(
    (store) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          let held = true;
          Reflect.set(window, 'releaseList', () => (held = false));
          const original = IDBObjectStore.prototype.delete;
          IDBObjectStore.prototype.delete = function (key) {
            if (this.name === store) {
              IDBObjectStore.prototype.delete = original;
              const items = open.result.transaction(store, 'readwrite').objectStore(store);
              const keepOpen = () => {
                if (held) items.get('').onsuccess = keepOpen;
                else open.result.close();
              };
              keepOpen();
            }
            return original.call(this, key);
          };
          resolve();
        };
      }),
    kind.store,
  );
  return () => page.evaluate(() => (Reflect.get(window, 'releaseList') as () => void)());
}

/** The stored items and recordings, files read as bytes. */
function stored(page: Page, kind: Kind): Promise<unknown> {
  return page.evaluate(
    (store) =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction([store, 'recordings']);
          const items = tx.objectStore(store).getAll();
          const clips = tx.objectStore('recordings').getAll();
          tx.oncomplete = async () => {
            open.result.close();
            const read = clips.result.map(async (clip) => ({
              ...clip,
              blob: [...new Uint8Array(await clip.blob.arrayBuffer())].join(),
            }));
            resolve({ items: items.result, clips: await Promise.all(read) });
          };
        };
      }),
    kind.store,
  );
}

/** In the window and not under the header or the navigation at the bottom. */
async function expectUncovered(page: Page, button: Locator): Promise<void> {
  await expectInsideViewport(page, button);
  const reachable = () =>
    button.evaluate((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return [top + 2, bottom - 2].every((y) =>
        element.contains(document.elementFromPoint((left + right) / 2, y)),
      );
    });
  await expect.poll(reachable).toBe(true);
}

/** Which of these controls lie under the offer. */
function covered(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const offer = document.querySelector('app-undo-offer .has-undo')!.getBoundingClientRect();
    const controls = document.querySelectorAll<HTMLElement>(selector);
    return [...controls]
      .filter((control) => {
        const box = control.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.top < offer.bottom &&
          box.bottom > offer.top &&
          box.left < offer.right &&
          box.right > offer.left
        );
      })
      .map((control) => control.getAttribute('aria-label') ?? control.textContent!.trim());
  }, selector);
}

const scrollToEnd = (page: Page) =>
  page.evaluate(() =>
    scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );

/** Enough items for several screens. */
const LONG = Array.from({ length: 16 }, (_, i) => `Пункт №${i + 101}`);

/** Deletes two items in the middle of `LONG`, hides the first offer and takes the second. */
async function expectPlaceKept(page: Page, kind: Kind): Promise<void> {
  const card = (i: number) => page.locator(kind.card, { hasText: LONG[i] });
  const scrolled = () => page.evaluate(() => scrollY);
  const hide = page.getByRole('button', { name: 'Сховати', exact: true });
  const message = page.locator('app-undo-offer [role="status"]');
  await card(10).evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await page.evaluate(() => scrollBy({ top: -100, behavior: 'instant' }));

  await remove(page, kind, LONG[10]);
  await expect(message).toContainText('видалено');
  await expect(undoButton(page, kind)).toBeFocused();
  await expectUncovered(page, undoButton(page, kind));
  await expectUncovered(page, hide);
  // The next item is where the deleted one was, more or less.
  await expect(card(11)).toBeInViewport();
  const place = await scrolled();
  expect(place).toBeGreaterThan(500);
  await hide.click();
  await expect(card(11).locator(':focus')).toHaveCount(1);
  await expect(hide).toHaveCount(0);
  expect(Math.abs((await scrolled()) - place)).toBeLessThan(5);

  await remove(page, kind, LONG[11]);
  await expect(message).toContainText('видалено');
  await expect(undoButton(page, kind)).toBeFocused();
  await expect(card(12)).toBeInViewport();
  await undoButton(page, kind).click();
  await expect(message).toHaveText(kind.returned);
  await expect(card(11).locator(':focus')).toHaveCount(1);
  await expectUncovered(page, page.locator('main :focus'));
  await expect(cards(page, kind)).toHaveCount(LONG.length - 1);
}

for (const [width, height, text] of [
  [320, 568, '100%'],
  [568, 320, '100%'],
  [844, 390, '100%'],
  [320, 568, '200%'],
  [390, 844, '200%'],
] as const) {
  test(`${width}×${height}, text ${text}: the bar keeps the place and covers nothing needed`, async ({
    page,
  }, info) => {
    const kind = kindOf('boards');
    await page.setViewportSize({ width, height });
    await seed(page, kind, LONG);
    await page.addStyleTag({ content: `html { font-size: ${text} !important }` });
    await expectPlaceKept(page, kind);

    await remove(page, kind, LONG[12]);
    await expectUncovered(page, undoButton(page, kind));
    await expectUncovered(page, page.getByRole('button', { name: 'Сховати', exact: true }));
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath('middle.png') });

    // Down the last cards and the end of the page by keyboard: nothing with the focus is under it.
    await cards(page, kind)
      .last()
      .getByRole('link')
      .first()
      .evaluate((link: HTMLElement) => link.focus({ preventScroll: true }));
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await covered(page, 'main :focus')).toEqual([]);
    }
    await scrollToEnd(page);
    const last = `:nth-last-child(1 of ${kind.card})`;
    expect(await covered(page, `${last} a, ${last} button, footer a`)).toEqual([]);
    await page.screenshot({ path: info.outputPath('end.png') });

    // The room goes away together with the offer.
    await page.getByRole('button', { name: 'Сховати', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).paddingBottom))
      .toBe('0px');
  });
}

for (const kind of KINDS) {
  test.describe(kind.store, () => {
    test('comes back whole and in its place, by keyboard on a phone', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await seed(page, kind);
      const before = await stored(page, kind);
      await remove(page, kind, 'Друга');
      // Down in the list or not, the teacher sees the offer and the next key press takes it.
      await expect(undoButton(page, kind)).toBeFocused();
      await expectUncovered(page, undoButton(page, kind));
      expect(await stored(page, kind)).not.toEqual(before);

      await page.keyboard.press('Enter');
      await expect(cards(page, kind)).toHaveCount(3);
      for (const [i, title] of TITLES.entries()) {
        await expect(cards(page, kind).nth(i)).toContainText(title);
      }
      await expect(page.locator('app-undo-offer [role="status"]')).toHaveText(kind.returned);
      await expect(undoButton(page, kind)).toHaveCount(0);
      // Back in the list, on the item itself: from the heading a long list would start again.
      await expect(cards(page, kind).nth(1).locator(':focus')).toHaveCount(1);
      await expectUncovered(page, page.locator('main :focus'));
      expect(await stored(page, kind)).toEqual(before);
    });

    test('far down a long list on a phone the teacher stays there', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await seed(page, kind, LONG);
      await expectPlaceKept(page, kind);
    });

    for (const width of [320, 390]) {
      test(`${width}px: the offer covers neither the search nor the last card`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        await seed(page, kind);
        await remove(page, kind, 'Третя');
        await expect(undoButton(page, kind)).toBeFocused();
        await expectUncovered(page, undoButton(page, kind));
        await expectUncovered(page, page.getByRole('button', { name: 'Сховати', exact: true }));
        // The form under «Мої завдання» can be scrolled clear of the offer; a search stays at the top.
        expect(await covered(page, 'main input:not(.controls input)')).toEqual([]);
        expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
        await scrollToEnd(page);
        const last = `:nth-last-child(1 of ${kind.card})`;
        expect(await covered(page, `${last} a, ${last} button, footer a`)).toEqual([]);
      });
    }

    // The list may refresh before or after the offer appears: here always after it.
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [1280, 720],
    ]) {
      for (const [which, titles, title] of [
        ['only', ['Перша'], 'Перша'],
        ['first', TITLES, 'Перша'],
        ['last', TITLES, 'Третя'],
      ] as const) {
        test(`${width}×${height}: a late list leaves the offer in sight, ${which} item`, async ({
          page,
        }) => {
          await page.setViewportSize({ width, height });
          await seed(page, kind, [...titles]);
          const release = await holdListRefresh(page, kind);
          await confirmRemoval(page, kind, title);
          const undo = undoButton(page, kind);
          if (width < 640) await expect(undo).toBeFocused();
          await expectUncovered(page, undo);
          await expect(cards(page, kind)).toHaveCount(titles.length);

          await release();
          await expect(cards(page, kind)).toHaveCount(titles.length - 1);
          if (width < 640) {
            await expect(undo).toBeFocused();
          } else {
            const focused = page.locator('main :focus');
            await expect(focused).toHaveCount(1);
            await expectUncovered(page, focused);
          }
          await expectUncovered(page, undo);
        });
      }
    }

    test('a double tap brings it back once and opens nothing', async ({ page }) => {
      await seed(page, kind);
      const before = await stored(page, kind);
      await remove(page, kind, 'Третя');
      // On a wide screen the offer follows the list.
      await expectUncovered(page, undoButton(page, kind));
      await undoButton(page, kind).dblclick();
      await expect(cards(page, kind)).toHaveCount(3);
      await expect(page.locator('app-undo-offer [role="status"]')).toHaveText(kind.returned);
      await expect(page).toHaveURL(kind.list);
      expect(await stored(page, kind)).toEqual(before);
    });

    if (kind.tile) {
      test('its tile on the child screen works again', async ({ page, context }) => {
        await seed(page, kind);
        // The setup page, open in another tab, takes the tile of a deleted item off its list.
        const setup = await context.newPage();
        await setup.goto('/kid/setup');
        await expect(setup.locator('.selected-item')).toHaveCount(2);
        await remove(page, kind, 'Друга');
        await expect(setup.locator('.selected-item')).toHaveCount(1);
        await setup.getByRole('button', { name: '1 хв', exact: true }).click();
        await setup.getByRole('button', { name: /Додати таймер · 1 хв/ }).click();
        await expect(setup.locator('.selected-item')).toHaveCount(2);

        await undoButton(page, kind).click();
        await expect(setup.locator('.selected-item .item-title')).toHaveText([
          'Друга',
          'Перша',
          'Таймер · 1 хв',
        ]);
        await setup.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
        await setup.waitForURL(/\/kid$/);
        await setup.locator('.kid-tile', { hasText: 'Друга' }).click();
        await setup.waitForURL(/item-1/);
        await expect(setup.locator('main, dialog[open]').first()).toContainText(/мама|рівень/i);
      });
    }
  });
}

test('coming back to the window leaves the page where the teacher scrolled it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const kind = kindOf('boards');
  await seed(page, kind);
  await remove(page, kind, 'Перша');
  await expect(page.locator('main :focus')).toHaveCount(1);
  // The page looks after the focus from the moment the message is there.
  await expect(page.locator('app-undo-offer [role="status"]')).toContainText('видалено');
  const scrolled = await page.evaluate(() => {
    scrollTo({ top: 1000, behavior: 'instant' });
    return scrollY;
  });
  const focusedBottom = () => document.activeElement!.getBoundingClientRect().bottom;
  expect(await page.evaluate(focusedBottom)).toBeLessThan(0);

  // Coming back, the browser sends this for the control that still has the focus. A test's page
  // always has the focus of the window, so the event is sent by hand.
  await page.evaluate(() =>
    document.activeElement!.dispatchEvent(new FocusEvent('focusin', { bubbles: true })),
  );
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
});

for (const theme of ['day', 'night', 'contrast']) {
  test(`axe, ${theme} theme: the offer on every list`, async ({ page }) => {
    test.slow();
    await page.addInitScript((value) => localStorage.setItem('vs-ua-theme', value), theme);
    for (const [i, kind] of KINDS.entries()) {
      await page.setViewportSize({ width: [320, 1024][i % 2], height: 844 });
      await seed(page, kind);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await remove(page, kind, 'Перша');
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'),
        kind.store,
      ).toEqual([]);
    }
  });
}

async function eraseAll(settings: Page): Promise<void> {
  await settings.getByRole('button', { name: 'Видалити всі дані' }).first().click();
  const dialog = settings.getByRole('dialog', { name: 'Видалити всі дані?' });
  await dialog.getByRole('textbox').fill('ВИДАЛИТИ');
  await dialog.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(settings.getByText('Усі локальні дані видалено.')).toBeVisible();
}

async function expectOfferEnded(page: Page, kind: Kind): Promise<void> {
  await expect(undoButton(page, kind)).toHaveCount(0);
  await expect(page.locator('app-undo-offer [role="status"]')).toHaveText('');
}

test('«Видалити всі дані» in another tab ends the offer to bring a passport back', async ({
  page,
  context,
}) => {
  const kind = kindOf('passports');
  await seed(page, kind);
  await remove(page, kind, 'Перша');
  const settings = await context.newPage();
  await settings.goto('/settings');
  await eraseAll(settings);
  await expectOfferEnded(page, kind);
});

test('a restored backup in another tab ends the offer', async ({ page, context }) => {
  const kind = kindOf('passports');
  await seed(page, kind);
  const settings = await context.newPage();
  await settings.goto('/settings');
  const [file] = await Promise.all([
    settings.waitForEvent('download'),
    settings.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  const backup = await file.path();
  await remove(page, kind, 'Перша');
  await settings.locator('input[aria-label="Файл резервної копії"]').setInputFiles(backup);
  const dialog = settings.getByRole('dialog', { name: 'Відновити дані' });
  await dialog.getByRole('button', { name: 'Замінити все' }).click();
  await dialog.getByRole('textbox').fill('ЗАМІНИТИ');
  await dialog.getByRole('button', { name: 'Підтвердити заміну' }).click();
  await expect(settings.getByText('Дані відновлено.')).toBeVisible();
  await expectOfferEnded(page, kind);
  await expect(cards(page, kind)).toHaveCount(3);
});

test('leaving the page ends the offer', async ({ page }) => {
  const kind = kindOf('passports');
  await seed(page, kind);
  await remove(page, kind, 'Перша');
  await page.locator('a[href="/"]').first().click();
  await expect(page.getByRole('heading', { name: 'Мої дошки' })).toBeVisible();
  await page.goBack();
  await expect(cards(page, kind)).toHaveCount(2);
  await expectOfferEnded(page, kind);
});

for (const store of ['talkBoards', 'scales', 'keyringSets']) {
  test(`${store}: on a wide screen the offer does not hide the focused card`, async ({ page }) => {
    const kind = kindOf(store);
    await page.setViewportSize({ width: 1024, height: 768 });
    await seed(page, kind);
    // The next card moves up to where the offer appears.
    await cards(page, kind)
      .nth(1)
      .evaluate((card) => scrollBy(0, card.getBoundingClientRect().top - 100));
    await remove(page, kind, 'Друга');
    const next = cards(page, kind)
      .nth(1)
      .getByRole('link', { name: /^Третя/ });
    await expect(next).toBeFocused();
    await expectUncovered(page, next);
  });
}

for (const kind of KINDS) {
  test(`${kind.store}: a copy made meanwhile keeps the offer`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, kind);
    await remove(page, kind, 'Третя');
    await expect(undoButton(page, kind)).toBeFocused();
    const card = page.locator(kind.card, { hasText: 'Друга' }).first();
    const more = card.getByRole('button', { name: /^Інші дії/ });
    if (await more.count()) await more.click();
    await card.getByRole('button', { name: /^(Дублювати|Створити копію|Копія)/ }).click();
    await expect(cards(page, kind)).toHaveCount(3);
    await expect(page.locator('app-undo-offer [role="status"]')).toHaveText(
      /^Копію .+ створено\. .*Третя.* видалено\.$/,
    );
    await expect(undoButton(page, kind)).not.toBeFocused();
    await undoButton(page, kind).click();
    await expect(cards(page, kind)).toHaveCount(4);
  });
}

test('a story found by a search comes back into the search', async ({ page }) => {
  const kind = kindOf('stories');
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, kind);
  const search: Locator = page.getByLabel('Пошук історій');
  await search.fill('Третя');
  await expect(cards(page, kind)).toHaveCount(1);
  await remove(page, kind, 'Третя');
  await expect(page.getByRole('heading', { name: 'Нічого не знайдено' })).toBeVisible();
  await undoButton(page, kind).click();
  await expect(cards(page, kind)).toHaveCount(1);
  await expect(page.locator('main :focus')).toHaveCount(1);
});
