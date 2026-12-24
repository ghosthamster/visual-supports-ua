import type { Page } from '@playwright/test';
import { APP_SESSION_STORAGE_KEYS } from '../src/app/core/app-storage';
import { expect, test } from './fixtures';

// The phone's Back closes a game that fills the screen and returns to its setup, choices kept.
const VIEWS = [
  {
    path: '/games',
    start: 'Почати гру',
    choose: async (page: Page) => {
      await page.getByRole('button', { name: 'Знайди пару', exact: true }).click();
      await page.getByLabel('Кількість пар').selectOption({ label: '2' });
    },
    kept: (page: Page) =>
      expect(page.getByLabel('Кількість пар').locator('option:checked')).toHaveText('2'),
  },
  {
    path: '/number-shapes',
    start: 'Грати на екрані',
    choose: async (page: Page) => {
      await page.getByLabel('Тип завдання').selectOption('find');
      await page.getByRole('combobox', { name: 'Кількість' }).selectOption({ label: '6' });
    },
    kept: async (page: Page) => {
      await expect(page.getByLabel('Тип завдання')).toHaveValue('find');
      await expect(page.locator('.problem')).toHaveCount(6);
    },
  },
  {
    path: '/timer',
    start: 'Запустити таймер',
    choose: (page: Page) => page.getByRole('button', { name: /^10\s/ }).click(),
    kept: (page: Page) =>
      expect(page.getByRole('button', { name: /^10\s/ })).toHaveAttribute('aria-pressed', 'true'),
  },
];

for (const { path, start, choose, kept } of VIEWS) {
  test(`Back closes the full screen of ${path} and keeps its setup`, async ({ page }) => {
    await page.goto('/about');
    await page.goto(path);
    await choose(page);
    const button = page.getByRole('button', { name: start });
    const dialog = page.getByRole('dialog');
    await button.click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(path);
    await expect(button).toBeFocused();
    await expect(button).toBeInViewport();
    await kept(page);

    // Forward does not start a game by itself.
    await page.goForward();
    await expect(button).toBeVisible();
    await expect(dialog).toHaveCount(0);

    // Leaving with the hold-to-exit button's keyboard twin uses the extra entry up too.
    await button.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).toBeInViewport();
    await kept(page);

    // A reload in the middle of a game opens the setup (a timer goes on, and Back closes it as
    // before). One Back then leaves the page.
    await button.click();
    await expect(dialog).toBeVisible();
    await page.reload();
    if (path === '/timer') {
      await expect(dialog).toBeVisible();
      await page.goBack();
    }
    await expect(button).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => history.state?.fullScreenView)).toBeFalsy();
    await page.goBack();
    await expect(page).toHaveURL('/about');
  });
}

test('a link followed right after closing a game is not undone by the step back', async ({
  page,
}) => {
  for (const delay of [0, 5, 20]) {
    await page.goto('/number-shapes');
    await page.getByRole('button', { name: 'Грати на екрані' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect.poll(() => page.evaluate(() => history.state?.fullScreenView)).toBe(true);
    await page.evaluate(async (ms) => {
      document.querySelector('dialog[open]')!.dispatchEvent(new Event('cancel'));
      await new Promise((resolve) => setTimeout(resolve, ms));
      document.querySelector<HTMLElement>('a[href="/sets"]')!.click();
    }, delay);
    await expect(page.locator('app-number-shape-page')).toHaveCount(0);
    await expect(page).toHaveURL('/sets');
    // Long enough for a late step back to show.
    await page.waitForTimeout(300);
    await expect(page).toHaveURL('/sets');
  }
});

test('Back in a child session never opens the setup of a game or the timer', async ({ page }) => {
  await page.goto('/games');
  await expect(page.getByRole('button', { name: 'Почати гру' })).toBeEnabled();
  await page.goto('/timer');
  await page.evaluate(
    (key) => sessionStorage.setItem(key, '1'),
    APP_SESSION_STORAGE_KEYS.kidSession,
  );
  for (const path of ['/games?from=kid', '/timer?from=kid&duration=60']) {
    await page.goto(path);
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await page.evaluate(() => history.state?.fullScreenView)).toBeFalsy();
    await page.goBack();
    await expect(page).toHaveURL(/\/kid$|from=kid/);
    await expect(page.getByRole('button', { name: /Почати гру|Запустити таймер/ })).toHaveCount(0);
  }
});
