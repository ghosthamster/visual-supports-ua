import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { expect, horizontalOverflow, mockArasaac, test } from './fixtures';
import { exitAsAdult, launchKidScreen } from './kid-helpers';

const whose = (page: Page) => page.getByLabel('Для кого екран');
const chosenTiles = (page: Page) => page.locator('.selected-item .item-title');
const kidTiles = (page: Page) => page.locator('.kid-tile__label');

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const blocking = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
  expect(blocking.map(({ id, nodes }) => [id, nodes.map(({ target }) => target)])).toEqual([]);
}

/** The common screen has the timer; Соня has the timer and her board, Максим the common tiles. */
async function arrange(page: Page): Promise<void> {
  await seedChildren(page, {
    children: { m: 'Максим', s: 'Соня' },
    boards: [{ id: 'one', title: 'Ранок Соні', child: 's', words: ['Сніданок'] }],
  });
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: /Додати таймер · 5 хв/ }).click();
  await whose(page).selectOption({ label: 'Соня · спільні плитки' });
  await expect(page.getByText('Зараз у цієї дитини спільні плитки.')).toBeVisible();
  await page.getByRole('button', { name: 'Додати дошку «Ранок Соні — Соня»' }).click();
  await expect(chosenTiles(page)).toHaveText(['Таймер · 5 хв', 'Ранок Соні']);
}

test('each child has a screen, the common tiles stay as they were', async ({ page }) => {
  await arrange(page);
  await launchKidScreen(page, 2);
  await expect(kidTiles(page)).toHaveText(['Таймер · 5 хв', 'Ранок Соні']);
  // Nothing on the child's screen tells or asks whose it is.
  await expect(page.getByText('Соня', { exact: true })).toHaveCount(0);
  await expect(page.locator('select')).toHaveCount(0);
  await page.reload();
  await expect(kidTiles(page)).toHaveCount(2);
  await exitAsAdult(page);

  // The choice is remembered.
  await expect(whose(page)).toHaveValue('s');
  await whose(page).selectOption('m');
  await expect(chosenTiles(page)).toHaveText(['Таймер · 5 хв']);
  await launchKidScreen(page, 1);
  await exitAsAdult(page);

  await whose(page).selectOption('s');
  await page.getByRole('button', { name: 'Повернутися до спільних плиток' }).click();
  await expect(chosenTiles(page)).toHaveCount(1);
  const back = page.getByRole('button', { name: 'Повернути окремі плитки' });
  await expect(back).toBeFocused();
  await back.press('Enter');
  await expect(chosenTiles(page)).toHaveCount(2);
});

test('Forward does not open an item of the child who had the tablet before', async ({ page }) => {
  await arrange(page);
  await launchKidScreen(page, 2);
  await page.getByRole('button', { name: /Ранок Соні/ }).click();
  await expect(page).toHaveURL(/\/board\/one\/show/);
  await page.goBack();
  await expect(kidTiles(page)).toHaveCount(2);
  // In the session of the same child it does.
  await page.goForward();
  await expect(page).toHaveURL(/\/board\/one\/show/);
  await page.goBack();
  await exitAsAdult(page);

  await whose(page).selectOption('m');
  await launchKidScreen(page, 1);
  await page.evaluate(() => {
    (window as unknown as { popped: Promise<unknown> }).popped = new Promise((resolve) =>
      addEventListener('popstate', resolve, { once: true }),
    );
  });
  await page.goForward();
  await page.evaluate(() =>
    (window as unknown as { popped: Promise<unknown> }).popped.then(() => 0),
  );
  await expect(page).toHaveURL(/\/kid$/);
  await expect(kidTiles(page)).toHaveText(['Таймер · 5 хв']);
});

test('a teacher without child profiles is asked nothing', async ({ page }) => {
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: /Додати таймер · 5 хв/ }).click();
  await expect(page.locator('.selected-item')).toHaveCount(1);
  await expect(whose(page)).toHaveCount(0);
});

test('a relaunch of the installed app opens the screen of the same child', async ({ page }) => {
  const relaunch = async (from: Page): Promise<Page> => {
    const next = await from.context().newPage();
    await mockArasaac(next);
    await next.addInitScript(() =>
      Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }),
    );
    await from.close();
    return next;
  };
  let app = await relaunch(page);
  await arrange(app);
  await launchKidScreen(app, 2);
  app = await relaunch(app);
  await app.goto('/settings');
  await expect(app).toHaveURL(/\/kid$/);
  await expect(kidTiles(app)).toHaveText(['Таймер · 5 хв', 'Ранок Соні']);
});

