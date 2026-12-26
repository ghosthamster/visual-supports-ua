import type { Page } from '@playwright/test';
import { brokenWords, expect, test } from './fixtures';
import { asFirefox, pdfPages, printedBoxes } from './print-boards';

/** Parts that lie outside the box that holds them. */
function misfits(page: Page) {
  return page.locator('.sheets').evaluate((sheets) =>
    (
      [
        ['.field, .cards', '.sheet-body'],
        ['.zone, .field-title', '.field'],
        ['.zone-name, .places, .place', '.zone'],
        ['.zone-name img, .zone-name span', '.zone-name'],
        ['.card', '.sheet-body'],
        ['.photo', '.card'],
      ] as const
    ).flatMap(([inner, outer]) =>
      [...sheets.querySelectorAll(inner)].flatMap((element) => {
        const a = element.getBoundingClientRect();
        const b = element.parentElement!.closest(outer)!.getBoundingClientRect();
        const fits =
          a.left >= b.left - 0.5 &&
          a.right <= b.right + 0.5 &&
          a.top >= b.top - 0.5 &&
          a.bottom <= b.bottom + 0.5;
        return fits ? [] : [`${element.className || element.tagName} in ${outer}`];
      }),
    ),
  );
}

test('a card fits its place, on two A4 sheets at their real size', async ({ page }) => {
  test.slow();
  await page.goto('/sets');
  await page.getByRole('searchbox').fill('ранкове коло відсутні');
  await page.locator('.set-tile').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Хто сьогодні в класі');
  await page.evaluate(() => document.fonts.ready);

  for (const [count, width, height] of [
    [4, 45, 52],
    [6, 45, 52],
    [8, 33, 52],
    [9, 33, 33],
    [12, 33, 33],
  ]) {
    await page.getByLabel('Скільки дітей').selectOption(String(count));
    await expect(page.locator('.card')).toHaveCount(count);
    expect(await pdfPages(page)).toEqual([
      { mm: [210, 297], scale: 1 },
      { mm: [210, 297], scale: 1 },
    ]);
    await page.emulateMedia({ media: 'print' });
    expect(await misfits(page), `${count}`).toEqual([]);
    for (const [selector, number, mm] of [
      ['.card', count, [width, height]],
      ['.place', 2 * count, [width + 2, height + 2]],
    ] as const) {
      const boxes = await printedBoxes(page, selector);
      expect(boxes).toHaveLength(number);
      for (const box of boxes) expect([box.widthMm, box.heightMm]).toEqual(mm);
    }
    await page.emulateMedia({ media: 'screen' });
  }

  // Only the half with the empty place: the other one shows a child who is at school.
  const away = page.locator('.zone--away img');
  await expect(away).toHaveCSS('object-fit', 'cover');
  await expect(away).toHaveCSS('object-position', '0% 50%');
  const box = (await away.boundingBox())!;
  expect(box.height / box.width).toBeCloseTo(2, 1);

  // The widest letters, and the shorter sheets of Firefox.
  await page.getByLabel('Шрифт').selectOption('Andika');
  expect(await asFirefox(page)).toBeGreaterThan(0);
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.fonts.ready);
  expect(await misfits(page)).toEqual([]);
  expect(await brokenWords(page.locator('.zone-name span'))).toEqual([]);
});
