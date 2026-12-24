import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { expect, test } from './fixtures';

/*
 * The teacher edits a schedule in one window while the child has it open in another: the child sees
 * the new version at once, and a tap is never lost.
 */

const WORDS = { p1: 'снідати', p2: 'чистити зуби', p3: 'читати', p4: 'гуляти', p5: 'малювати' };
const card = (page: Page, word: string) =>
  page.locator('app-schedule-board button.symbol-card').filter({ hasText: word });
const words = (page: Page) => page.locator('app-schedule-board .card-label').allTextContents();

/** Changes the stored board as another tab would, past the app of this page: nothing tells it. */
function editSilently(page: Page, ids: string[]): Promise<void> {
  return page.evaluate(
    (ids) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onsuccess = () => {
          const tx = open.result.transaction('boards', 'readwrite');
          const store = tx.objectStore('boards');
          const read = store.get('day');
          read.onsuccess = () => {
            const board = read.result;
            const items = ids.map(
              (id) =>
                board.items.find((item: { symbolId: string }) => item.symbolId === id) ?? {
                  symbolId: id,
                  done: false,
                },
            );
            store.put({ ...board, items, updatedAt: board.updatedAt + 1 });
          };
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    ids,
  );
}

test.beforeEach(async ({ page }) => {
  await seedChildren(page, {
    pictures: WORDS,
    boards: [{ id: 'day', title: 'Мій день', symbols: ['p1', 'p2', 'p3', 'p4'] }],
  });
});

test('an edit in another window appears in show mode and moves neither focus nor scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 320 });
  await page.goto('/board/day/show');
  await expect(card(page, 'снідати')).toBeVisible();
  const step = card(page, 'читати');
  await step.click(); // The seeded steps are ticked: this takes one tick off.
  await expect(step).toHaveAttribute('aria-pressed', 'false');
  await step.focus();
  await page.evaluate(() => {
    const state = window as unknown as { gone: number };
    state.gone = 0;
    // A flash: the dialog or the list leaves the page for a moment.
    new MutationObserver((changes) => {
      for (const { removedNodes } of changes) {
        for (const node of removedNodes) {
          if (node instanceof Element && (node.matches('ol, li') || node.querySelector('ol')))
            state.gone++;
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  const scrolled = () =>
    step.evaluate((el) => {
      let sum = 0;
      for (let at = el.parentElement; at; at = at.parentElement) sum += at.scrollTop;
      return sum;
    });
  const before = await scrolled();
  expect(before).toBeGreaterThan(0);

  const teacher = await page.context().newPage();
  await teacher.goto('/board/day/edit');
  await teacher.getByRole('textbox', { name: 'Назва дошки' }).fill('Наш день');
  await expect(page.getByRole('heading', { name: 'Наш день' })).toBeAttached();
  expect(await scrolled()).toBe(before);
  await expect(step).toBeFocused();
  await expect(step).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => (window as unknown as { gone: number }).gone)).toBe(0);

  // A tick in show mode reaches the other window too, and neither writes in turn.
  await card(page, 'гуляти').click();
  const version = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onsuccess = () => {
            const read = open.result.transaction('boards').objectStore('boards').get('day');
            read.onsuccess = () => (open.result.close(), resolve(read.result.updatedAt));
          };
        }),
    );
  await page.waitForTimeout(500);
  const stored = await version();
  await page.waitForTimeout(1000);
  expect(await version()).toBe(stored);
});

test('two windows in show mode keep the same ticks', async ({ page }) => {
  await page.goto('/board/day/show');
  const second = await page.context().newPage();
  await second.goto('/board/day/show');
  await expect(card(second, 'читати')).toHaveAttribute('aria-pressed', 'true');
  await card(page, 'читати').click();
  await expect(card(second, 'читати')).toHaveAttribute('aria-pressed', 'false');
  await card(second, 'гуляти').click();
  await expect(card(page, 'гуляти')).toHaveAttribute('aria-pressed', 'false');
  await expect(card(page, 'читати')).toHaveAttribute('aria-pressed', 'false');
});

test('a tap on an old version ticks the same step of the new one', async ({ page }) => {
  await page.goto('/board/day/show');
  await expect(card(page, 'читати')).toHaveAttribute('aria-pressed', 'true');
  // The page still reads the board once more when it begins to watch it.
  await page.waitForTimeout(1000);
  await editSilently(page, ['p5', 'p1', 'p3', 'p4']);
  expect(await words(page)).toEqual(['снідати', 'чистити зуби', 'читати', 'гуляти']);
  await card(page, 'читати').click();
  await expect.poll(() => words(page)).toEqual(['малювати', 'снідати', 'читати', 'гуляти']);
  await expect(card(page, 'читати')).toHaveAttribute('aria-pressed', 'false');
  await expect(card(page, 'снідати')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(card(page, 'читати')).toHaveAttribute('aria-pressed', 'false');
  await expect(card(page, 'гуляти')).toHaveAttribute('aria-pressed', 'true');
});

test('a board deleted by mistake comes back to the child with the undo', async ({ page }) => {
  await page.goto('/board/day/show');
  await expect(card(page, 'читати')).toBeVisible();
  const teacher = await page.context().newPage();
  await teacher.goto('/');
  await teacher.getByRole('button', { name: 'Інші дії для «Мій день»' }).click();
  await teacher.getByRole('button', { name: 'Видалити', exact: true }).click();
  await teacher.locator('dialog[open]').getByRole('button', { name: 'Видалити' }).click();
  await expect(page.getByText('Цю дошку видалено')).toBeVisible();
  await teacher.getByRole('button', { name: /^(Повернути|Скасувати)/ }).click();
  await expect(card(page, 'читати')).toBeVisible();
});
