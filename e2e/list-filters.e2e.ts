// The search and the filters of the home page and of the stories are there again after Back.
import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { expect, test } from './fixtures';

test.use({ viewport: { width: 390, height: 800 } });

const search = (page: Page) => page.getByRole('searchbox');
const child = (page: Page) => page.getByLabel('Профіль дитини');
const boards = (page: Page) => page.locator('app-board-card');
const stories = (page: Page) => page.locator('app-story-card');
const menu = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name }).first().click();
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

const COUNT = 24;

async function seed(page: Page): Promise<void> {
  await seedChildren(page, {
    children: { c1: 'Марко', c2: 'Соня' },
    pictures: { tooth: 'чистити зуби' },
    boards: Array.from({ length: COUNT }, (_, i) => ({
      id: `b${i + 1}`,
      title: `Дошка ${i + 1}`,
      type: i % 2 ? 'schedule' : 'choice',
      child: i < 16 ? 'c1' : 'c2',
      symbols: ['tooth'],
    })),
  });
  await page.evaluate(async (count) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('visual-supports-ua');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('stories', 'readwrite');
    for (let i = 1; i <= count; i++)
      tx.objectStore('stories').put({
        id: `s${i}`,
        title: i === 5 ? 'Наш потяг' : `Історія ${i}`,
        pages: [{ symbolIds: [], text: 'Сторінка' }],
        style: { fontSize: 'L', letterCase: 'asTyped' },
        childProfileId: i <= 16 ? 'c1' : 'c2',
        createdAt: i,
        updatedAt: i,
      });
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  }, COUNT);
}

