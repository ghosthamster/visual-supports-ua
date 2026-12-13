import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Creates a ready schedule board from the gallery and opens it in show mode. */
async function openShow(page: Page, group: string, title: string) {
  await page.goto('/templates');
  await page.getByRole('button', { name: new RegExp(`^${group}`) }).click();
  await page.locator('.template-tile').filter({ hasText: title }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.getByRole('link', { name: 'Показати дітям' }).click();
  const dialog = page.getByRole('dialog', { name: /Режим показу/ });
  await expect(dialog).toBeVisible();
  return dialog;
}

/**
 * Labels that do not fit: text wider than the box, or a word split over several lines (the browser
 * hyphenates «ту-ал-ет» when the box is too narrow, so there are more lines than words).
 */
async function badLabels(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('dialog[open] .card-label')].flatMap((el) => {
      const text = el.textContent?.trim() ?? '';
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      const words = text.split(/\s+/).length;
      return el.scrollWidth > el.clientWidth || lines > words
        ? [{ text, scroll: el.scrollWidth, client: el.clientWidth, lines, words }]
        : [];
    }),
  );
}

test.describe('show mode step labels on a phone in portrait', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const [group, title] of [
    ['Одягання', 'Одягнутися взимку'],
    ['Гігієна', 'Піти в туалет крок за кроком'],
  ] as const) {
    test(`«${title}»: no label is wider than its box`, async ({ page }, info) => {
      const dialog = await openShow(page, group, title);
      await expect(dialog.locator('.card-label').first()).toBeVisible();
      await page.screenshot({ path: info.outputPath(`show-${title}.png`) });
      expect(await badLabels(page)).toEqual([]);
    });
  }
});
