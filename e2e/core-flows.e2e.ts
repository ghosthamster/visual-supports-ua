import { expect, horizontalOverflow, test } from './fixtures';

test.describe('core flows usability', () => {
  test('board card: the ••• menu is the last action, in the DOM and on screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page
      .getByRole('button', { name: /Спочатку → Потім/ })
      .first()
      .click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await page.goto('/');
    const actions = page.locator('app-board-card .actions').first();
    await expect(actions).toBeVisible();
    const names = await actions
      .locator('> *')
      .evaluateAll((els) =>
        els.map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim()),
      );
    const title = await page.locator('app-board-card h3').first().innerText();
    expect(names.slice(0, 3)).toEqual([
      `Відкрити дошку «${title}»`,
      `Показати дошку «${title}»`,
      `Друк дошки «${title}»`,
    ]);
    expect(names[3]).toMatch(/^Інші дії/);
    // Keyboard order follows the DOM, so it follows the visual order too.
    const boxes = await actions.locator('> *').evaluateAll((els) =>
      els.map((el) => {
        const { x, y } = el.getBoundingClientRect();
        return { x, y };
      }),
    );
    const last = boxes[3];
    expect(last.y).toBeGreaterThanOrEqual(boxes[2].y);
    expect(last.x).toBeGreaterThan(boxes[2].x);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('card sets: the list is searchable and compact on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/sets');
    const search = page.getByRole('searchbox', { name: 'Знайти набір або слово' });
    await expect(search).toBeVisible();
    const tiles = page.locator('.set-tile');
    const all = await tiles.count();
    expect(all).toBeGreaterThan(10);
    // A compact row, not a ~600 px card: several sets fit in the first screen.
    const height = (await tiles.first().boundingBox())!.height;
    expect(height).toBeLessThan(280);

    await search.fill('прохання');
    await expect(page.getByRole('status').filter({ hasText: 'Знайдено наборів' })).toBeVisible();
    expect(await tiles.count()).toBeLessThan(all);

    await search.fill('qqqqqqqq');
    await expect(page.getByRole('heading', { name: 'Наборів не знайдено' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Показати всі набори' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    await expect(tiles).toHaveCount(all);
    await page.keyboard.press('Tab');
    await expect(tiles.first()).toBeFocused();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    // A tile clips overflowing content, so page width alone cannot catch cut-off titles.
    await page.setViewportSize({ width: 320, height: 740 });
    await page.evaluate(() => document.fonts.ready);
    const clipped = await tiles.evaluateAll((links) =>
      links.filter((link) => link.scrollWidth > link.clientWidth).map((link) => link.textContent),
    );
    expect(clipped).toEqual([]);
  });

  test('settings: a shortcut at the top lands on the backup section', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Резервна копія', exact: true }).click();
    await expect(page.locator('#backup')).toBeFocused();
    await expect(page.locator('#backup')).toBeInViewport();
  });

  test('story editor: links styled as buttons are not underlined', async ({ page }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: '+ Нова історія' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    for (const name of ['Друк', 'Читати']) {
      const decoration = await page
        .getByRole('link', { name })
        .evaluate((link) => getComputedStyle(link).textDecorationLine);
      expect(decoration, name).toBe('none');
    }
  });

  test('board editor: an empty board says what to tap, and the hint goes after the first symbol', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    const hint = page.getByText('Натисніть на картку й оберіть символ.');
    await expect(hint).toBeVisible();
    await expect(page.getByRole('button', { name: /^Картка 1\W+Спочатку/ })).toBeVisible();

    // The sticky settings button must leave the first prompt visible before any scrolling.
    await page.evaluate(() => document.fonts.ready);
    const slot = page.getByRole('button', { name: /Спочатку.*Обрати символ/ });
    const prompt = (await slot.getByText('Обрати символ').boundingBox())!;
    const settings = (await page
      .getByRole('button', { name: 'Налаштування дошки' })
      .boundingBox())!;
    expect(prompt.y + prompt.height).toBeLessThanOrEqual(settings.y);
    await slot.click();
    const picker = page.getByRole('dialog', { name: 'Вибір символу' });
    await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
    await picker.locator('[data-tile^="search:"]').first().click();
    await picker.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(hint).toBeHidden();
  });
});
