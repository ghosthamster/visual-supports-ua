import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { BackupFile, Board } from '../src/app/core/models';
import { mockMedia } from './fake-media';
import { brokenWords, expect, mockArasaac, test } from './fixtures';
import { storeSchedule } from './own-schedule';

// Two devices with the same data go on on their own, and then a backup of one is merged into the
// other: the edit of a teacher must not give way to a step a child ticked later.

/** Another device: a browser with storage of its own. */
async function secondDevice(browser: Browser, baseURL: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, locale: 'uk-UA' });
  const page = await context.newPage();
  await mockArasaac(page);
  await page.route('**/audio/manifest.json', (route) => route.fulfill({ status: 404 }));
  await mockMedia(page);
  return page;
}

async function backupOf(page: Page): Promise<string> {
  await page.goto('/settings');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  return (await file.path())!;
}

const restoreDialog = (page: Page) => page.getByRole('dialog', { name: 'Відновити дані' });

async function review(
  page: Page,
  file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0],
) {
  await page.goto('/settings');
  await page.getByLabel('Файл резервної копії').setInputFiles(file);
  await expect(restoreDialog(page)).toBeVisible();
  return restoreDialog(page);
}

const card = (page: Page, number: number) =>
  page.getByRole('button', { name: new RegExp(`^Картка ${number}\\b`) });

/** Gives the first card another caption, if any, and a new recording. Returns the recording's id. */
async function editFirstCard(page: Page, label: string): Promise<string> {
  await page.goto('/board/walk/edit');
  await card(page, 1).click();
  const dialog = page.getByRole('dialog', { name: 'Картка 1' });
  await dialog.getByLabel('Підпис').fill(label);
  const again = dialog.getByRole('button', { name: 'Видалити запис' });
  if (await again.isVisible()) await again.click();
  await dialog.getByRole('button', { name: `Записати голос: ${label}` }).click();
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(card(page, 1)).toHaveAccessibleName(/є запис голосу/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  return (await stored(page)).recordingId;
}

/** The first card as stored, and whether its recording is there. */
async function stored(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ label: string; recordingId: string; clips: string[]; done: boolean[] }>(
        (resolve) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onsuccess = () => {
            const tx = open.result.transaction(['boards', 'recordings']);
            const board = tx.objectStore('boards').get('walk');
            const clips = tx.objectStore('recordings').getAllKeys();
            tx.oncomplete = () => {
              open.result.close();
              const { items } = board.result as Board;
              resolve({
                label: items[0].label!,
                recordingId: items[0].recordingId!,
                clips: clips.result as string[],
                done: items.map((item) => item.done),
              });
            };
          };
        },
      ),
  );
}

async function tick(page: Page, step: number): Promise<void> {
  await page.goto('/board/walk/show');
  const cards = page.locator('app-board-view button.symbol-card');
  await cards.nth(step).click();
  await expect(cards.nth(step)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await stored(page)).done[step]).toBe(true);
}

