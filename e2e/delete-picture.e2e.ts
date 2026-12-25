// Deleting a picture in «Мої символи»: what stays, what the question says, and the way back.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { COLOUR_PNG, expect, expectInsideViewport, horizontalOverflow, test } from './fixtures';

const PHOTO = 'photo:cup';
const CLIPS = ['clip-talk', 'clip-board'];
const dates = { createdAt: 1000, updatedAt: 1000 };

const ITEMS = {
  boards: [
    {
      id: 'b',
      type: 'schedule',
      title: 'Ранок',
      items: [
        { symbolId: PHOTO, done: true, label: 'Пити чай' },
        { symbolId: PHOTO, done: false, recordingId: 'clip-board' },
      ],
      style: {
        symbolSize: 'M',
        labelPosition: 'below',
        letterCase: 'asTyped',
        fontFamily: 'Nunito',
        boardColor: '#ffffff',
        highContrast: false,
      },
      ...dates,
    },
  ],
  stories: [
    {
      id: 's',
      title: 'У їдальні',
      pages: [
        { symbolIds: [PHOTO], text: '' },
        { symbolIds: [PHOTO], text: 'Я п’ю чай.' },
      ],
      style: { fontSize: 'M', letterCase: 'asTyped' },
      ...dates,
    },
  ],
  talkBoards: [
    {
      id: 't',
      title: 'Їдальня',
      size: '2×2',
      cells: [{ symbolId: PHOTO, label: 'пити', recordingId: 'clip-talk' }, null, null, null],
      sentence: false,
      sound: true,
      ...dates,
    },
  ],
};

/** The photo «чашка» on two boards, and `others` more photos that are used nowhere. */
async function seed(page: Page, others = 1): Promise<void> {
  await page.goto('/symbols'); // Opens, and so creates, the database.
  await expect(page.getByText('Тут буде все, що ви збережете.')).toBeVisible();
  const names = Array.from({ length: others }, (_, i) => `фото ${i + 101}`);
  await page.evaluate(
    ({ items, clips, photos, png }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const stores = [...Object.keys(items), 'symbols', 'recordings'];
          const tx = open.result.transaction(stores, 'readwrite');
          for (const [store, rows] of Object.entries(items)) {
            for (const row of rows) tx.objectStore(store).put(row);
          }
          const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
          for (const [id, labelUk] of photos) {
            tx.objectStore('symbols').put({
              id,
              source: 'photo',
              sourceId: '',
              labelUk,
              keywords: [],
              attribution: '',
              favourite: true,
              imageVersion: '1',
              imageBlob: new Blob([bytes], { type: 'image/png' }),
            });
          }
          const sound = new Uint8Array(1500).fill(7);
          sound.set([0x1a, 0x45, 0xdf, 0xa3]);
          for (const id of clips) {
            tx.objectStore('recordings').put({
              id,
              blob: new Blob([sound], { type: 'audio/webm' }),
              mimeType: 'audio/webm',
              durationMs: 900,
              createdAt: Date.now(),
            });
          }
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    {
      items: ITEMS,
      clips: CLIPS,
      photos: [[PHOTO, 'чашка'], ...names.map((name) => [`photo:${name}`, name])],
      png: COLOUR_PNG.toString('base64'),
    },
  );
  await page.reload();
  await expect(page.locator('li.tile')).toHaveCount(others + 1);
}

/** Boards, pictures and recordings, files read as bytes, without the dates. */
function stored(page: Page): Promise<Record<string, Record<string, unknown>[]>> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const stores = ['boards', 'talkBoards', 'symbols', 'recordings'];
          const tx = open.result.transaction(stores);
          const reads = stores.map((store) => [store, tx.objectStore(store).getAll()] as const);
          tx.oncomplete = async () => {
            open.result.close();
            const all: Record<string, Record<string, unknown>[]> = {};
            for (const [store, { result }] of reads) {
              all[store] = [];
              for (const row of result) {
                const copy = { ...row, updatedAt: 0, contentEdit: undefined };
                for (const [key, value] of Object.entries(copy)) {
                  if (value instanceof Blob) {
                    copy[key] = [...new Uint8Array(await value.arrayBuffer())].join();
                  }
                }
                all[store].push(copy);
              }
            }
            resolve(all);
          };
        };
      }),
  );
}

const question = (page: Page) => page.getByRole('dialog', { name: /^Видалити «/ });
const status = (page: Page) => page.locator('app-undo-offer [role="status"]');
const undoButton = (page: Page) =>
  page.getByRole('button', { name: 'Повернути картинку', exact: true });
const tile = (page: Page, label: string) =>
  page.locator('li.tile', { has: page.getByText(label, { exact: true }) });

async function ask(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: `Видалити: ${label}`, exact: true }).click();
  await expect(question(page)).toBeVisible();
}

async function remove(page: Page, label: string): Promise<void> {
  await ask(page, label);
  await question(page)
    .getByRole('button', { name: /^Видалити/ })
    .click();
  await expect(tile(page, label)).toHaveCount(0);
  await expect(undoButton(page)).toBeVisible();
}

/** The photo on the tile is a picture the browser can show. */
const loaded = (page: Page, label: string) =>
  expect
    .poll(async () => {
      const image = tile(page, label).locator('img');
      if (!(await image.count())) return 0;
      return image.evaluate((img: HTMLImageElement) => img.naturalWidth);
    })
    .toBeGreaterThan(0);

