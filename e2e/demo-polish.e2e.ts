import { expect, test } from './fixtures';

// Phone-width layout checks found by walking the live site at 390×844.
test.describe('phone layout polish (390px)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('symbol picker shows all four tabs without a hidden sideways scroll', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Ранкова рутина/ }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await page.getByRole('button', { name: /^Картка 1\b/ }).click();
    await page
      .getByRole('dialog', { name: 'Картка 1' })
      .getByRole('button', { name: 'Змінити символ' })
      .click();
    const picker = page.getByRole('dialog', { name: 'Вибір символу' });
    const tabs = picker.getByRole('tab');
    await expect(tabs).toHaveText(['Пошук', 'Нещодавні', 'Улюблені', 'Мої фото']);
    for (const tab of await tabs.all()) {
      await expect(tab).toBeInViewport({ ratio: 1 });
      const clipped = await tab.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
      expect(clipped, await tab.innerText()).toBe(false);
    }
    const list = picker.getByRole('tablist');
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    // The close button keeps its label on one line.
    const close = picker.getByRole('button', { name: 'Закрити вікно вибору символу' });
    const box = await close.boundingBox();
    expect(box!.height).toBeLessThan(70);
  });

  test('activity picture labels are not split in the middle of a word', async ({ page }) => {
    await page.goto('/activities');
    const thumb = page.locator('.thumb', { hasText: 'машинка' });
    await expect(thumb).toBeVisible();
    const lines = await thumb.evaluate((button) => {
      const label = button.querySelector('span')!;
      const range = document.createRange();
      range.selectNodeContents(label);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    });
    expect(lines).toBe(1);
  });
});
