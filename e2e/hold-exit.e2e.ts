import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

/** A finger that stays down longer than the hold needs, sent through the browser's own touch input. */
async function holdWithFinger(page: Page, selector: string, done: () => Promise<void>) {
  const box = (await page.locator(selector).boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const input = await page.context().newCDPSession(page);
  await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await done();
  await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return point;
}

test('lifting the finger after holding ✕ presses nothing on the next page', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: /Спочатку → Потім/ })
    .first()
    .click();
  await page.waitForURL(/\/edit$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto(page.url().replace(/edit$/, 'show'));

  const theme = page.locator('.theme-trigger');
  const point = await holdWithFinger(page, '.show-btn--exit', async () => {
    await page.waitForURL(/\/edit$/);
    await expect(theme).toBeVisible();
  });
  // The theme button really is where the finger was lifted.
  const box = (await theme.boundingBox())!;
  expect(point.x > box.x && point.x < box.x + box.width).toBe(true);
  expect(point.y > box.y && point.y < box.y + box.height).toBe(true);
  // The browser sends the late click within a few milliseconds.
  await page.waitForTimeout(150);
  await expect(theme).toHaveAttribute('aria-expanded', 'false');
  // The next real tap works.
  await theme.tap();
  await expect(theme).toHaveAttribute('aria-expanded', 'true');
});

test('lifting the finger after holding the child screen’s exit leaves the adult question open', async ({
  page,
}) => {
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: /Додати таймер/ }).click();
  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  const gate = page.getByRole('dialog', { name: 'Вихід для дорослого' });
  await expect(page.locator('.kid-exit-btn')).toBeVisible();
  await holdWithFinger(page, '.kid-exit-btn', () => expect(gate).toBeVisible());
  await page.waitForTimeout(150);
  await expect(gate).toBeVisible();
  await expect(page).toHaveURL(/\/kid$/);
  await gate.getByRole('button', { name: 'Скасувати' }).tap();
  await expect(gate).toBeHidden();
});