test('an edit with a new recording survives a step ticked later on the other device, both ways', async ({
  page: laptop,
  browser,
  baseURL,
}) => {
  test.slow();
  await mockMedia(laptop);
  await laptop.goto('/');
  await expect(laptop.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  await storeSchedule(laptop, 'walk', 'Прогулянка', [
    { label: 'Куртка', photo: true },
    { label: 'Чоботи', photo: true },
  ]);
  const first = await editFirstCard(laptop, 'Куртка');

  const tablet = await secondDevice(browser, baseURL!);
  const start = await review(tablet, await backupOf(laptop));
  await expect(start).toContainText('нічого не видалить');
  await start.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(tablet.getByText('Дані об’єднано. Додано нових: 1.')).toBeVisible();
  expect((await stored(tablet)).recordingId).toBe(first);

  const second = await editFirstCard(laptop, 'Синя куртка');
  expect(second).not.toBe(first);
  await tick(tablet, 1);
  const fromTablet = await backupOf(tablet);
  const fromLaptop = await backupOf(laptop);

  // The tablet's file on the laptop: the board there was written last, but only by a tick.
  const onLaptop = await review(laptop, fromTablet);
  await expect(onLaptop.getByRole('listitem')).toHaveText('«Прогулянка», дошка: новіше тут');
  await onLaptop.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(laptop.getByText('Залишено ваших, що відрізнялися: 1.')).toBeVisible();
  expect(await stored(laptop)).toMatchObject({
    label: 'Синя куртка',
    recordingId: second,
    clips: [second],
  });

  // The laptop's file on the tablet.
  const onTablet = await review(tablet, fromLaptop);
  await expect(onTablet.getByRole('listitem')).toHaveText('«Прогулянка», дошка: новіше в копії');
  await onTablet.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(tablet.getByText('Замінено новішими з копії: 1 («Прогулянка»).')).toBeVisible();
  expect(await stored(tablet)).toMatchObject({
    label: 'Синя куртка',
    recordingId: second,
    clips: [second],
  });
  await tablet.context().close();
});

/** A backup with `count` boards; `change` edits each. */
async function manyBoards(page: Page, count: number, change: (board: Board, i: number) => void) {
  const file: BackupFile = JSON.parse(await readFile(await backupOf(page), 'utf8'));
  const [board] = file.boards;
  file.boards = Array.from({ length: count }, (_, i) => {
    const copy: Board = { ...structuredClone(board), id: `board-${i}` };
    change(copy, i);
    return copy;
  });
  return {
    name: 'copy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  };
}

async function openWithBoard(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  await storeSchedule(page, 'walk', 'Прогулянка', [{ label: 'Куртка', photo: true }]);
}

test('the question before a merge fits a phone, large text, the keyboard and a screen reader', async ({
  page,
}) => {
  test.slow();
  await openWithBoard(page);
  const old = await manyBoards(page, 12, (board, i) => (board.title = `Дошка номер ${i + 1}`));
  await (await review(page, old)).getByRole('button', { name: 'Об’єднати' }).click();
  await expect(page.getByText('Дані об’єднано. Додано нових: 12.')).toBeVisible();
  const file: BackupFile = JSON.parse(old.buffer.toString());
  for (const board of file.boards) {
    board.items[0].label = 'Зовсім інша куртка';
    board.updatedAt += 60_000;
  }
  const next = { ...old, buffer: Buffer.from(JSON.stringify(file)) };

  for (const [width, text] of [
    [320, '100%'],
    [320, '200%'],
    [1024, '100%'],
  ] as const) {
    await page.setViewportSize({ width, height: 640 });
    const dialog = await review(page, next);
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
    await expect(dialog).toContainText('Відрізняються від ваших: 12.');
    const list = dialog.getByRole('region', { name: /Відрізняються від ваших/ });
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: test.info().outputPath(`dialog-${width}-${text}.png`) });
    expect(await brokenWords(dialog.locator('p, li, legend, label, button'))).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
    for (const theme of ['night', 'contrast']) {
      await page.evaluate((name) => (document.documentElement.dataset['theme'] = name), theme);
      const result = await new AxeBuilder({ page }).include('dialog[open]').analyze();
      expect(result.violations, theme).toEqual([]);
    }
  }

  // By keyboard only: the list, then the choice, then the button.
  const dialog = restoreDialog(page);
  await dialog.getByRole('region').focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('radio', { name: 'Залишити новіші' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('radio', { name: 'Залишити обидві' })).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Об’єднати' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('з позначкою «(з файлу)»: 12.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Відновити' })).toBeFocused();
});

test('an editor open in another tab takes a merged board that is older than its last tick', async ({
  page: editor,
}) => {
  await openWithBoard(editor);
  const newer = (label: string) =>
    manyBoards(editor, 1, (board) => {
      Object.assign(board, { id: 'walk', updatedAt: board.updatedAt + 1000 });
      board.items[0].label = label;
    });
  const [first, second] = [await newer('Синя куртка'), await newer('Червона куртка')];
  const file: BackupFile = JSON.parse(second.buffer.toString());
  file.boards[0].updatedAt += 1000;
  second.buffer = Buffer.from(JSON.stringify(file));
  // The tick is later than both edits.
  await editor.clock.install({ time: Date.now() + 60_000 });
  await tick(editor, 0);
  await editor.goto('/board/walk/edit');
  await expect(card(editor, 1)).toHaveAccessibleName(/Куртка/);

  const settings = await editor.context().newPage();
  const merge = async (copy: typeof first) => {
    await (await review(settings, copy)).getByRole('button', { name: 'Об’єднати' }).click();
    await expect(settings.getByText('Замінено новішими з копії: 1')).toBeVisible();
  };
  await merge(first);
  await editor.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(card(editor, 1)).toHaveAccessibleName(/Синя куртка/);

  // Typed over the version before the merge: nothing is overwritten, and the editor says so.
  await merge(second);
  await editor.getByLabel('Назва дошки').fill('Моя назва');
  await expect(editor.getByRole('alert')).toBeVisible();
  expect(await titles(editor)).toEqual(['Прогулянка']);
  expect((await stored(editor)).label).toBe('Червона куртка');
  await settings.close();
});

/** Keeps every other write to the boards waiting until `release()` is called in the page. */
async function holdBoards(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onsuccess = () => {
          const store = open.result.transaction('boards', 'readwrite').objectStore('boards');
          let held = true;
          Reflect.set(window, 'release', () => (held = false));
          const spin = () => {
            if (held) store.get('none').onsuccess = spin;
            else store.transaction.oncomplete = () => open.result.close();
          };
          spin();
          resolve();
        };
      }),
  );
}

