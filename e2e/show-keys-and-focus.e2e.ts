import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { exitAsAdult } from './kid-helpers';
import { setStyle, storeSchedule } from './own-schedule';

// The child's screen by keyboard or switch: one press is one action, a press too many harms nothing,
// and the focus always has a place.

/** What has the focus, for messages that name it. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    if (!active || active === document.body) return 'body';
    const name = active.getAttribute('aria-label') ?? active.textContent ?? '';
    return `${active.localName}: ${name.trim().replace(/\s+/g, ' ')}`;
  });

const expectFocus = (page: Page, what: RegExp) => expect.poll(() => focused(page)).toMatch(what);

/** A key that stays down: the first event is the press, the others say `repeat`. */
async function hold(page: Page, key: string, repeats = 12): Promise<void> {
  for (let i = 0; i <= repeats; i++) {
    await page.keyboard.down(key);
    await page.waitForTimeout(30);
  }
  await page.keyboard.up(key);
}

type Type = 'schedule' | 'token' | 'firstThen' | 'choice';

/** Stores a board with `done` of its cards ticked. */
async function store(page: Page, type: Type, count: number, done = 0): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  const steps = Array.from({ length: count }, (_, i) => ({ photo: true, done: i < done }));
  await storeSchedule(page, 'own', 'Моя дошка', steps);
  if (type !== 'schedule') {
    await page.evaluate(
      (type) =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('visual-supports-ua');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction('boards', 'readwrite');
            const boards = tx.objectStore('boards');
            const get = boards.get('own');
            get.onsuccess = () => {
              const reward = { symbolId: 'photo:own-0', label: 'Приз' };
              boards.put({ ...get.result, type, reward });
            };
            tx.oncomplete = () => (open.result.close(), resolve());
            tx.onerror = () => reject(tx.error);
          };
        }),
      type,
    );
  }
  if (type === 'token') await setStyle(page, 'own', { tokenCount: count });
}

async function show(page: Page, type: Type, count: number, done = 0): Promise<void> {
  await store(page, type, count, done);
  await page.goto('/board/own/show');
  await expect(page.locator('.show-stage')).toBeVisible();
}

const celebration = (page: Page) => page.locator('.celebration-overlay');
const ticked = (page: Page) => page.locator('.presentation button[aria-pressed="true"]').count();

for (const key of ['Enter', 'Space']) {
  for (const type of ['token', 'schedule', 'firstThen'] as const) {
    test(`a second ${key} on the last card of a ${type} board keeps the reward`, async ({
      page,
    }) => {
      await show(page, type, 3, 2);
      await expectFocus(page, /^button: /);
      await page.keyboard.press(key);
      await expect(celebration(page)).toBeVisible();
      await page.waitForTimeout(120);
      await page.keyboard.press(key);
      await page.waitForTimeout(600);
      await page.keyboard.press(key);
      await expect(celebration(page)).toBeVisible();
      await expectFocus(page, /^h2: .*Молодець!/);

      // «Ще раз» is the next one, and after it the board has the focus again.
      await page.keyboard.press('Tab');
      await expectFocus(page, /^button: Ще раз/);
      await page.keyboard.press(key);
      await expect(celebration(page)).toHaveCount(0);
      expect(await ticked(page)).toBe(0);
      await expectFocus(page, /^button: /);
    });
  }
}

test('one held key is one tick', async ({ page }) => {
  await show(page, 'token', 5);
  await expectFocus(page, /^button: Жетон 1/);
  await hold(page, 'Enter');
  await expectFocus(page, /^button: Жетон 1, отримано/);
  expect(await ticked(page)).toBe(1);

  await show(page, 'schedule', 3, 1);
  await hold(page, 'Enter');
  await expect.poll(() => ticked(page)).toBe(2);
});

test('a held key ends no board and does not reset it', async ({ page }) => {
  await show(page, 'token', 3, 2);
  await hold(page, 'Enter');
  await expect(celebration(page)).toBeVisible();
  // Nor on the button that starts it anew.
  await page.keyboard.press('Tab');
  await hold(page, 'Enter');
  await expect(celebration(page)).toHaveCount(0);
  expect(await ticked(page)).toBe(0);
});

