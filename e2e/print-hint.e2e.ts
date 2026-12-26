import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';

/** Creates an item from its first ready-made choice, then opens its print page. */
async function printNew(page: Page, list: string, name: RegExp): Promise<void> {
  await page.goto(list);
  await page.getByRole('button', { name }).first().click();
  await page.waitForURL(new RegExp(`${list}/[^/]+(/edit)?$`));
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto(new URL(page.url()).pathname.replace(/\/edit$/, '') + '/print');
}

const SCREENS: [string, (page: Page) => Promise<unknown>, string][] = [
  [
    'week board',
    async (page) => {
      await page.goto('/templates');
      await page.locator('.template-tile').filter({ hasText: 'Шкільний тиждень' }).click();
      await page.waitForURL(/\/board\/[^/]+\/edit$/);
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.goto(new URL(page.url()).pathname.replace('/edit', '/print'));
    },
    'A4, альбомну орієнтацію',
  ],
  [
    'talk board',
    async (page) => {
      await page.goto('/talk');
      await page.getByRole('button', { name: 'Базові слова' }).click();
      await page.getByRole('button', { name: 'Друк на A4' }).click();
    },
    'A4, книжкову орієнтацію',
  ],
  ['scale', (page) => printNew(page, '/scales', /^Мій голос/), 'A4'],
  ['story', (page) => printNew(page, '/stories', /^Створити копію історії «Я мию руки»/), 'A4'],
  ['passport', (page) => printNew(page, '/passports', /паспорт/i), 'A4'],
  ['card set', (page) => page.goto('/sets/emotions'), 'A4'],
  ['who is here', (page) => page.goto('/sets/who-is-here'), 'A4'],
  ['check the schedule', (page) => page.goto('/sets/check-schedule'), 'A4'],
  ['worksheets', (page) => page.goto('/activities'), 'A4'],
];

for (const [name, open, paper] of SCREENS) {
  test(`${name}: says to print at 100 %, fits a phone and never prints`, async ({ page }) => {
    await open(page);
    const hint = page.locator('app-print-hint');
    await expect(hint).toContainText(`формат ${paper} і масштаб 100 % («Фактичний розмір»)`);
    await expect(page.locator('#print-hint')).toHaveCount(1);
    await expect(page.locator('button[aria-describedby="print-hint"]')).toHaveAccessibleDescription(
      /масштаб 100\s%/,
    );
    await page.setViewportSize({ width: 320, height: 700 });
    await expect(hint).toBeVisible();
    // The preview follows the screen with the next frame.
    await expect.poll(() => horizontalOverflow(page)).toBe(0);
    await page.emulateMedia({ media: 'print' });
    await expect(hint).toBeHidden();
  });
}

test('the hint names the paper chosen for a board', async ({ page }) => {
  await page.goto('/templates');
  await page.locator('.template-tile').first().click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto(new URL(page.url()).pathname.replace('/edit', '/print'));
  await page.getByLabel('Розмір паперу').selectOption('a5');
  const hint = page.locator('app-print-hint');
  await expect(hint).toContainText('A5, книжкову орієнтацію');
  await expect(page.getByRole('button', { name: 'Друкувати' })).toHaveAccessibleDescription(
    /формат A5/,
  );
  await page.getByLabel('Формат друку').selectOption('whiteboard');
  await expect(hint).toContainText('A4, альбомну орієнтацію');
});

test('an old Safari, which ignores the paper size, says so on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'vendor', { get: () => 'Apple Computer, Inc.' });
    const supports = CSS.supports.bind(CSS) as (name: string, value: string) => boolean;
    CSS.supports = (name: string, value?: string) =>
      !/scrollbar-gutter|ruby-align|text-box-trim/.test(name) && supports(name, value!);
  });
  await printNew(page, '/scales', /^Мій голос/);
  const warning = page.locator('app-print-hint strong.old');
  await expect(warning).toContainText('може надрукувати аркуш у неправильному розмірі');
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
  await page.emulateMedia({ media: 'print' });
  await expect(warning).toBeHidden();
});
