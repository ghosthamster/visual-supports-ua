import type { Locator, Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';
import { pdfPages } from './print-boards';

const take = (page: Page) => page.getByRole('button', { name: /^Забрати один/ });
const putBack = (page: Page) => page.getByRole('button', { name: /^Повернути останній/ });
const pieces = (page: Page) => page.getByRole('img', { name: /^Лишилося квадратиків/ });
const showsLeft = (page: Page, left: number, all: number) =>
  expect(pieces(page)).toHaveAccessibleName(`Лишилося квадратиків: ${left} з ${all}`);

async function open(page: Page, count = 5, then = 'обід'): Promise<void> {
  await page.goto('/timer');
  await page.getByRole('button', { name: 'Відлік без хвилин' }).click();
  await page.getByRole('button', { name: String(count), exact: true }).click();
  if (then) await page.getByRole('button', { name: then, exact: true }).click();
  await page.getByRole('button', { name: 'Почати відлік' }).click();
  await showsLeft(page, count, count);
}

async function hold(page: Page, button: Locator): Promise<void> {
  await button.hover();
  await page.mouse.down();
  await page.waitForTimeout(850);
  await page.mouse.up();
}

const boxes = (page: Page) =>
  page
    .locator('.piece, .then-frame, .then figcaption, .teacher-controls button')
    .evaluateAll((all) => all.map((one) => JSON.stringify(one.getBoundingClientRect())));

test('the adult takes the pieces away by holding; nothing moves until the end', async ({
  page,
}) => {
  await open(page);
  const dialog = page.getByRole('dialog', { name: /Відлік/ });
  await expect(page.getByRole('group', { name: 'Відлік' })).toBeFocused();
  await expect(dialog.locator('.then-kicker')).toHaveText('Потім');
  await expect(putBack(page)).toHaveAttribute('aria-disabled', 'true');

  // What a child does: taps on everything, also many quick ones.
  await take(page).click({ clickCount: 6, delay: 30 });
  await page.locator('.piece').first().click({ clickCount: 3 });
  await putBack(page).click({ clickCount: 3, force: true });
  await showsLeft(page, 5, 5);

  const before = await boxes(page);
  await hold(page, take(page));
  await showsLeft(page, 4, 5);
  await expect(dialog.getByText('Лишилося: 4.')).toBeAttached();
  await expect(page.locator('.piece')).toHaveText(['', '4', '3', '2', '1']);
  expect(await boxes(page)).toEqual(before);

  // A slip: the last one comes back, and only that one.
  await hold(page, take(page));
  await hold(page, putBack(page));
  await showsLeft(page, 4, 5);
  await expect(putBack(page)).toHaveAttribute('aria-disabled', 'true');
  expect(await boxes(page)).toEqual(before);

  await page.reload();
  await showsLeft(page, 4, 5);
  for (let left = 3; left >= 0; left--) {
    if (left) {
      await hold(page, take(page));
      await showsLeft(page, left, 5);
    } else {
      const small = (await dialog.locator('.then-frame').boundingBox())!.width;
      await hold(page, take(page));
      await expect(dialog.locator('.done')).toHaveText('Готово!');
      await expect(dialog.locator('.done')).toBeFocused();
      expect((await dialog.locator('.then-frame').boundingBox())!.width).toBeGreaterThan(small);
    }
  }
  await expect(dialog.locator('.then-kicker')).toHaveText('Тепер');
  await expect(dialog.getByText('Готово! Тепер: обід.')).toBeAttached();
  await expect(take(page)).toHaveAttribute('aria-disabled', 'true');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Почати відлік' })).toBeFocused();
  // The choice stays on the device.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Почати відлік' })).toBeVisible();
});

test('the keyboard presses twice; a held Enter and one press too many take nothing', async ({
  page,
}) => {
  await open(page, 3, '');
  await take(page).focus();
  await page.keyboard.down('Enter');
  for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.getByText('Натисніть ще раз.')).toBeAttached();
  await showsLeft(page, 3, 3);
  await page.keyboard.press('Space');
  await showsLeft(page, 2, 3);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await showsLeft(page, 2, 3);
});

