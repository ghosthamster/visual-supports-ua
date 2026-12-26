import type { Page } from '@playwright/test';
import { COLOUR_PNG, expect, horizontalOverflow, test } from './fixtures';
import { asFirefox, pdfPages, printedBoxes } from './print-boards';

async function open(page: Page, days: number): Promise<void> {
  await page.goto('/timer');
  await page.getByRole('button', { name: 'Скільки днів до…' }).click();
  await page.getByLabel('Скільки днів?').selectOption(String(days));
  await expect(page.locator('.day')).toHaveCount(days);
}

/** A photo of the teacher's own with these words: no pictogram is needed for an event. */
async function pickPhoto(page: Page, words: string): Promise<void> {
  await page.getByRole('button', { name: /картинку події/ }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('tab', { name: 'Мої фото' }).click();
  await picker
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'event.png', mimeType: 'image/png', buffer: COLOUR_PNG });
  await picker.getByLabel(/Підпис/).fill(words);
  await picker.getByRole('button', { name: 'Зберегти і додати' }).click();
  await expect(picker).toBeHidden();
  await expect(page.locator('.caption')).toHaveText(words);
}

/** Nothing of the sheet is cut: its parts follow one another inside the body of the sheet. */
async function expectWhole(page: Page): Promise<void> {
  await page.emulateMedia({ media: 'print' });
  const { body, parts } = await page.locator('app-days-until').evaluate((root) => {
    const box = (element: Element) => {
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    return {
      body: box(root.querySelector('.sheet-body')!),
      parts: [...root.querySelectorAll('.title, .days, .then, .picture, .caption')].map(box),
    };
  });
  let above = body.top;
  for (const part of parts) {
    expect(part.top).toBeGreaterThanOrEqual(above - 0.5);
    expect(part.left).toBeGreaterThanOrEqual(body.left - 0.5);
    expect(part.right).toBeLessThanOrEqual(body.right + 0.5);
    above = part.bottom;
  }
  expect(above).toBeLessThanOrEqual(body.bottom + 0.5);
  const [picture] = await printedBoxes(page, '.picture');
  expect(picture.heightMm).toBeGreaterThan(75);
  await page.emulateMedia({ media: 'screen' });
}

for (const days of [3, 7, 14]) {
  test(`${days} days print on one sheet at their real size`, async ({ page }) => {
    await open(page, days);
    await expect(
      page.getByRole('button', { name: 'Надрукувати аркуш' }),
    ).toHaveAccessibleDescription(/масштаб 100\s%/);
    await expectWhole(page);
    await pickPhoto(page, 'подорож до бабусі й дідуся на літні канікули');
    await expectWhole(page);
    expect(await pdfPages(page)).toEqual([{ mm: [210, 297], scale: 1 }]);

    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('heading', { name: 'Таймер' })).toBeHidden();
    const boxes = await printedBoxes(page, '.day');
    expect(new Set(boxes.map(({ widthMm }) => widthMm)).size).toBe(1);
    expect(boxes[0].widthMm).toBeGreaterThan(25);
    expect(boxes[0].heightMm).toBe(36);

    // Firefox prints a shorter sheet.
    await page.emulateMedia({ media: 'screen' });
    expect(await asFirefox(page)).toBeGreaterThan(0);
    await expectWhole(page);
  });
}

test('a pictogram from the search; the timer stays as it was', async ({ page }) => {
  await open(page, 5);
  const choose = page.getByRole('button', { name: /картинку події/ });
  await choose.click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(page.locator('.picture img')).toBeVisible();
  await expect(page.locator('.print-attribution')).toContainText('ARASAAC');
  await expect(page.getByText('Подія: «пити»')).toBeVisible();
  await expect(choose).toBeFocused();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Запустити таймер' })).toBeVisible();
});

test('nothing scrolls sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, 14);
  expect(await horizontalOverflow(page)).toBe(0);
});
