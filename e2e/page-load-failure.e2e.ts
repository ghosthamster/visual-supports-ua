import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';
import { expectNoAdultShell, KID_SESSION_KEY } from './kid-helpers';

const message = (page: Page) => page.locator('.page-failure');
const retry = (page: Page) => message(page).getByRole('button', { name: 'Спробувати ще раз' });
const about = (page: Page) => page.locator('footer').getByRole('link', { name: 'Про проєкт' });
const heading = (page: Page) => page.locator('main h1').first();

/** No script arrives any more; what the page has loaded already goes on working. */
async function blockScripts(page: Page): Promise<() => Promise<void>> {
  await page.waitForLoadState('networkidle');
  await page.route('**/*.js', (route) => route.abort());
  return () => page.unroute('**/*.js');
}

/** Only the code of one page does not arrive, so the app itself can start. */
async function blockPage(page: Page, from: string, path: string): Promise<() => Promise<void>> {
  await page.goto(from);
  await page.waitForLoadState('networkidle');
  const files = new Set<string>();
  page.on('request', (request) => {
    if (request.resourceType() === 'script') files.add(new URL(request.url()).pathname);
  });
  await page.locator(`a[href="${path}"]`).last().click();
  await expect(page).toHaveURL(path);
  await page.waitForLoadState('networkidle');
  page.removeAllListeners('request');
  expect(files.size).toBeGreaterThan(0);
  const blocked = (url: URL) => files.has(url.pathname);
  await page.route(blocked, (route) => route.abort());
  return () => page.unroute(blocked);
}

test('a page that does not load is said so; the retry opens it', async ({ page }) => {
  await page.goto('/');
  await expect(heading(page)).toHaveText('Мої дошки');
  const unblock = await blockScripts(page);
  await about(page).click();
  await expect(message(page)).toContainText('Сторінка не відкрилася. Перевірте інтернет.');
  await expect(heading(page)).toHaveText('Мої дошки');
  await expect(about(page)).toBeFocused();

  await message(page).getByRole('button', { name: 'Закрити' }).click();
  await expect(message(page)).toHaveCount(0);
  await expect(heading(page)).toBeFocused();

  await about(page).click();
  await expect(message(page)).toBeVisible();
  await unblock();
  await retry(page).click();
  await expect(page).toHaveURL('/about');
  await expect(heading(page)).toHaveText('Про проєкт');
  await expect(message(page)).toHaveCount(0);
});

test('without a network the retry keeps the page', async ({ page, context }) => {
  await page.goto('/');
  await expect(heading(page)).toHaveText('Мої дошки');
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.locator('.main-nav a[href="/talk"]').click();
  await expect(message(page)).toBeVisible();
  await retry(page).click();
  await expect(message(page)).toContainText('Поки не вийшло.');
  await expect(retry(page)).toBeFocused();
  await expect(heading(page)).toHaveText('Мої дошки');
  await context.setOffline(false);
  await retry(page).click();
  await expect(heading(page)).toHaveText('Дошки спілкування');
});

test('a first page that does not load has a message, and nothing loads again by itself', async ({
  page,
}) => {
  const unblock = await blockPage(page, '/', '/about');
  let loads = 0;
  page.on('load', () => loads++);
  await page.goto('/about');
  await expect(message(page)).toContainText('Сторінка не відкрилася.');
  await expect(message(page).getByRole('button')).toHaveCount(1);
  await expect(heading(page)).toHaveCount(0);

  // The server answers, so the press loads the address in full, once.
  await retry(page).click();
  await expect.poll(() => loads).toBe(2);
  await expect(message(page)).toContainText('Сторінка не відкрилася.');
  await page.waitForLoadState('networkidle');
  expect(loads).toBe(2);

  await unblock();
  await retry(page).click();
  await expect(page).toHaveURL('/about');
  await expect(heading(page)).toHaveText('Про проєкт');
});

test('the home page that did not load opens too', async ({ page }) => {
  const unblock = await blockPage(page, '/about', '/');
  await page.goto('/');
  await expect(message(page)).toBeVisible();
  await unblock();
  await retry(page).click();
  await expect(heading(page)).toHaveText('Мої дошки');
  await expect(message(page)).toHaveCount(0);
});

test('a child session goes back to the child screen without this message', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'vs-ua-kid-home',
      JSON.stringify({ tiles: [{ kind: 'timer', durationSec: 60 }] }),
    ),
  );
  await page.goto('/kid');
  await expect(page.locator('.kid-tile').first()).toBeVisible();
  const unblock = await blockScripts(page);
  const failed = page.waitForEvent('requestfailed', (request) => request.url().includes('.js'));
  await page.locator('.kid-tile').first().click();
  await failed;
  await expect(page).toHaveURL('/kid');
  await expect(page.locator('.kid-tile').first()).toBeVisible();
  await expectNoAdultShell(page);
  await expect(message(page)).toHaveCount(0);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), KID_SESSION_KEY)).not.toBeNull();
  await unblock();
});

for (const text of ['100%', '200%']) {
  test(`320 px, ${text} text: the message is in view and covers no bar`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await seedChildren(page, {
      children: {},
      pictures: { p1: 'чистити зуби' },
      boards: [{ id: 'one', title: 'Ранок', symbols: ['p1'] }],
    });
    await page.goto('/');
    await page.addStyleTag({ content: `html { font-size: ${text} !important }` });
    await page.getByRole('button', { name: /^Інші дії/ }).click();
    await page.getByRole('button', { name: /^Видалити/ }).click();
    await page
      .locator('dialog[open]')
      .getByRole('button', { name: 'Видалити', exact: true })
      .click();
    const offer = page.locator('app-undo-offer .has-undo');
    await expect(offer).toBeVisible();
    await blockScripts(page);
    await page.locator('.main-nav a[href="/talk"]').click();
    await expect(message(page)).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
    const box = (await message(page).boundingBox())!;
    const undo = (await offer.boundingBox())!;
    const nav = (await page.locator('.main-nav').boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(undo.y);
    expect(undo.y + undo.height).toBeLessThanOrEqual(nav.y);
    for (const button of await message(page).getByRole('button').all()) {
      await button.scrollIntoViewIfNeeded();
      const { x, width, height } = (await button.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(box.x);
      expect(x + width).toBeLessThanOrEqual(box.x + box.width);
      expect(height).toBeGreaterThanOrEqual(44);
      expect(await brokenWords(button)).toEqual([]);
      expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}
