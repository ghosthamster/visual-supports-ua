import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { expect, test } from './fixtures';

const COUNT = 60;
/** The newest board comes first in the list. */
const NEWEST = 'Дошка 60';
const OLDEST = 'Дошка 1';

const cards = (page: Page) => page.locator('app-board-card');
const card = (page: Page, title: string) => page.getByRole('article', { name: title, exact: true });
const pictures = (page: Page) => cards(page).locator('img');
const search = (page: Page) => page.getByRole('searchbox');
const tick = (page: Page, title: string) =>
  page.getByRole('checkbox', { name: `Надрукувати «${title}»`, exact: true });
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** 60 boards with four pictures each, all different. */
async function openManyBoards(page: Page): Promise<void> {
  const pictureIds = Array.from({ length: COUNT * 4 }, (_, i) => `p${i}`);
  await seedChildren(page, {
    pictures: Object.fromEntries(pictureIds.map((id) => [id, `слово ${id}`])),
    boards: Array.from({ length: COUNT }, (_, i) => ({
      id: `b${i + 1}`,
      title: `Дошка ${i + 1}`,
      type: i % 2 ? 'schedule' : 'choice',
      symbols: pictureIds.slice(i * 4, i * 4 + 4),
    })),
  });
  await expect(cards(page)).toHaveCount(COUNT);
}

/** All pictures of a card are loaded, not only there. */
async function expectPictures(page: Page, title: string): Promise<void> {
  await expect
    .poll(() =>
      card(page, title)
        .locator('img')
        .evaluateAll((images) => images.map((img) => (img as HTMLImageElement).naturalWidth)),
    )
    .toEqual([64, 64, 64, 64]);
}

/** Keeps the boards (or another table) of all tabs from being read until the returned function is called. */
async function holdBoards(page: Page, table = 'boards'): Promise<() => Promise<void>> {
  const other = await page.context().newPage();
  await other.goto('/about');
  await other.evaluate(async (table) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('visual-supports-ua');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const store = db.transaction(table, 'readwrite').objectStore(table);
    let held = true;
    window.addEventListener('release-boards', () => (held = false));
    const hold = () => {
      store.get('none').onsuccess = () => (held ? hold() : db.close());
    };
    hold();
  }, table);
  await page.bringToFront();
  return async () => {
    await other.evaluate(() => window.dispatchEvent(new Event('release-boards')));
    await other.close();
  };
}

for (const width of [390, 1280]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('only pictures near the screen are read, and the page does not jump on the way down', async ({
      page,
    }) => {
      await openManyBoards(page);
      await expect(page.locator('.later')).toHaveCount(0);
      await expectPictures(page, NEWEST);
      expect(await pictures(page).count()).toBeLessThan(COUNT * 2);

      const height = () => page.evaluate(() => document.documentElement.scrollHeight);
      const before = await height();
      await card(page, OLDEST).scrollIntoViewIfNeeded();
      await expectPictures(page, OLDEST);
      expect(await height()).toBe(before);
    });

    test('Back returns to the same place in the list', async ({ page }) => {
      await openManyBoards(page);
      const middle = card(page, 'Дошка 20');
      await middle.scrollIntoViewIfNeeded();
      const place = await scrollY(page);
      expect(place).toBeGreaterThan(1000);
      await middle.getByRole('link', { name: 'Відкрити' }).click();
      await expect(page.getByLabel('Назва дошки')).toHaveValue('Дошка 20');
      await page.goBack();
      await expect.poll(() => scrollY(page)).toBe(place);
      await expect(middle).toBeInViewport();
      await expectPictures(page, 'Дошка 20');
      await expect(cards(page)).toHaveCount(COUNT);
    });
  });
}

test('search and the filter by kind look through all boards, and clearing brings all back', async ({
  page,
}) => {
  await openManyBoards(page);
  await search(page).fill(OLDEST);
  // «1» is a whole number: 10–19 are not found.
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByText('Знайдено дошок: 1', { exact: true })).toBeVisible();
  await expectPictures(page, OLDEST);
  await search(page).fill('');
  await expect(cards(page)).toHaveCount(COUNT);
  await expect(cards(page).first().getByRole('article')).toHaveAccessibleName(NEWEST);
  await expect(cards(page).last().getByRole('article')).toHaveAccessibleName(OLDEST);

  await page.getByLabel('Вид дошки').selectOption('choice');
  await expect(page.getByText('Знайдено дошок: 30', { exact: true })).toBeVisible();
  await expect(cards(page)).toHaveCount(COUNT / 2);
});

test('boards far down the list are chosen for printing, and Back keeps the ticks and the place', async ({
  page,
}) => {
  await openManyBoards(page);
  await page.getByRole('button', { name: 'Надрукувати кілька' }).click();
  await tick(page, NEWEST).check();
  await search(page).fill(OLDEST);
  await tick(page, OLDEST).check();
  await search(page).fill('');
  await expect(page.getByText('Вибрано дошок: 2', { exact: true })).toBeVisible();
  await tick(page, 'Дошка 20').check();
  const place = await scrollY(page);
  expect(place).toBeGreaterThan(1000);
  await page.getByRole('button', { name: 'До друку' }).click();
  await expect(page).toHaveURL(/\/board\/print\?id=b60&id=b20&id=b1$/);
  await expect(page.getByText(/^Дошок: 3, разом/)).toBeVisible();

  await page.goBack();
  await expect(page.getByText('Вибрано дошок: 3', { exact: true })).toBeVisible();
  await expect.poll(() => scrollY(page)).toBe(place);
  for (const title of [NEWEST, 'Дошка 20', OLDEST]) await expect(tick(page, title)).toBeChecked();
});