test('a held key turns one page of a story', async ({ page }) => {
  await page.goto('/stories');
  await page.getByRole('button', { name: /^Я мию руки/ }).click();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  await expectFocus(page, /^h1: /);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto(page.url().replace(/edit$/, 'read'));
  await expectFocus(page, /^h1: /);
  const counter = page.locator('.page-counter');
  await expect(counter).toHaveText(/^\s*1 \//);
  await page.getByRole('button', { name: 'Далі' }).focus();
  await hold(page, 'Enter');
  await expect(counter).toHaveText(/^\s*2 \//);
  await hold(page, 'ArrowRight');
  await expect(counter).toHaveText(/^\s*3 \//);
});

test('two presses at the start do not leave the board', async ({ page }) => {
  for (const type of ['token', 'schedule', 'firstThen', 'choice'] as const) {
    await show(page, type, 3);
    await expectFocus(page, /^button: /);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await expect(page.locator('.show-stage')).toBeVisible();
  }
  // The way out is one step back, and still asks for two presses.
  await show(page, 'token', 3);
  await expectFocus(page, /^button: Жетон 1/);
  await page.keyboard.press('Shift+Tab');
  await expectFocus(page, /^button: Вийти з режиму показу/);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/edit$/);
});

test('a board opened finished, or a choice that is made, starts on its words', async ({ page }) => {
  for (const type of ['token', 'schedule', 'firstThen'] as const) {
    await show(page, type, 3, 3);
    await expect(page.getByRole('button', { name: 'Ще раз' })).toBeVisible();
    await expect.poll(() => focused(page)).not.toMatch(/^(body|button)/);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Ще раз' })).toBeVisible();
  }
  await show(page, 'choice', 3, 1);
  await expectFocus(page, /^span: Мій вибір/);
});

test('games, the timer and scales start on the first card or the heading', async ({ page }) => {
  await page.goto('/games');
  await page.getByRole('button', { name: 'Почати гру' }).click();
  await expect(page.locator('.show-stage .card').first()).toBeFocused();

  await page.goto('/timer');
  await page.getByRole('button', { name: 'Запустити таймер' }).click();
  await expect(page.getByRole('timer')).toBeFocused();

  await page.goto('/scales');
  await page.getByRole('button', { name: /голос/i }).first().click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  await expectFocus(page, /^h1: /);
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  await expect(page.locator('.level-btn').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await page.waitForURL(/\/scales\/[^/]+$/);
  await expect(page.getByRole('link', { name: 'Показати дитині' })).toBeFocused();
});

test('a second press at the end of a game keeps its reward', async ({ page }) => {
  await page.goto('/games');
  await page.getByRole('button', { name: 'Знайди пару', exact: true }).click();
  await page.getByLabel('Кількість пар').selectOption({ label: '2' });
  await page.getByRole('button', { name: 'Почати гру' }).click();
  const cards = page.locator('.show-stage .card');
  const seen = new Map<string, number>();
  for (let i = 0; i < 4 && !(await page.locator('.star').count()); i++) {
    await cards.nth(i).press('Enter');
    const name = (await cards.nth(i).getAttribute('aria-label'))!.split(',')[0];
    const twin = seen.get(name);
    if (twin === undefined) seen.set(name, i);
    if (i === 1) await page.waitForTimeout(1500);
  }
  for (const twin of [0, 1, 2, 3]) {
    if (await page.getByRole('button', { name: 'Ще раз' }).count()) break;
    const names: string[] = [];
    for (let i = 0; i < 4; i++) {
      if (/правильно/.test((await cards.nth(i).getAttribute('aria-label'))!)) continue;
      if (i === twin) continue;
      await cards.nth(twin).press('Enter');
      await cards.nth(i).press('Enter');
      names.push((await cards.nth(i).getAttribute('aria-label'))!);
      if (/правильно/.test(names.at(-1)!)) break;
      await page.waitForTimeout(1500);
    }
  }
  const again = page.getByRole('button', { name: 'Ще раз' });
  await expect(again).toBeVisible();
  await expectFocus(page, /^div: Готово!/);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(again).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(again).toBeFocused();
});

test('the way back from a board leads to its link in the list', async ({ page }) => {
  await store(page, 'schedule', 3);
  await page.reload();
  const card = page.locator('app-board-card').filter({ hasText: 'Моя дошка' });
  const link = card.getByRole('link', { name: 'Показати', exact: true });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.show-stage')).toBeVisible();
  await expect.poll(() => focused(page)).not.toBe('body');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/');
  await expect(link).toBeFocused();
});

test('leaving with a held key does not open the board again', async ({ page }) => {
  await store(page, 'schedule', 3);
  await page.reload();
  const link = page.locator('app-board-card').getByRole('link', { name: 'Показати', exact: true });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.show-stage')).toBeVisible();
  await page.locator('.show-btn--exit').focus();
  await hold(page, 'Enter', 40);
  await expect(page).toHaveURL('/');
  await expect(link).toBeFocused();
});

test('a new board, and a page opened from the menu, start on their heading', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  expect(await focused(page)).toBe('body'); // The first page is the browser's own business.
  await page
    .getByRole('button', { name: /Спочатку → Потім/ })
    .first()
    .click();
  await page.waitForURL(/\/edit$/);
  await expectFocus(page, /^h1: Редактор дошки/);
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await page.goto('/about');
  await page.getByRole('main').getByRole('link').first().focus();
  // A link that stays keeps the focus.
  const stories = page.getByRole('navigation').getByRole('link', { name: 'Історії' });
  await stories.click();
  await expect(page).toHaveURL('/stories');
  await expect(stories).toBeFocused();
});

test('a child comes back to the tile it opened', async ({ page }) => {
  await store(page, 'schedule', 3, 2);
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: 'Додати дошку «Моя дошка»' }).click();
  await page.getByRole('button', { name: '1 хв', exact: true }).click();
  await page.getByRole('button', { name: /Додати таймер · 1 хв/ }).click();
  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  await expect(page.locator('.kid-tile')).toHaveCount(2);
  await expectFocus(page, /^h1: Дитячий екран/);

  const tile = page.locator('.kid-tile').filter({ hasText: 'Моя дошка' });
  await tile.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.presentation button:focus')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(celebration(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expectFocus(page, /^button: До вибору/);
  // Held on: it must not open the tile it comes back to.
  await hold(page, 'Enter', 30);
  await expect(page).toHaveURL(/\/kid$/);
  await expect(tile).toBeFocused();

  const timer = page.locator('.kid-tile').filter({ hasText: 'хв' });
  await timer.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('timer')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/kid$/);
  await expect(timer).toBeFocused();
  await exitAsAdult(page);
  await expectFocus(page, /^h1: /);
});

test('a tap gets no ring around the heading and never the keyboard of a phone', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    locale: 'uk-UA',
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await page.route(/arasaac/, (route) => route.abort());
  await page.goto('/scales');
  await page.getByRole('button', { name: /голос/i }).first().tap();
  await page.waitForURL(/\/scales\/[^/]+$/);
  await expectFocus(page, /^h1: /);
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe(
    'none',
  );
  await context.close();
});
