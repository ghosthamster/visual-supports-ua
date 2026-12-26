import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// A ready board or scale shown to the child without a copy: everything works, nothing is stored.

test.use({ viewport: { width: 390, height: 844 } });

/** Every record of the database, to compare it before and after. */
async function database(page: Page): Promise<string> {
  // The app makes the database a moment after its first page: opened earlier, it would be an empty one.
  await expect
    .poll(() => page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name)))
    .toContain('visual-supports-ua');
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const names = [...open.result.objectStoreNames];
          const tx = open.result.transaction(names);
          const all = names.map((name) => tx.objectStore(name).getAll());
          tx.oncomplete = () => {
            open.result.close();
            resolve(JSON.stringify(all.map((request, i) => [names[i], request.result])));
          };
        };
      }),
  );
}

const dialog = (page: Page) => page.getByRole('dialog', { name: /Режим показу/ });
const pressed = (page: Page) => dialog(page).locator('.presentation [aria-pressed="true"]');
const showLink = (page: Page) => page.getByRole('link', { name: 'Показати дитині' });

test('from the gallery to a ready schedule and back: ticks, reload, nothing stored', async ({
  page,
}) => {
  await page.goto('/templates');
  await page.getByRole('searchbox', { name: 'Пошук готових дошок' }).fill('мити руки крок');
  await page.getByRole('link', { name: 'Переглянути дошку «Мити руки крок за кроком»' }).click();
  await expect(page).toHaveURL(/\/templates\/wash-hands$/);
  await expect(page.getByRole('button', { name: 'Створити свою копію' })).toBeVisible();
  const before = await database(page);

  await showLink(page).click();
  await expect(page).toHaveURL(/\/templates\/wash-hands\/show$/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/templates\/wash-hands$/,
  );
  const cards = dialog(page).locator('.presentation button[aria-pressed]');
  await expect(cards).toHaveCount(7);
  await expect(dialog(page).getByText('намилити руки')).toBeVisible();
  await cards.nth(0).click();
  await cards.nth(1).click();
  await expect(pressed(page)).toHaveCount(2);

  // A reload starts anew, and the way out is still one step back.
  await page.reload();
  await expect(cards).toHaveCount(7);
  await expect(pressed(page)).toHaveCount(0);
  await cards.nth(0).click();
  await expect(pressed(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/templates\/wash-hands$/);
  await expect(page.getByRole('heading', { level: 1, name: /Мити руки/ })).toBeVisible();
  expect(await database(page)).toBe(before);
  await page.goBack();
  await expect(page).toHaveURL(/\/templates$/);
  await expect(page.getByRole('searchbox', { name: 'Пошук готових дошок' })).toHaveValue(
    'мити руки крок',
  );
  await page.goto('/');
  await expect(page.locator('app-board-card')).toHaveCount(0);
});

for (const [kind, id] of [
  ['first-then', 'lesson-break'],
  ['choice', 'snack'],
  ['token', 'tokens'],
  ['week', 'school-week'],
]) {
  test(`a tap works on a ready ${kind} board and is not stored`, async ({ page }) => {
    await page.goto(`/templates/${id}`);
    const before = await database(page);
    await showLink(page).click();
    await dialog(page).locator('.presentation button[aria-pressed]').first().click();
    await expect(pressed(page)).toHaveCount(1);
    await page.waitForTimeout(500);
    expect(await database(page)).toBe(before);
  });
}

test('«Назад» of the browser leaves show mode, and the focus returns to «Показати дитині»', async ({
  page,
}) => {
  await page.goto('/templates/lesson-break');
  await showLink(page).click();
  await expect(dialog(page)).toBeVisible();
  // Pulling the page down would reload it, and the ticks are stored nowhere.
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior', 'none');
  await page.goBack();
  await expect(page).toHaveURL(/\/templates\/lesson-break$/);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior', 'auto');
  await expect(showLink(page)).toBeFocused();
});

test('a held Enter on «Показати дитині» opens the board and ticks nothing', async ({ page }) => {
  await page.goto('/templates/wash-hands');
  await showLink(page).focus();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(30);
  }
  await page.keyboard.up('Enter');
  await expect(dialog(page)).toBeVisible();
  await expect(pressed(page)).toHaveCount(0);
  // The next press is a new one.
  await page.keyboard.press('Enter');
  await expect(pressed(page)).toHaveCount(1);
});

test('opened by its own address, it closes to the page of the ready item', async ({ page }) => {
  for (const path of ['/templates/wash-hands', '/scales/ready/voice']) {
    await page.goto(`${path}/show`);
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(new RegExp(`${path}$`));
  }
});

test('without its pictures the words stay, and no broken picture is shown', async ({ page }) => {
  await page.route('https://static.arasaac.org/**', (route) => route.abort());
  await page.goto('/templates/wash-hands/show');
  await expect(dialog(page).getByText('намилити руки')).toBeVisible();
  for (const picture of await dialog(page).locator('.presentation img').all()) {
    await expect(picture).toBeHidden();
  }
});

test('a ready scale: a level, the sound button, and nothing stored', async ({ page }) => {
  await page.goto('/scales/ready/voice');
  const before = await database(page);
  await showLink(page).click();
  await expect(page).toHaveURL(/\/scales\/ready\/voice\/show$/);
  const level = dialog(page).getByRole('button', { name: /Шепіт/ }).first();
  await level.click();
  await expect(level).toHaveAttribute('aria-pressed', 'true');
  const sound = dialog(page).getByRole('toolbar').locator('button[aria-pressed]').first();
  const was = await sound.getAttribute('aria-pressed');
  await sound.click();
  await expect(sound).not.toHaveAttribute('aria-pressed', was!);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/scales\/ready\/voice$/);
  expect(await database(page)).toBe(before);
});
