// «Замінити скрізь»: one new picture takes the place of an old one in everything a teacher made.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  COLOUR_PNG,
  expect,
  expectInsideViewport,
  horizontalOverflow,
  LINE_PNG,
  test,
} from './fixtures';

const OLD = 'photo:old';
const NEW = 'photo:new';
const STORES = [
  'boards',
  'stories',
  'talkBoards',
  'scales',
  'keyringSets',
  'worksheets',
  'passports',
] as const;
const dates = { createdAt: 1000, updatedAt: 1000 };
const boardStyle = {
  symbolSize: 'M',
  labelPosition: 'below',
  letterCase: 'asTyped',
  fontFamily: 'Nunito',
  boardColor: '#ffffff',
  highContrast: false,
};
const board = (id: string, title: string) => ({
  id,
  type: 'schedule',
  title,
  items: [
    { symbolId: OLD, done: true },
    { symbolId: OLD, done: false, label: 'Пити чай' },
  ],
  style: boardStyle,
  ...dates,
});

const ITEMS: Record<(typeof STORES)[number], object[]> = {
  boards: ['Ранок', 'Обід', 'Вечір', 'Школа', 'Гості'].map((title, i) => board(`b${i}`, title)),
  stories: [
    {
      id: 's',
      title: 'Я п’ю воду',
      pages: [{ symbolIds: [OLD], text: 'Це моя чашка.' }],
      style: { fontSize: 'L', letterCase: 'asTyped', fontFamily: 'Nunito' },
      ...dates,
    },
  ],
  talkBoards: [
    {
      id: 't',
      title: 'Їдальня',
      size: '2×2',
      cells: [{ symbolId: OLD, label: 'пити' }, null, null, null],
      sentence: false,
      sound: true,
      ...dates,
    },
  ],
  scales: [
    {
      id: 'c',
      title: 'Спрага',
      levelCount: 3,
      levels: ['#246b42', '#8c5a0b', '#b8332a'].map((color, i) => ({
        number: i + 1,
        color,
        label: `Рівень ${i + 1}`,
        symbolId: i ? null : OLD,
      })),
      orientation: 'vertical',
      sound: true,
      ...dates,
    },
  ],
  keyringSets: [
    {
      id: 'k',
      title: 'Прохання',
      cards: [{ id: 'one', symbolId: OLD, label: 'Пити' }],
      size: 'M',
      labelPosition: 'below',
      letterCase: 'asTyped',
      fontFamily: 'Nunito',
      holeCorner: 'tl',
      rounded: true,
      sides: 'single',
      ...dates,
    },
  ],
  worksheets: [
    {
      id: 'w',
      title: 'Посуд',
      kind: 'pairs',
      pictures: [OLD, 'word:ложка', 'word:тарілка'],
      settings: { count: 3, labels: true, seed: 1, words: false },
      ...dates,
    },
  ],
  passports: [
    {
      id: 'p',
      name: 'Соня',
      age: '7 років',
      photoId: OLD,
      sections: {
        communication: [],
        likes: [{ text: '', symbolId: OLD }],
        dislikes: [],
        calming: [],
        unwell: [],
        important: [],
      },
      ...dates,
    },
  ],
};

async function seed(page: Page): Promise<void> {
  await page.goto('/symbols'); // Opens, and so creates, the database.
  await expect(page.getByText('Тут буде все, що ви збережете.')).toBeVisible();
  const photo = (id: string, labelUk: string, png: Buffer) => ({
    record: {
      id,
      source: 'photo',
      sourceId: '',
      labelUk,
      keywords: [],
      attribution: '',
      imageVersion: '1',
      lastUsedAt: 1,
    },
    png: png.toString('base64'),
  });
  await page.evaluate(
    ({ items, photos }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction([...Object.keys(items), 'symbols'], 'readwrite');
          for (const [store, rows] of Object.entries(items)) {
            for (const row of rows) tx.objectStore(store).put(row);
          }
          for (const { record, png } of photos) {
            const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
            const imageBlob = new Blob([bytes], { type: 'image/png' });
            tx.objectStore('symbols').put({ ...record, imageBlob });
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
      photos: [photo(OLD, 'чашка', COLOUR_PNG), photo(NEW, 'моя чашка', LINE_PNG)],
    },
  );
  await page.reload();
  await expect(page.locator('li.tile')).toHaveCount(2);
}

/** Everything the teacher made, without the dates. */
function stored(page: Page): Promise<Record<string, unknown[]>> {
  return page.evaluate(
    (stores) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(stores);
          const reads = stores.map((store) => [store, tx.objectStore(store).getAll()] as const);
          tx.oncomplete = () => {
            open.result.close();
            const rows = reads.map(([store, { result }]) => [
              store,
              result.map((row) => ({ ...row, updatedAt: 0, contentEdit: undefined })),
            ]);
            resolve(Object.fromEntries(rows));
          };
        };
      }),
    [...STORES],
  );
}