test('a communication board keeps its word and voice, and the picture comes back everywhere', async ({
  page,
  context,
}) => {
  await seed(page);
  const before = await stored(page);
  await ask(page, 'чашка');
  await expect(question(page).locator('.uses li')).toHaveText([
    /Дошки \(1\), 2 картки:\s+«Ранок»/,
    /Історії \(1\), 2 сторінки:\s+«У їдальні»/,
    /Дошки спілкування \(1\), 1 картка:\s+«Їдальня»/,
  ]);
  await expect(question(page).locator('.loss')).toHaveText([
    'Карток із підписом, яких дитина не побачить, доки ви не виберете іншу картинку: 1.',
    'Карток без підпису, які стануть порожніми: 1.',
    'Записів голосу, які зникнуть разом із ними: 1.',
    'Сторінок історій без тексту, які залишаться й без картинки: 1.',
    'Решта слів і записів голосу залишиться.',
  ]);
  await page.keyboard.press('Escape');
  await remove(page, 'чашка');
  await expect(status(page)).toHaveText('Картинку «чашка» видалено.');

  const after = await stored(page);
  expect(after['talkBoards']).toEqual(before['talkBoards']);
  expect(after['recordings'].map(({ id }) => id)).toEqual(['clip-talk']);
  expect(after['boards'][0]).toMatchObject({
    items: [
      { symbolId: null, label: 'Пити чай' },
      { symbolId: null, done: false },
    ],
  });
  // The child still finds the word in its place.
  const child = await context.newPage();
  await child.goto('/talk/t/show');
  const card = child.locator('app-symbol-card').first();
  await expect(card).toContainText('пити');
  await expect(card.locator('img')).toHaveCount(0);

  await undoButton(page).click();
  await expect(status(page)).toHaveText('Картинку повернуто.');
  await loaded(page, 'чашка');
  expect(await stored(page)).toEqual(before);
  await child.reload();
  await expect(card.locator('img')).toHaveCount(1);
  await child.close();
  // Not only from memory.
  await page.reload();
  await loaded(page, 'чашка');
  await expect(page.getByRole('button', { name: 'Прибрати з улюблених: чашка' })).toBeVisible();
});

test('a picture that is used nowhere comes back too, once for a double tap', async ({ page }) => {
  await seed(page);
  const before = await stored(page);
  await ask(page, 'фото 101');
  await expect(question(page)).toContainText('Картинка зникне з вашої бібліотеки.');
  await expect(question(page).locator('.uses, .loss')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await remove(page, 'фото 101');
  await undoButton(page).dblclick();
  await loaded(page, 'фото 101');
  await expect(status(page)).toHaveText('Картинку повернуто.');
  expect(await stored(page)).toEqual(before);
});

test('a board changed in another tab meanwhile stays as it is, and the page says so', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, 30);
  await remove(page, 'чашка');
  const editor = await context.newPage();
  await editor.goto('/board/b/edit');
  await editor.getByLabel('Назва дошки').fill('Наш ранок');
  await expect
    .poll(async () => JSON.stringify((await stored(page))['boards']))
    .toContain('Наш ранок');
  await editor.close();
  const [board] = (await stored(page))['boards'];

  await undoButton(page).click();
  await expect(status(page)).toHaveText(
    'Картинку повернуто сюди, але не в матеріали, які ви потім змінили або видалили: 1.',
  );
  // Above a long list, the message has to be brought into sight.
  await expect(status(page)).toBeInViewport({ ratio: 1 });
  await expect(tile(page, 'чашка')).toHaveCount(1);
  expect((await stored(page))['boards']).toEqual([board]);
});

for (const [width, height, theme] of [
  [320, 568, 'day'],
  [390, 844, 'night'],
  [568, 320, 'contrast'],
] as const) {
  test(`${width}×${height}, ${theme}: far down the library the teacher stays there`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((value) => localStorage.setItem('vs-ua-theme', value), theme);
    await seed(page, 40);
    const axe = async () => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .map(({ id, nodes }) => [id, nodes.map(({ target }) => target.join(' '))]),
      ).toEqual([]);
    };
    await ask(page, 'чашка');
    // The question is read first; the buttons are below what it changes.
    await expectInsideViewport(page, question(page).getByRole('heading'));
    expect(await question(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await axe();
    await page.screenshot({ path: info.outputPath('question.png') });
    await page.keyboard.press('Escape');

    await tile(page, 'фото 130').evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await remove(page, 'фото 130');
    await expect(undoButton(page)).toBeFocused();
    await expectInsideViewport(page, undoButton(page));
    await expect(tile(page, 'фото 131')).toBeInViewport();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    // The bar stays low: its buttons side by side, under a quarter of the screen.
    const hide = page.getByRole('button', { name: 'Сховати', exact: true });
    const [undoBox, hideBox] = [await undoButton(page).boundingBox(), await hide.boundingBox()];
    expect(undoBox!.y).toBe(hideBox!.y);
    const bar = await page.locator('app-undo-offer .has-undo').boundingBox();
    expect(bar!.height).toBeLessThan(height / 4);
    await axe();
    await page.screenshot({ path: info.outputPath('offer.png') });
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('app-undo-offer .has-undo')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    const place = await page.evaluate(() => scrollY);
    expect(place).toBeGreaterThan(500);

    await page.getByRole('button', { name: 'Сховати', exact: true }).click();
    await expect(tile(page, 'фото 131').locator(':focus')).toHaveCount(1);
    expect(Math.abs((await page.evaluate(() => scrollY)) - place)).toBeLessThan(5);

    await remove(page, 'фото 131');
    await undoButton(page).click();
    await expect(tile(page, 'фото 131').locator(':focus')).toHaveCount(1);
    await expect(tile(page, 'фото 131')).toBeInViewport();
  });
}
