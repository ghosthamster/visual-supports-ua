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
