import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** The connection to ARASAAC's pictures opens but nothing ever arrives. */
async function stallPictures(page: Page): Promise<void> {
  await page.route('https://static.arasaac.org/**', () => undefined);
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the picker can be left while a picture does not arrive', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await stallPictures(page);
  await page.getByRole('button', { name: /Спочатку.*Обрати символ/ }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
  const tile = picker.locator('[data-tile^="search:"]').first();
  await tile.getByRole('button').click();

  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker.getByRole('button', { name: 'Зберігаю…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(tile).toBeVisible();

  await tile.getByRole('button').click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker.getByRole('button', { name: 'Зберігаю…' })).toBeDisabled();
  await picker.getByRole('button', { name: 'Закрити вікно вибору символу' }).click();
  await expect(picker).toBeHidden();
});

test('a picture that never arrives ends in a message, not an endless wait', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await stallPictures(page);
  await page.getByRole('button', { name: /Спочатку.*Обрати символ/ }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
  await picker.locator('[data-tile^="search:"]').first().getByRole('button').click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker.getByRole('button', { name: 'Зберігаю…' })).toBeDisabled();
  await page.clock.fastForward(9_000);
  await expect(picker.getByText('ARASAAC не відповідає.')).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Додати', exact: true })).toBeEnabled();
});

test('a ready story is copied although its pictures do not arrive', async ({ page }) => {
  await page.clock.install();
  await stallPictures(page);
  await page.goto('/stories');
  // The copy fetches its pictures; the list's own previews are plain images.
  const requested = page.waitForRequest((request) => request.resourceType() === 'fetch');
  await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
  await requested;
  // One wait covers all the pictures of the story.
  await page.clock.fastForward(9_000);
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  await expect(page.getByLabel('Назва історії')).toHaveValue('Я мию руки');
});