const replaceButton = (page: Page, label = 'чашка') =>
  page.getByRole('button', { name: `Замінити скрізь: ${label}`, exact: true });
const picker = (page: Page) => page.locator('dialog.picker');
const confirmDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Замінити картинку скрізь?' });
const status = (page: Page) => page.locator('app-undo-offer [role="status"]');
const undoButton = (page: Page) =>
  page.getByRole('button', { name: 'Повернути картинку', exact: true });

/** From the tile to the question, with the photo that is in the library already. */
async function askToReplace(page: Page): Promise<void> {
  await replaceButton(page).click();
  await expect(picker(page).getByRole('heading')).toHaveText('Нова картинка замість «чашка»');
  await picker(page).getByRole('tab', { name: 'Мої фото' }).click();
  await picker(page).getByRole('button', { name: 'моя чашка' }).click();
  await picker(page).getByRole('button', { name: 'Далі' }).click();
  await expect(confirmDialog(page)).toBeVisible();
}

const confirm = (page: Page) =>
  confirmDialog(page).getByRole('button', { name: 'Замінити', exact: true }).click();

test('replaces a picture in items of every kind, and takes it back', async ({ page }) => {
  await seed(page);
  const before = await stored(page);
  await askToReplace(page);
  await expect(confirmDialog(page).getByRole('listitem')).toHaveText([
    /Дошки \(5\):\s+«.+», «.+», «.+» та ще 2/,
    /Історії \(1\):\s+«Я п’ю воду»/,
    /Дошки спілкування \(1\):\s+«Їдальня»/,
    /Шкали \(1\):\s+«Спрага»/,
    /Паспорти \(1\):\s+«Соня»/,
    /Набори карток на брелок \(1\):\s+«Прохання»/,
    /Завдання \(1\):\s+«Посуд»/,
  ]);
  expect(await stored(page)).toEqual(before);

  await confirm(page);
  await expect(status(page)).toHaveText(/^Картинку «чашка» замінено на 5 дошках, в 1 історії, /);
  const after = await stored(page);
  expect(JSON.stringify(after)).not.toContain(OLD);
  expect(after['boards'][0]).toMatchObject({
    items: [
      { symbolId: NEW, done: true, label: 'чашка' },
      { symbolId: NEW, done: false, label: 'Пити чай' },
    ],
  });
  await expect(page.locator('li.tile')).toHaveCount(2);

  await undoButton(page).click();
  await expect(status(page)).toHaveText('Картинку повернуто.');
  // Back where the teacher was in the library.
  await expect(replaceButton(page)).toBeFocused();
  expect(await stored(page)).toEqual(before);
});

