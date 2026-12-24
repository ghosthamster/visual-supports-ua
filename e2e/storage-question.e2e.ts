import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { exitAsAdult, launchKidScreen } from './kid-helpers';

type Asked = Window & { asked: number; answer?: (kept: boolean) => void };

/** Like Firefox: the promise waits until the person answers the browser's own question. */
async function browserThatAsks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const win = window as unknown as Asked;
    win.asked = 0;
    StorageManager.prototype.persisted = async () => false;
    StorageManager.prototype.persist = () => {
      win.asked++;
      return new Promise((resolve) => (win.answer = resolve));
    };
  });
}

const asked = (page: Page) => page.evaluate(() => (window as unknown as Asked).asked);

test('«Захистити дані» says where to answer the browser, then shows the result', async ({
  page,
}) => {
  await browserThatAsks(page);
  await page.goto('/settings');
  const note = page.getByTestId('storage-state').getByRole('status');
  await expect(note).toHaveText('');
  await page.getByRole('button', { name: 'Захистити дані від видалення' }).click();
  await expect(note).toHaveText('Дайте відповідь на запит браузера біля адресного рядка.');
  await page.evaluate(() => (window as unknown as Asked).answer!(true));
  await expect(note).toHaveText('Дані захищено.');
  await expect(note).toBeFocused();
  await expect(page.getByTestId('storage-state')).toContainText('не видалятиме дані');
});

test('no question of the browser comes up over the child’s screen', async ({ page }) => {
  await browserThatAsks(page);
  await page.goto('/shelter');
  await page.getByRole('button', { name: 'Створити набір' }).click();
  await expect(page.getByRole('link', { name: /^Розклад / })).toBeVisible();
  // The teacher has data now, so a start asks.
  await page.reload();
  await expect.poll(() => asked(page)).toBe(1);

  await page.goto('/kid/setup');
  await page
    .getByRole('button', { name: /^Додати дошку «/ })
    .first()
    .click();
  await launchKidScreen(page, 1);
  await page.reload();
  await expect(page.locator('.kid-exit-btn')).toBeVisible();
  // The start-up jobs load after the page; there is nothing to wait for when they ask nothing.
  await page.waitForTimeout(1500);
  expect(await asked(page)).toBe(0);

  // The adult is back: now, and not only after the next start.
  await exitAsAdult(page);
  await expect.poll(() => asked(page)).toBe(1);
});