test('after Back, a teacher who scrolls before the boards are read is not moved', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openManyBoards(page);
  await card(page, 'Дошка 20').scrollIntoViewIfNeeded();
  await card(page, 'Дошка 20').getByRole('link', { name: 'Відкрити' }).click();
  await expect(page.getByLabel('Назва дошки')).toHaveValue('Дошка 20');
  // Dexie remembers a list that was shown a moment ago; after a few seconds it is read again.
  await page.waitForTimeout(4000);
  const release = await holdBoards(page);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Мої дошки' })).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, -2000);
  await expect.poll(() => scrollY(page)).toBe(0);
  await release();
  await expect(cards(page)).toHaveCount(COUNT);
  await page.waitForTimeout(300);
  expect(await scrollY(page)).toBe(0);
});

test('Back keeps the place in the boards of one child, also when the children are read late', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await seedChildren(page, {
    children: { c1: 'Марко', c2: 'Соня' },
    boards: Array.from({ length: COUNT }, (_, i) => ({
      id: `b${i + 1}`,
      title: `Дошка ${i + 1}`,
      child: i % 3 ? 'c2' : 'c1',
    })),
  });
  const filter = page.getByLabel('Профіль дитини');
  await filter.selectOption('Марко');
  await expect(cards(page)).toHaveCount(COUNT / 3);
  await card(page, 'Дошка 19').scrollIntoViewIfNeeded();
  const place = await scrollY(page);
  expect(place).toBeGreaterThan(1000);
  // A page that reads no profiles: Dexie forgets them after a few seconds.
  await page.locator('a[href="/about"]').first().dispatchEvent('click');
  await expect(page).toHaveURL(/\/about$/);
  await page.waitForTimeout(4000);
  const release = await holdBoards(page, 'childProfiles');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Мої дошки' })).toBeVisible();
  await page.waitForTimeout(300);
  // Not the boards of the other children for a moment.
  await expect(cards(page)).toHaveCount(0);
  await release();
  await expect(cards(page)).toHaveCount(COUNT / 3);
  await expect(filter).toHaveValue('c1');
  await expect.poll(() => scrollY(page)).toBe(place);
});

test('sharing waits for a copy that is being made: its menu is about to close', async ({
  page,
}) => {
  await openManyBoards(page);
  await card(page, NEWEST)
    .getByRole('button', { name: /^Інші дії/ })
    .click();
  const share = page.getByRole('button', { name: 'Поділитися' });
  const release = await holdBoards(page);
  await page.getByRole('button', { name: 'Дублювати' }).click();
  await expect(share).toHaveAttribute('aria-disabled', 'true');
  await share.click({ force: true });
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await release();
  await expect(cards(page)).toHaveCount(COUNT + 1);

  await card(page, NEWEST)
    .getByRole('button', { name: /^Інші дії/ })
    .click();
  await share.click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();
});

test('the keyboard goes through every board', async ({ page }) => {
  await openManyBoards(page);
  await page.getByRole('button', { name: 'Надрукувати кілька' }).press('Enter');
  await expect(tick(page, NEWEST)).toBeFocused();
  for (let i = 1; i < COUNT; i++) await page.keyboard.press('Tab');
  await expect(tick(page, OLDEST)).toBeFocused();
  await expect(tick(page, OLDEST)).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Скасувати' })).toBeFocused();
});

test('a board deleted in another tab leaves the list, which stays where it is', async ({
  page,
}) => {
  await openManyBoards(page);
  await card(page, OLDEST)
    .getByRole('button', { name: /^Інші дії/ })
    .click();
  const place = await scrollY(page);

  const other = await page.context().newPage();
  await other.goto('/');
  await other.getByRole('button', { name: 'Інші дії для «Дошка 2»' }).click();
  await other.getByRole('button', { name: 'Видалити', exact: true }).click();
  await other.locator('dialog[open]').getByRole('button', { name: 'Видалити' }).click();
  await expect(cards(other)).toHaveCount(COUNT - 1);
  // Brought back with the button of the same page, it returns to its place.
  await other.getByRole('button', { name: 'Повернути' }).click();
  await expect(
    cards(other)
      .nth(COUNT - 2)
      .getByRole('article'),
  ).toHaveAccessibleName('Дошка 2');
  await other.getByRole('button', { name: 'Інші дії для «Дошка 3»' }).click();
  await other.getByRole('button', { name: 'Видалити', exact: true }).click();
  await other.locator('dialog[open]').getByRole('button', { name: 'Видалити' }).click();
  await expect(card(other, 'Дошка 3')).toHaveCount(0);
  await other.close();

  await expect(cards(page)).toHaveCount(COUNT - 1);
  await expect(card(page, 'Дошка 3')).toHaveCount(0);
  // The open menu of the last card is still open: its card was not drawn anew.
  await expect(page.getByRole('button', { name: 'Перейменувати' })).toBeVisible();
  expect(Math.abs((await scrollY(page)) - place)).toBeLessThan(500);
});