/** Opens a card far down the narrowed list and comes back to the same place. */
async function thereAndBack(page: Page, card: string, back: RegExp): Promise<void> {
  const article = page.getByRole('article', { name: card, exact: true });
  await article.scrollIntoViewIfNeeded();
  const place = await scrollY(page);
  expect(place).toBeGreaterThan(500);
  await article.getByRole('link', { name: /^(Відкрити|Редагувати) / }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.goBack();
  await expect(page).toHaveURL(back);
  await expect.poll(() => scrollY(page)).toBe(place);
  await expect(article).toBeInViewport();
}

test('the home page keeps the search, the kind and the child, but not for a new visit', async ({
  page,
}) => {
  await seed(page);
  await expect(boards(page)).toHaveCount(COUNT);
  await page.getByLabel('Вид дошки').selectOption('schedule');
  // Found by the child's name and by the word of a picture.
  await search(page).fill('Марко зуби');
  await expect(boards(page)).toHaveCount(8);

  const kept = async () => {
    await expect(search(page)).toHaveValue('Марко зуби');
    await expect(page.getByLabel('Вид дошки')).toHaveValue('schedule');
    await expect(boards(page)).toHaveCount(8);
    await expect(page).toHaveURL(/\/$/);
    await expect(page).not.toHaveTitle(/Марко/);
  };
  await thereAndBack(page, 'Дошка 4', /\/$/);
  await kept();
  await page.reload();
  await kept();

  await menu(page, 'Історії');
  await expect(page).toHaveURL(/\/stories$/);
  await menu(page, 'Дошки');
  await expect(boards(page)).toHaveCount(COUNT);
  await expect(search(page)).toHaveValue('');
});

test('the stories keep the child and a search with a name out of the address', async ({ page }) => {
  await seed(page);
  await menu(page, 'Історії');
  await expect(stories(page)).toHaveCount(COUNT);
  await child(page).selectOption('Марко');
  await expect(stories(page)).toHaveCount(16);
  await thereAndBack(page, 'Історія 3', /\/stories$/);
  await expect(child(page)).toHaveValue('c1');
  await expect(stories(page)).toHaveCount(16);

  // A search in the address and the child, which is not there.
  await search(page).fill('потяг');
  await expect(page).toHaveURL(/\?q=/);
  await expect(stories(page)).toHaveCount(1);
  await page.reload();
  await expect(child(page)).toHaveValue('c1');
  await expect(stories(page)).toHaveCount(1);

  await child(page).selectOption('Усі профілі');
  await search(page).fill('Соня');
  await expect(stories(page)).toHaveCount(8);
  await expect(page).toHaveURL(/\/stories$/);
  await search(page).press('Tab');
  await page.reload();
  await expect(search(page)).toHaveValue('Соня');
  await expect(stories(page)).toHaveCount(8);
  await expect(page).toHaveURL(/\/stories$/);
  await expect(page).not.toHaveTitle(/Соня/);

  await menu(page, 'Дошки');
  await expect(boards(page)).toHaveCount(COUNT);
  await menu(page, 'Історії');
  await expect(stories(page)).toHaveCount(COUNT);
  await expect(search(page)).toHaveValue('');
});

test('«Видалити всі дані» leaves no search to come back to', async ({ page }) => {
  await seed(page);
  await search(page).fill('Марко');
  await expect(boards(page)).toHaveCount(16);
  await search(page).press('Tab');
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Видалити всі дані' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('ВИДАЛИТИ');
  await dialog.getByRole('button', { name: /^Видалити/ }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(search(page)).toHaveValue('');
});

test('the ready boards and card sets keep the search and the section, but not for a new visit', async ({
  page,
}) => {
  await page.goto('/templates');
  const found = page.locator('.found');
  await page.getByRole('button', { name: /^Школа/ }).click();
  const section = await found.textContent();
  // Left right after the last letter: a press on a board does not wait for the pause.
  await search(page).fill('урок');
  const narrowed = await found.textContent();
  expect(narrowed).not.toBe(section);
  const last = page.locator('.template-tile').last();
  await last.scrollIntoViewIfNeeded();
  const place = await scrollY(page);
  await last.click();
  await expect(page).toHaveURL(/\/board\/[^/]+\/edit$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/templates$/);
  await expect(search(page)).toHaveValue('урок');
  await expect(page.getByRole('button', { name: /^Школа/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(found).toHaveText(narrowed!);
  await expect.poll(() => scrollY(page)).toBe(place);

  await page.goto('/sets');
  const sets = page.locator('.set-tile');
  // `count` does not wait for the list.
  await expect(sets).not.toHaveCount(0);
  const all = await sets.count();
  await search(page).fill('ма');
  await expect(sets).not.toHaveCount(all);
  const some = await sets.count();
  expect(some).toBeGreaterThan(1);
  await sets.last().scrollIntoViewIfNeeded();
  const setPlace = await scrollY(page);
  expect(setPlace).toBeGreaterThan(300);
  await sets.last().click();
  await expect(page).toHaveURL(/\/sets\/[^/]+$/);
  await page.goBack();
  await expect(search(page)).toHaveValue('ма');
  await expect(sets).toHaveCount(some);
  await expect.poll(() => scrollY(page)).toBe(setPlace);
  await page.reload();
  await expect(search(page)).toHaveValue('ма');
  await expect(sets).toHaveCount(some);
  await menu(page, 'Дошки');
  // Else the next line only reloads the page that is still open.
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/sets');
  await expect(sets).toHaveCount(all);
  await expect(search(page)).toHaveValue('');
});

test('the dictionary keeps its search after coming back', async ({ page }) => {
  await page.goto('/vocabulary');
  const words = page.locator('.tile');
  const filter = page.getByLabel('Пошук у словнику');
  await expect(words).not.toHaveCount(0);
  // `count` does not wait for the list.
  await expect(words).not.toHaveCount(0);
  const all = await words.count();
  await filter.fill('ма');
  await expect(words).not.toHaveCount(all);
  const some = await words.count();
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => scrollY(page)).toBe(500);
  await menu(page, 'Дошки');
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(filter).toHaveValue('ма');
  await expect(words).toHaveCount(some);
  await expect.poll(() => scrollY(page)).toBe(500);

  await page.getByRole('checkbox', { name: /Лише без піктограми/ }).check();
  await expect(words).not.toHaveCount(some);
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /Лише без піктограми/ })).toBeChecked();
  await expect(filter).toHaveValue('ма');
});