test('the tiles of a child go with the profile and come back with it', async ({ page }) => {
  await arrange(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Видалити профіль «Соня»' }).click();
  const confirm = page.getByRole('dialog', { name: 'Видалити профіль «Соня»?' });
  await expect(confirm).toContainText('Окремі плитки дитячого екрана цієї дитини зникнуть');
  await confirm.getByRole('button', { name: 'Видалити', exact: true }).click();
  await expect(page.getByText('Профіль «Соня» видалено.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('vs-ua-kid-home-sets'))).toBeNull();

  await page.getByRole('button', { name: 'Повернути профіль' }).click();
  await expect(page.getByRole('button', { name: 'Видалити профіль «Соня»' })).toBeVisible();
  await page.goto('/kid/setup');
  await expect(whose(page)).toHaveValue('s');
  await expect(chosenTiles(page)).toHaveText(['Таймер · 5 хв', 'Ранок Соні']);
  // The board is hers again too.
  await page.getByLabel('Профіль дитини').selectOption('s');
  await expect(page.getByRole('button', { name: /дошка «Ранок Соні — Соня»/ })).toBeVisible();
});

test('a deleted board comes back to the screen of the child who had it', async ({ page }) => {
  await arrange(page);
  await whose(page).selectOption('');
  const other = await page.context().newPage();
  await other.goto('/kid/setup');
  await whose(other).selectOption('s');
  await expect(chosenTiles(other)).toHaveCount(2);

  await page.goto('/');
  const card = page.locator('app-board-card').filter({ hasText: 'Ранок Соні' });
  await card.getByRole('button', { name: /^Інші дії/ }).click();
  await card.getByRole('button', { name: /^Видалити/ }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Видалити', exact: true }).click();
  await expect(chosenTiles(other)).toHaveCount(1);
  await other.goto('/about');
  await page.getByRole('button', { name: 'Повернути дошку' }).click();
  await expect(card).toBeVisible();
  await other.goto('/kid/setup');
  await expect(chosenTiles(other)).toHaveText(['Таймер · 5 хв', 'Ранок Соні']);
});

test('the shelter pack goes to the screen the teacher chose', async ({ page }) => {
  await arrange(page);
  await page.goto('/shelter');
  await page.getByRole('button', { name: 'Створити набір' }).click();
  await page.getByRole('button', { name: 'Додати на дитячий екран' }).click();
  const dialog = page.getByRole('dialog', { name: 'Додати на дитячий екран' });
  await expect(dialog.getByLabel('Для кого екран')).toHaveValue('s');
  await expect(dialog.getByRole('status')).toContainText('4 з 6');
  await dialog.getByLabel('Для кого екран').selectOption('');
  await expect(dialog.getByRole('status')).toContainText('5 з 6');
  await dialog.getByLabel('Увесь набір однією плиткою').check();
  await dialog.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.goto('/kid/setup');
  await expect(whose(page)).toHaveValue('');
  await expect(chosenTiles(page)).toHaveCount(4);
  await whose(page).selectOption('s');
  await expect(chosenTiles(page)).toHaveCount(2);
});

for (const theme of ['day', 'night', 'contrast'] as const) {
  test(`axe and 320 px with 200 % text in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('vs-ua-theme', t), theme);
    await arrange(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await expect.poll(() => horizontalOverflow(page)).toBe(0);
    await page.getByRole('button', { name: 'Повернутися до спільних плиток' }).click();
    await expect.poll(() => horizontalOverflow(page)).toBe(0);
    await expectAccessible(page);
  });
}

test('without profiles the setup says how each child can have own tiles, and leads there', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/kid/setup');
  const line = page.getByText('На пристрої кілька дітей?');
  await line.getByRole('link', { name: '«Налаштуваннях»' }).click();
  await page.waitForURL('**/settings#profiles');
  const heading = page.locator('#profiles');
  await expect(heading).toBeFocused();
  // Between the header and the bottom navigation, which lie over the page.
  const header = (await page.locator('header.app-header').boundingBox())!;
  const nav = (await page.getByRole('navigation', { name: 'Основна навігація' }).boundingBox())!;
  const box = (await heading.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(nav.y + 1);

  await page.getByRole('button', { name: 'Додати профіль' }).click();
  await page.getByLabel('Ім’я або псевдонім').fill('Соня');
  await page.getByRole('button', { name: 'Зберегти', exact: true }).click();
  await expect(page.getByText('Соня', { exact: true })).toBeVisible();
  await page.goto('/kid/setup');
  await expect(page.getByLabel('Для кого екран')).toBeVisible();
  await expect(line).toHaveCount(0);
});
