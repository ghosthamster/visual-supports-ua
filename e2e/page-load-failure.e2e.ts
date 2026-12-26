import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';
import { expectNoAdultShell, KID_SESSION_KEY } from './kid-helpers';

const message = (page: Page) => page.locator('.page-failure');
const retry = (page: Page) => message(page).getByRole('button', { name: 'Спробувати ще раз' });
const about = (page: Page) => page.locator('footer').getByRole('link', { name: 'Про проєкт' });
const heading = (page: Page) => page.locator('main h1').first();

/**
 * The pressed button is gone: the new page has the focus. Not when the browser remembers the failed
 * file, so that the address was loaded in full: that is a fresh page.
 */
function expectFocusAfterRetry(page: Page): () => Promise<void> {
  let loads = 0;
  page.on('load', () => loads++);
  return async () => {
    if (!loads) await expect(heading(page)).toBeFocused();
  };
}

/** No script arrives any more; what the page has loaded already goes on working. */
async function blockScripts(page: Page): Promise<() => Promise<void>> {
  await page.waitForLoadState('networkidle');
  await page.route('**/*.js', (route) => route.abort());
  return () => page.unroute('**/*.js');
}

/** Only the code of one page does not arrive, so the app itself can start. */
async function blockPage(
  page: Page,
  from: string,
  path: string,
  open = () => page.locator(`a[href="${path}"]`).last().click(),
): Promise<() => Promise<void>> {
  await page.goto(from);
  await page.waitForLoadState('networkidle');
  const files = new Set<string>();
  page.on('request', (request) => {
    if (request.resourceType() === 'script') files.add(new URL(request.url()).pathname);
  });
  await open();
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
  const focused = expectFocusAfterRetry(page);
  await retry(page).click();
  await expect(page).toHaveURL('/about');
  await expect(heading(page)).toHaveText('Про проєкт');
  await expect(message(page)).toHaveCount(0);
  await focused();
});

test('a file that a deploy has removed: one press opens the page', async ({ page }) => {
  await page.goto('/');
  await expect(heading(page)).toHaveText('Мої дошки');
  await page.waitForLoadState('networkidle');
  // The server answers with index.html instead of the missing file, until the page is loaded anew.
  const indexHtml = { contentType: 'text/html', body: '<!doctype html><title>x</title>' };
  await page.route('**/*.js', (route) => route.fulfill(indexHtml));
  await page.route('**/about', async (route) => {
    await page.unroute('**/*.js');
    await route.continue();
  });
  await about(page).click();
  await expect(message(page)).toBeVisible();
  await retry(page).click();
  await expect(heading(page)).toHaveText('Про проєкт');
  await expect(message(page)).toHaveCount(0);
});

test('another link pressed during the retry wins', async ({ page }) => {
  await page.goto('/');
  await expect(heading(page)).toHaveText('Мої дошки');
  const unblock = await blockScripts(page);
  await about(page).click();
  await expect(message(page)).toBeVisible();
  let answer: () => void = () => undefined;
  const asked = new Promise<void>((resolve) => (answer = resolve));
  await page.route('/', async (route) => {
    if (route.request().method() !== 'HEAD') return route.continue();
    await asked;
    await route.fulfill({ status: 200 });
  });
  const request = page.waitForRequest((sent) => sent.method() === 'HEAD');
  await retry(page).click();
  await request;
  await unblock();
  // The code of the other page is slow, so the answer comes first.
  let arrive: () => void = () => undefined;
  const slow = new Promise<void>((resolve) => (arrive = resolve));
  await page.route('**/*.js', async (route) => {
    await slow;
    await route.continue();
  });
  const code = page.waitForRequest((sent) => sent.url().includes('.js'));
  await page.locator('.main-nav a[href="/talk"]').click();
  await code;
  await expect(message(page)).toHaveCount(0);
  let loads = 0;
  page.on('load', () => loads++);
  const answered = page.waitForResponse((response) => response.request().method() === 'HEAD');
  answer();
  await answered;
  arrive();
  await expect(heading(page)).toHaveText('Дошки спілкування');
  await expect(page).toHaveURL('/talk');
  expect(loads).toBe(0);
});

test('without a network the retry keeps the page', async ({ page, context }) => {
  await page.goto('/');
  await expect(heading(page)).toHaveText('Мої дошки');
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.locator('.main-nav a[href="/talk"]').click();
  await expect(message(page)).toBeVisible();
  await retry(page).click();
  await expect(message(page)).toContainText('Поки немає зв’язку.');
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

const kidTiles = (page: Page) =>
  page.addInitScript(() =>
    localStorage.setItem(
      'vs-ua-kid-home',
      JSON.stringify({ tiles: [{ kind: 'timer', durationSec: 60 }] }),
    ),
  );
const session = (page: Page) =>
  page.evaluate((key) => sessionStorage.getItem(key), KID_SESSION_KEY);
const openKid = (page: Page) => page.getByRole('button', { name: 'Відкрити дитячий екран' });

test('the child screen does not load from its setup: the adult stays there', async ({ page }) => {
  await kidTiles(page);
  await page.goto('/kid/setup');
  await expect(openKid(page)).toBeEnabled();
  const unblock = await blockScripts(page);
  await openKid(page).click();
  await expect(message(page)).toContainText('Сторінка не відкрилася.');
  await expect(page).toHaveURL('/kid/setup');
  await expect(openKid(page)).toBeFocused();
  await expect(page.locator('.main-nav')).toBeVisible();
  expect(await session(page)).toBeNull();
  await unblock();
  await retry(page).click();
  await expect(page.locator('.kid-tile')).toHaveCount(1);
  await expect(message(page)).toHaveCount(0);
  await expectNoAdultShell(page);
  expect(await session(page)).not.toBeNull();
});

test('a child screen that does not load can be tried again, and lets nobody out', async ({
  page,
}) => {
  await kidTiles(page);
  const unblock = await blockPage(page, '/kid/setup', '/kid', () => openKid(page).click());
  // A reload of the running session, and an address of the adult.
  for (const address of ['/kid', '/settings']) {
    await page.goto(address);
    await expect(message(page)).toContainText('Сторінка не відкрилася.');
    await expect(message(page).getByRole('button')).toHaveCount(1);
    await expect(message(page)).toHaveAttribute('role', 'alert');
    await expect(page.locator('header.app-header, footer.app-footer, a[href]')).toHaveCount(0);
    expect(await session(page)).not.toBeNull();
  }
  await unblock();
  await retry(page).click();
  await expect(page.locator('.kid-tile')).toHaveCount(1);
  await expect(page).toHaveURL('/kid');
  await expectNoAdultShell(page);
  expect(await session(page)).not.toBeNull();
});

test('the home page that did not load opens too', async ({ page }) => {
  const unblock = await blockPage(page, '/about', '/');
  await page.goto('/');
  await expect(message(page)).toBeVisible();
  await unblock();
  const focused = expectFocusAfterRetry(page);
  await retry(page).click();
  await expect(heading(page)).toHaveText('Мої дошки');
  await expect(message(page)).toHaveCount(0);
  await focused();
});

test('a child session goes back to the child screen without this message', async ({ page }) => {
  await kidTiles(page);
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
  expect(await session(page)).not.toBeNull();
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
