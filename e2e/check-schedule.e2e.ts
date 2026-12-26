import type { Page } from '@playwright/test';
import { brokenWords, expect, test } from './fixtures';
import { asFirefox, pdfPages, printedBoxes } from './print-boards';

/** Parts that lie outside the box that holds them. */
function misfits(page: Page) {
  return page.locator('.print-sheet').evaluate((sheet) =>
    (
      [
        ['.card', '.sheet-body'],
        ['.card img, .card span', '.card'],
      ] as const
    ).flatMap(([inner, outer]) =>
      [...sheet.querySelectorAll(inner)].flatMap((element) => {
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

test('eight cards and the one for the pocket, on one A4 sheet at their real size', async ({
  page,
}) => {
  test.slow();
  await page.goto('/sets');
  await page.getByRole('searchbox').fill('картка переходу');
  await page.locator('.set-tile').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Перевір розклад');

  // Capitals in the widest font.
  await page.getByLabel('Літери').selectOption('upper');
  for (const font of ['Nunito', 'Andika']) {
    await page.getByLabel('Шрифт').selectOption(font);
    await page.evaluate(() => document.fonts.ready);
    expect(await pdfPages(page)).toEqual([{ mm: [210, 297], scale: 1 }]);
    await page.emulateMedia({ media: 'print' });
    expect(await misfits(page), font).toEqual([]);
    expect(await brokenWords(page.locator('.card span'))).toEqual([]);
    const boxes = await printedBoxes(page, '.card');
    expect(boxes.map((box) => [box.widthMm, box.heightMm])).toEqual([
      [115, 121],
      ...Array(8).fill([55, 58]),
    ]);
    // The picture is most of a card.
    for (const box of await printedBoxes(page, '.card img'))
      expect(box.heightMm).toBeGreaterThan(34);
    await page.emulateMedia({ media: 'screen' });
  }

  expect(await asFirefox(page)).toBeGreaterThan(0);
  await page.emulateMedia({ media: 'print' });
  expect(await misfits(page)).toEqual([]);
});

test('the teacher puts another picture on all cards', async ({ page }) => {
  await page.goto('/sets/check-schedule');
  const pick = page.getByRole('button', { name: 'Вибрати інший малюнок' });
  await pick.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('searchbox').fill('яблуко');
  await dialog
    .getByRole('button', { name: /яблуко/ })
    .first()
    .click();
  await dialog.getByRole('button', { name: 'Поставити на картки' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Малюнок на картках' })).toContainText(
    'яблуко',
  );
  await expect(pick).toBeFocused();
  const addresses = () =>
    page
      .locator('.card img')
      .evaluateAll((all) => [...new Set(all.map((i) => i.getAttribute('src')))]);
  await expect.poll(addresses).toEqual([expect.stringMatching(/^blob:/)]);
  expect(await pdfPages(page)).toEqual([{ mm: [210, 297], scale: 1 }]);

  await page.getByRole('button', { name: 'Повернути малюнок розкладу' }).click();
  await expect.poll(addresses).toEqual([expect.stringContaining('/5898/')]);
  await expect(pick).toBeFocused();
});