for (const [width, height, large] of [
  [320, 568, false],
  [320, 640, true],
  [844, 390, false],
  [844, 390, true],
  [1024, 768, false],
  [1024, 768, true],
] as const) {
  test(`everything is in view at ${width}×${height}${large ? ' with 200 % text' : ''}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, 5, 'мити руки');
    if (large) await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    const check = async () => {
      expect(await horizontalOverflow(page)).toBe(0);
      const parts = await page
        .locator(
          '.piece, .done, .then-frame, .then-kicker, .then figcaption, .teacher-controls button, .corner-btn',
        )
        .evaluateAll((all) =>
          all.map((one) => {
            const { left, top, right, bottom } = one.getBoundingClientRect();
            return { name: one.className || one.localName, left, top, right, bottom };
          }),
        );
      for (const [i, a] of parts.entries()) {
        expect(a.left, a.name).toBeGreaterThanOrEqual(0);
        expect(a.top, a.name).toBeGreaterThanOrEqual(0);
        expect(a.right, a.name).toBeLessThanOrEqual(width);
        expect(a.bottom, a.name).toBeLessThanOrEqual(height);
        for (const b of parts.slice(i + 1)) {
          const apart =
            a.right <= b.left + 1 ||
            b.right <= a.left + 1 ||
            a.bottom <= b.top + 1 ||
            b.bottom <= a.top + 1;
          expect(apart, `${a.name} and ${b.name}`).toBe(true);
        }
      }
      const picture = (await page.locator('.then-frame').boundingBox())!;
      expect(picture.width).toBeGreaterThanOrEqual(60);
    };
    await check();
    expect((await page.locator('.piece').first().boundingBox())!.width).toBeGreaterThan(48);
    await take(page).focus();
    for (let left = 4; left >= 0; left--) {
      await page.waitForTimeout(1050);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      if (left) await showsLeft(page, left, 5);
    }
    await expect(page.locator('.done')).toBeVisible();
    await check();
  });
}

for (const count of [3, 5]) {
  test(`the paper strips with ${count} squares print on one sheet at their real size`, async ({
    page,
  }) => {
    await page.goto('/timer');
    await page.getByRole('button', { name: 'Відлік без хвилин' }).click();
    await page.getByRole('button', { name: String(count), exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Надрукувати смужки' }),
    ).toHaveAccessibleDescription(/масштаб 100\s%/);
    await expect(page.locator('.strip')).toHaveCount(4);
    await expect(page.locator('.strip').first().locator('.square')).toHaveCount(count);
    expect(await pdfPages(page)).toEqual([{ mm: [210, 297], scale: 1 }]);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('heading', { name: 'Таймер' })).toBeHidden();
    const strip = (await page.locator('.strip').first().boundingBox())!;
    expect(Math.round((strip.width * 25.4) / 96)).toBe(180);
    expect(Math.round((strip.height * 25.4) / 96)).toBe(55);
  });
}

test('the timer tile of a child stays a timer when the adult uses the countdown', async ({
  page,
}) => {
  await page.goto('/timer');
  await page.getByRole('button', { name: 'Відлік без хвилин' }).click();
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: /Додати таймер/ }).click();
  await page.getByRole('button', { name: /Відкрити дитячий екран/ }).click();
  await page.getByRole('button', { name: /^Таймер/ }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(take(page)).toHaveCount(0);
});

for (const [width, height] of [
  [320, 640],
  [844, 390],
]) {
  test(`a long word stays whole at ${width}×${height} with 200 % text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    // As a reload finds it: the longest word of the dictionary.
    await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find((one) =>
        sessionStorage.getItem(one)!.includes('"count"'),
      )!;
      const run = JSON.parse(sessionStorage.getItem(key)!);
      run.look.then.label = 'різнокольоровий';
      addEventListener('pagehide', () => sessionStorage.setItem(key, JSON.stringify(run)));
    });
    await page.reload();
    await expect(page.locator('.then figcaption')).toHaveText('різнокольоровий');
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    const lines = () =>
      page.locator('.then figcaption').evaluate((caption) => {
        const words = document.createRange();
        words.selectNodeContents(caption);
        return words.getClientRects().length;
      });
    await expect.poll(lines).toBe(1);
  });
}

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('taps do nothing, and one long hold takes one piece', async ({ page }) => {
    await open(page);
    for (let i = 0; i < 6; i++) await take(page).tap();
    await showsLeft(page, 5, 5);
    const box = (await take(page).boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const input = await page.context().newCDPSession(page);

    // Slid off the button: the adult has changed their mind.
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: point.x, y: point.y - 200 }],
    });
    await page.waitForTimeout(1000);
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await showsLeft(page, 5, 5);

    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await showsLeft(page, 4, 5);
    await page.waitForTimeout(1000);
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(150);
    await showsLeft(page, 4, 5);
    await expect(page.getByText('Натисніть ще раз.')).toHaveCount(0);
  });
});
