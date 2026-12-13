import { expect, horizontalOverflow, test } from './fixtures';

test.describe('core flows usability', () => {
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
    await page.getByRole('button', { name: 'Показати всі набори' }).click();
    await expect(tiles).toHaveCount(all);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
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
    await page.goto('/');
    await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    const hint = page.getByText('Торкніться порожньої картки, щоб обрати символ');
    await expect(hint).toBeVisible();
    await expect(page.getByRole('button', { name: /^Картка 1\W+Спочатку/ })).toBeVisible();

    await page.getByRole('button', { name: /^Картка 1\b/ }).click();
    await page
      .getByRole('dialog', { name: 'Картка 1' })
      .getByRole('button', { name: 'Обрати символ' })
      .click();
    const picker = page.getByRole('dialog', { name: 'Вибір символу' });
    await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
    await picker.locator('[data-tile^="search:"]').first().click();
    await picker.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(hint).toBeHidden();
  });
});