test('a new photo of the real cup shows on the child’s board, under the same words', async ({
  page,
}) => {
  await seed(page);
  await replaceButton(page).click();
  await picker(page).getByRole('tab', { name: 'Мої фото' }).click();
  await picker(page)
    .getByLabel('Файл із фото')
    .setInputFiles({ name: 'cup.png', mimeType: 'image/png', buffer: LINE_PNG });
  // The word is there already: nothing to type.
  await expect(picker(page).getByLabel('Підпис під символом')).toHaveValue('чашка');
  await picker(page).getByRole('button', { name: 'Далі' }).click();
  await confirm(page);
  await expect(undoButton(page)).toBeVisible();
  await expect(page.locator('li.tile')).toHaveCount(3);

  await page.goto('/board/b0/show');
  const cards = page.locator('app-symbol-card');
  await expect(cards.nth(0)).toContainText('чашка');
  await expect(cards.nth(1)).toContainText('Пити чай');
  const picture = cards.nth(0).locator('img');
  await expect(picture).toHaveAttribute('src', /^blob:/);
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test('an editor open in another tab shows the new picture', async ({ page, context }) => {
  await seed(page);
  const editor = await context.newPage();
  await editor.goto('/board/b0/edit');
  await expect(editor.getByLabel('Назва дошки')).toHaveValue('Ранок');
  await askToReplace(page);
  await confirm(page);
  await expect(undoButton(page)).toBeVisible();
  await editor.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  // Its next save goes on from the new version.
  await expect(editor.locator('main')).toContainText('чашка');
  await editor.getByLabel('Назва дошки').fill('Наш ранок');
  await expect
    .poll(async () => JSON.stringify((await stored(page))['boards'][0]))
    .toContain('Наш ранок');
  const saved = JSON.stringify((await stored(page))['boards'][0]);
  expect(saved).toContain(NEW);
  expect(saved).not.toContain(OLD);

  await undoButton(page).click();
  await expect(status(page)).toHaveText(
    'Картинку повернуто, крім матеріалів, які ви потім змінили або видалили: 1.',
  );
  expect(JSON.stringify((await stored(page))['boards'][0])).toBe(saved);
});

test('says so when the picture is used nowhere, or is the same one', async ({ page }) => {
  await seed(page);
  await replaceButton(page, 'моя чашка').click();
  const nothing = page.getByRole('dialog', { name: 'Замінювати нічого' });
  await expect(nothing).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(nothing).toBeHidden();
  await expect(replaceButton(page, 'моя чашка')).toBeFocused();

  await replaceButton(page).click();
  await picker(page).getByRole('tab', { name: 'Мої фото' }).click();
  await picker(page).getByRole('button', { name: 'Обрати: чашка', exact: true }).click();
  await picker(page).getByRole('button', { name: 'Далі' }).click();
  await expect(page.getByRole('dialog', { name: 'Це та сама картинка' })).toBeVisible();
});

test('double taps ask, replace and take back once', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', ({ message }) => errors.push(message));
  await seed(page);
  const before = await stored(page);
  const nothing = page.getByRole('dialog', { name: 'Замінювати нічого' });
  await replaceButton(page, 'моя чашка').evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await nothing.getByRole('button', { name: 'Зрозуміло' }).click();
  await expect(nothing).toBeHidden();

  await replaceButton(page).click();
  await picker(page).getByRole('tab', { name: 'Мої фото' }).click();
  await picker(page).getByRole('button', { name: 'моя чашка' }).click();
  await picker(page).getByRole('button', { name: 'Далі' }).dblclick();
  await expect(confirmDialog(page)).toBeVisible();
  expect(await stored(page)).toEqual(before);
  await confirmDialog(page).getByRole('button', { name: 'Замінити', exact: true }).dblclick();
  await undoButton(page).dblclick();
  await expect(status(page)).toHaveText('Картинку повернуто.');
  expect(await stored(page)).toEqual(before);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('deleting the old picture offers to bring back that one instead', async ({ page }) => {
  await seed(page);
  await askToReplace(page);
  await confirm(page);
  await expect(undoButton(page)).toBeVisible();
  await page.getByRole('button', { name: 'Видалити: чашка', exact: true }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Видалити', exact: true }).click();
  await expect(page.locator('li.tile')).toHaveCount(1);
  await expect(status(page)).toHaveText('Картинку «чашка» видалено.');
  const replaced = await stored(page);
  await undoButton(page).click();
  await expect(page.locator('li.tile')).toHaveCount(2);
  expect(await stored(page)).toEqual(replaced);
});

for (const [width, height, theme] of [
  [320, 568, 'day'],
  [390, 844, 'night'],
  [1024, 768, 'contrast'],
] as const) {
  test(`${width}px, ${theme}: by keyboard, fits and passes axe`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((value) => localStorage.setItem('vs-ua-theme', value), theme);
    await seed(page);
    const axe = async () => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .map(({ id, nodes }) => [id, nodes.map(({ target }) => target.join(' '))]),
      ).toEqual([]);
    };
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
    await axe();
    await shot('page');

    await replaceButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(picker(page)).toBeVisible();
    await shot('picker');
    await picker(page).getByRole('tab', { name: 'Пошук' }).focus();
    await page.keyboard.press('End');
    await picker(page).getByRole('button', { name: 'моя чашка' }).focus();
    await page.keyboard.press('Enter');
    await expect(picker(page).getByLabel('Підпис під символом')).toBeFocused();
    await page.keyboard.press('Enter');

    const dialog = confirmDialog(page);
    const cancel = dialog.getByRole('button', { name: 'Скасувати' });
    await expect(dialog.getByRole('heading')).toBeFocused();
    await expectInsideViewport(page, dialog.getByRole('heading'));
    await expectInsideViewport(page, cancel);
    await expectInsideViewport(page, dialog.getByRole('button', { name: 'Замінити', exact: true }));
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await axe();
    await shot('question');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(replaceButton(page)).toBeFocused();

    await askToReplace(page);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(undoButton(page)).toBeVisible();
    if (width < 640) await expect(undoButton(page)).toBeFocused();
    else await expect(replaceButton(page)).toBeFocused();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await axe();
    await shot('offer');
  });
}
