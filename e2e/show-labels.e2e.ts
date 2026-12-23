import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Creates a ready schedule board from the gallery and opens it in show mode. */
async function openShow(page: Page, group: string, title: string) {
  await page.goto('/templates');
  await page.getByRole('button', { name: new RegExp(`^${group}`) }).click();
  await page.locator('.template-tile').filter({ hasText: title }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  const dialog = page.getByRole('dialog', { name: /Режим показу/ });
  await expect(dialog).toBeVisible();
  return dialog;
}

// Count lines per word: a split word can hide when two other words share a line.
async function badLabels(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('dialog[open] .card-label')].flatMap((el) => {
      const node = el.firstChild!;
      const text = node.textContent ?? '';
      const card = el.closest('.symbol-card')!.getBoundingClientRect();
      const range = document.createRange();
      for (const match of text.matchAll(/\S+/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rects = [...range.getClientRects()];
        const split = new Set(rects.map((rect) => Math.round(rect.top))).size > 1;
        const clipped = rects.some((rect) => rect.left < card.left || rect.right > card.right);
        if (split || clipped) return [{ text, word: match[0], split, clipped }];
      }
      return [];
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
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: info.outputPath(`show-${title}.png`) });
      for (const width of [390, 375, 360, 320, 640]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await badLabels(page), `${width}px`).toEqual([]);
      }
    });
  }
});
