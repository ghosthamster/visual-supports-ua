// What stopped or misled a teacher who opens the app for the first time, on a phone.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { COLOUR_PNG, expect, expectInsideViewport, horizontalOverflow, test } from './fixtures';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

async function newBoard(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await page.evaluate(() => document.fonts.ready);
}

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual(
    [],
  );
}

for (const width of [320, 390]) {
  test(`${width}px: «Друк» is in sight in the board editor`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await newBoard(page);
    const print = page.getByRole('link', { name: 'Друк', exact: true });
    await expectInsideViewport(page, print);
    await expectInsideViewport(page, page.getByRole('link', { name: 'Показати дитині' }));
    expect(await horizontalOverflow(page)).toBe(0);
    if (width === 390) {
      // One row: the board itself is not pushed down.
      const top = async (name: string) =>
        (await page.getByRole('link', { name, exact: true }).boundingBox())!.y;
      expect(await top('Показати дитині')).toBe(await top('Друк'));
    }
    await print.click();
    await page.waitForURL(/\/print$/);
  });
}

test('a deleted board can be brought back, with its pictures and place', async ({ page }) => {
  await newBoard(page);
  await page.getByLabel('Назва дошки').fill('Дошка Марка');
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  const url = page.url();
  await page.goto('/');
  const card = page.locator('app-board-card', { hasText: 'Дошка Марка' });
  await card.getByRole('button', { name: /^Інші дії/ }).click();
  await card.getByRole('button', { name: 'Видалити', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Видалити дошку' })
    .getByRole('button', { name: 'Видалити', exact: true })
    .click();
  await expect(card).toHaveCount(0);
  const undo = page.getByRole('button', { name: 'Повернути дошку' });
  await expectInsideViewport(page, undo);
  await expectAccessible(page);
  await undo.click();
  await expect(card).toBeVisible();
  await expect(page.getByText('Дошку повернуто.')).toBeVisible();
  await expect(undo).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Збережені дошки' })).toBeFocused();
  await page.goto(url);
  await expect(page.getByLabel('Назва дошки')).toHaveValue('Дошка Марка');

  // «Сховати» takes the offer away and leaves the board deleted.
  await page.goto('/');
  await card.getByRole('button', { name: /^Інші дії/ }).click();
  await card.getByRole('button', { name: 'Видалити', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Видалити дошку' })
    .getByRole('button', { name: 'Видалити', exact: true })
    .click();
  await page.getByRole('button', { name: 'Сховати', exact: true }).click();
  await expect(undo).toHaveCount(0);
  await expect(card).toHaveCount(0);
});

for (const [width, height] of [
  [320, 568],
  [375, 553],
]) {
  test(`${width}×${height}: a new photo's caption does not lie over the photo`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/symbols');
    await page.getByRole('button', { name: 'Додати символ' }).click();
    const picker = page.getByRole('dialog', { name: 'Вибір символу' });
    await picker.getByRole('tab', { name: 'Мої фото' }).click();
    await picker.getByLabel('Файл із фото').setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: COLOUR_PNG,
    });
    const label = picker.getByText('Підпис під символом');
    await expect(label).toBeVisible();
    const photo = (await picker.locator('.big').boundingBox())!;
    expect((await label.boundingBox())!.y).toBeGreaterThanOrEqual(photo.y + photo.height);
    const caption = picker.getByLabel('Підпис під символом');
    await expectInsideViewport(page, caption);
    await caption.fill('фото');
    await picker.getByRole('button', { name: 'Зберегти і додати' }).click();
    await expect(picker).toBeHidden();
  });
}

test('the talk board: «Зберегти» of a cell is in sight, and Back closes only the child view', async ({
  page,
}) => {
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  await expectInsideViewport(page, dialog.getByRole('button', { name: 'Зберегти', exact: true }));
  await dialog.getByRole('button', { name: 'Скасувати', exact: true }).click();
  await expect(dialog).toBeHidden();

  const editor = page.url();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  await expect(show).toBeVisible();
  await page.goBack();
  await expect(show).toBeHidden();
  await expect(page).toHaveURL(editor);
  await expect(page.getByRole('button', { name: 'Показати дитині' })).toBeVisible();
  // Closed by its own button, the view leaves no extra step for Back.
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  await expect(show).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(show).toBeHidden();
  // The print preview opened from the editor closes the same way.
  await page.getByRole('button', { name: 'Друк на A4' }).click();
  const preview = page.getByRole('heading', { name: 'Друк на A4' });
  await expect(preview).toBeVisible();
  await page.goBack();
  await expect(preview).toHaveCount(0);
  await expect(page).toHaveURL(editor);
  await expect(page.getByRole('button', { name: 'Показати дитині' })).toBeVisible();
  await page.goBack();
  await page.waitForURL(/\/talk$/);
});

test('talk print opened from the list: Back returns to the list', async ({ page }) => {
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await expect(page.getByRole('button', { name: 'Показати дитині' })).toBeVisible();
  await page.getByRole('link', { name: '← Усі дошки спілкування' }).click();
  await page.getByRole('link', { name: /^Друк дошки/ }).click();
  await expect(page.getByRole('heading', { name: 'Друк на A4' })).toBeVisible();
  await expect(page).toHaveURL(/\/talk\/[^/?]+$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/talk$/);
});

test('320×568: a field of the talk cell reached with the keyboard is not under the bar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await page.getByRole('button', { name: 'Клітинка 1, я' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
  const clear = dialog.getByRole('button', { name: 'Очистити клітинку' });
  // One row of buttons, with their words whole.
  const [cancel, save] = ['Скасувати', 'Зберегти'].map((name) =>
    dialog.getByRole('button', { name, exact: true }),
  );
  expect((await cancel.boundingBox())!.y).toBe((await save.boundingBox())!.y);
  for (const button of [cancel, save]) {
    expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expectInsideViewport(page, button);
  }
  await dialog.getByLabel('Підпис').focus();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const covered = await dialog.evaluate((element) => {
      const bar = element.querySelector('.dialog-end')!;
      const active = document.activeElement!;
      if (!element.contains(active) || bar.contains(active)) return false;
      return active.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 1;
    });
    expect(covered).toBe(false);
    if (await clear.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(clear).toBeFocused();
});

test('a ready board that cannot be made says so where the teacher is looking', async ({ page }) => {
  await page.goto('/');
  const tile = page.getByRole('button', { name: /^Ранкова рутина/ });
  await expect(tile).toBeEnabled();
  // The code that makes the board is not on the device yet, and there is no network.
  await page.route('**/*.js*', (route) => route.abort());
  await tile.click();
  const alert = page.getByRole('alert').filter({ hasText: 'Не вдалося створити' });
  await expect(alert).toBeInViewport({ ratio: 1 });
  await expectInsideViewport(page, alert);
});

test('two deletes in a row offer to bring back the last board only', async ({ page }) => {
  for (const title of ['Перша', 'Друга']) {
    await newBoard(page);
    await page.getByLabel('Назва дошки').fill(title);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
  }
  await page.goto('/');
  const card = (title: string) => page.locator('app-board-card', { hasText: title });
  for (const title of ['Перша', 'Друга']) {
    await card(title)
      .getByRole('button', { name: /^Інші дії/ })
      .click();
    await card(title).getByRole('button', { name: 'Видалити', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Видалити дошку' })
      .getByRole('button', { name: 'Видалити', exact: true })
      .click();
    await expect(card(title)).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Повернути дошку' }).dblclick();
  await expect(card('Друга')).toBeVisible();
  await expect(card('Перша')).toHaveCount(0);
  // The second tap opened nothing that lies under the button.
  await expect(page).toHaveURL('/');
  await expect(page.getByText('Дошку повернуто.')).toBeVisible();
});

test('«Видалити всі дані» in another tab ends the offer to bring a board back', async ({
  page,
  context,
}) => {
  await newBoard(page);
  await page.goto('/');
  const card = page.locator('app-board-card').first();
  await card.getByRole('button', { name: /^Інші дії/ }).click();
  await card.getByRole('button', { name: 'Видалити', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Видалити дошку' })
    .getByRole('button', { name: 'Видалити', exact: true })
    .click();
  const undo = page.getByRole('button', { name: 'Повернути дошку' });
  await expect(undo).toBeVisible();

  const other = await context.newPage();
  await other.goto('/settings');
  await other.getByRole('button', { name: 'Видалити всі дані' }).first().click();
  const dialog = other.getByRole('dialog', { name: /Видалити/ });
  await dialog.getByRole('textbox').fill('ВИДАЛИТИ');
  await dialog.getByRole('button', { name: /^Видалити/ }).click();
  await expect(other.getByText('Усі локальні дані видалено.')).toBeVisible();
  await expect(undo).toHaveCount(0);
});

test('without a network a ready board says why it has no pictures, then shows them', async ({
  page,
}) => {
  await page.goto('/');
  // The page's code is loaded first: only the pictures cannot arrive.
  await page.getByRole('button', { name: /^Ранкова рутина/ }).click();
  await page.waitForURL(/\/edit$/);
  const board = page.url();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('symbols', 'readwrite');
          tx.objectStore('symbols').openCursor().onsuccess = (event) => {
            const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
            if (!cursor) return;
            const record = { ...cursor.value };
            delete record.imageBlob;
            cursor.update(record);
            cursor.continue();
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
  await page.addInitScript(() => {
    let online = false;
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => online });
    Reflect.set(window, 'goOnline', () => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
  });
  let offline = true;
  await page.route('https://static.arasaac.org/**', (route) =>
    offline ? route.abort() : route.fallback(),
  );
  await page.goto(board);
  const note = page.getByText('Немає інтернету, тому деякі малюнки не видно.');
  await expect(note).toBeVisible();
  const cards = page.locator('app-board-view app-symbol-card');
  await expect(cards.first()).toContainText('прокинутися');
  // No broken-image sign.
  await expect(cards.locator('img')).toHaveCount(0);

  offline = false;
  await page.evaluate(() => (Reflect.get(window, 'goOnline') as () => void)());
  await expect(cards.locator('img').first()).toBeVisible();
  await expect(note).toHaveCount(0);
});

test('a backup says where the file is and how to move to another device', async ({ page }) => {
  await newBoard(page);
  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  await expect(page.getByText(`Файл «${download.suggestedFilename()}» шукайте`)).toBeVisible();
  await page.getByLabel('Файл резервної копії').setInputFiles((await download.path())!);
  const restore = page.getByRole('dialog', { name: 'Відновити дані' });
  await expect(restore).toContainText('нічого не видалить на цьому пристрої');
  await expect(restore).toContainText('У копії: дошок — 1');
  await expect(restore).not.toContainText('— 0');
  await expectInsideViewport(page, restore.getByRole('button', { name: 'Об’єднати' }));
  await expectInsideViewport(page, restore.getByRole('button', { name: 'Замінити все' }));
  await expectAccessible(page);
});

test('the setup of the child screen says how an adult gets out', async ({ page }) => {
  await page.goto('/kid/setup');
  await expect(
    page.getByText(/Щоб вийти з дитячого екрана, 2 секунди тримайте палець на замку/),
  ).toBeVisible();
});

for (const [path, table] of [
  ['/keyrings', 'keyringSets'],
  ['/passports', 'passports'],
]) {
  test(`${path}: an item that cannot be made says so where the teacher is looking`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    // The device refuses to store it.
    await page.addInitScript((table) => {
      const add = IDBObjectStore.prototype.add;
      const put = IDBObjectStore.prototype.put;
      const refuse = (store: IDBObjectStore) => {
        if (store.name === table) throw new DOMException('full', 'QuotaExceededError');
      };
      IDBObjectStore.prototype.add = function (...args) {
        refuse(this);
        return add.apply(this, args);
      };
      IDBObjectStore.prototype.put = function (...args) {
        refuse(this);
        return put.apply(this, args);
      };
    }, table);
    await page.goto(path);
    const ready = page.locator('.preset-card, .template-card').last();
    await ready.scrollIntoViewIfNeeded();
    await expect(page.getByRole('heading', { level: 1 })).not.toBeInViewport();
    await ready.click();
    await expect(page.locator('.error-banner')).toBeInViewport({ ratio: 1 });
  });
}