async function replaceAll(page: Page): Promise<void> {
  const dialog = restoreDialog(page);
  await dialog.getByRole('button', { name: 'Замінити все' }).click();
  await dialog.getByLabel('Введіть ЗАМІНИТИ для підтвердження').fill('ЗАМІНИТИ');
  await dialog.getByRole('button', { name: 'Підтвердити заміну' }).click();
}

const titles = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onsuccess = () => {
          const request = open.result.transaction('boards').objectStore('boards').getAll();
          request.onsuccess = () => {
            open.result.close();
            resolve((request.result as Board[]).map(({ title }) => title));
          };
        };
      }),
  );

test('the dialog stays open and busy until a restore is done', async ({ page }) => {
  await openWithBoard(page);
  await review(page, await manyBoards(page, 3, (board) => (board.title = 'Нова')));
  await holdBoards(page);
  await replaceAll(page);
  const dialog = restoreDialog(page);
  await expect(dialog.getByRole('status')).toContainText('Не закривайте сторінку');
  await expect(dialog.getByRole('button', { name: 'Скасувати' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  const asks = () =>
    page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await asks()).toBe(true);
  await page.evaluate(() => Reflect.get(window, 'release')());
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Дані відновлено.')).toBeVisible();
  expect(await asks()).toBe(false);
  expect(await titles(page)).toEqual(['Нова', 'Нова', 'Нова']);
});

/**
 * Keeps the restore's own transaction from ending after it has emptied and rewritten the boards.
 * `window.unfinished` then says how many boards that transaction sees.
 */
async function neverFinish(page: Page): Promise<void> {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    let held = false;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      const request = put.apply(this, args);
      if (this.name === 'boards' && !held) {
        held = true;
        const spin = () => {
          const count = this.count();
          count.onsuccess = () => {
            Reflect.set(window, 'unfinished', count.result);
            spin();
          };
        };
        spin();
      }
      return request;
    };
  });
}

test('a full restore cut short leaves the old data or the new, never something between', async ({
  page,
}) => {
  test.slow();
  await openWithBoard(page);
  let before = ['Прогулянка'];
  // First with everything written but not finished, then at any moment.
  for (const [round, delay] of ['unfinished', 0, 30, 250].entries()) {
    const title = `Копія ${round}`;
    const file = await manyBoards(page, 400, (board) => (board.title = title));
    const tab = await page.context().newPage();
    await review(tab, file);
    if (typeof delay === 'string') await neverFinish(tab);
    await replaceAll(tab);
    if (typeof delay === 'number') await tab.waitForTimeout(delay);
    else await tab.waitForFunction(() => Reflect.get(window, 'unfinished') === 400);
    // As when the system ends the app: no question, no time to finish.
    await tab.close({ runBeforeUnload: false });
    const after = await titles(page);
    const fresh = after.length === 400 && after.every((name) => name === title);
    if (!fresh || delay === 'unfinished') expect(after).toEqual(before);
    before = after;
  }
});
