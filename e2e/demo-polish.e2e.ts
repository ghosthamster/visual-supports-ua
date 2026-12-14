import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures';

// One line can contain several font runs (e.g. the ✕ glyph). Their rectangles overlap vertically.
async function expectOneLine(locator: Locator) {
  const oneLine = await locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const [first, ...rest] = range.getClientRects();
    return !!first && rest.every((r) => r.top < first.bottom && r.bottom > first.top);
  });
  expect(oneLine, await locator.innerText()).toBe(true);
}

test.use({ viewport: { width: 390, height: 844 } });

test('symbol picker wraps the tabs on phones and keeps the close label together', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Ранкова рутина/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await page.getByRole('button', { name: /^Картка 1\b/ }).click();
  await page
    .getByRole('dialog', { name: 'Картка 1' })
    .getByRole('button', { name: 'Змінити символ' })
    .click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  const list = picker.getByRole('tablist', { name: 'Звідки взяти символ' });
  const tabs = list.getByRole('tab');
  await expect(tabs).toHaveText(['Пошук', 'Нещодавні', 'Улюблені', 'Мої фото']);
  const close = picker.getByRole('button', { name: 'Закрити вікно вибору символу' });
  await expect(close).toHaveText('Закрити ✕');
  await page.evaluate(() => document.fonts.ready);

  for (const width of [320, 390, 768, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(close).toBeInViewport({ ratio: 1 });
    await expectOneLine(close);
    const rows = await tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
    expect(new Set(rows).size, String(width)).toBe(width <= 640 ? 2 : 1);
    for (const tab of await tabs.all()) {
      await expect(tab).toBeInViewport({ ratio: 1 });
      expect(await tab.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  }
});

test('arrow keys move visible focus across the wrapped tab rows', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  const tabs = picker.getByRole('tablist').getByRole('tab');
  await picker.getByRole('searchbox').press('Shift+Tab');
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  const photos = tabs.last();
  await expect(photos).toBeFocused();
  await expect(photos).toHaveAttribute('aria-selected', 'true');
  await expect(photos).toHaveCSS('outline-style', 'solid');
  const clipped = await photos.evaluate((tab) => {
    const list = tab.closest('[role="tablist"]')!;
    const style = getComputedStyle(tab);
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    return (
      getComputedStyle(list).overflowY !== 'visible' &&
      tab.getBoundingClientRect().bottom + ring > list.getBoundingClientRect().bottom
    );
  });
  expect(clipped).toBe(false);
  await page.keyboard.press('ArrowRight');
  await expect(tabs.first()).toBeFocused();
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
});

test('phone activity controls give the set selector and starter words enough room', async ({
  page,
}) => {
  await page.goto('/activities');
  const preset = page.getByLabel('Замінити малюнки набором');
  await expect(preset).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const apply = page.getByRole('button', { name: 'Застосувати' });
  expect(await apply.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
    await preset.evaluate((el) => el.getBoundingClientRect().bottom),
  );
  for (const word of ['машинка', 'конструктор']) {
    await expectOneLine(page.locator('.thumb').getByText(word, { exact: true }));
  }
});

test('a long single word wraps inside its activity tile', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  const word = 'висококваліфікований';
  await picker.getByLabel('Підпис під символом').fill(word);
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  const tile = page.getByRole('button', { name: 'Прибрати «' + word + '»' });
  await expect(tile).toBeVisible();
  for (const width of [390, 768, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    const fits = await tile.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector('span')!);
      const bounds = el.getBoundingClientRect();
      const lines = [...range.getClientRects()];
      return (
        lines.length > 1 && lines.every((r) => r.left >= bounds.left && r.right <= bounds.right)
      );
    });
    expect(fits, String(width)).toBe(true);
  }
});
