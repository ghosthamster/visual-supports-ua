import { expect, horizontalOverflow, test } from './fixtures';

async function openEditor(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await page.evaluate(() => document.fonts.ready);
}

test.describe('board editor: «Ще дії» on a phone', () => {
  for (const width of [320, 330, 360, 390]) {
    test(`${width}px: the open menu does not scroll sideways and every action fits`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await openEditor(page);
      await page.getByRole('button', { name: 'Ще дії' }).click();
      const actions = page.locator('#board-more-actions');
      await expect(actions).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);
      for (const name of ['Дублювати', 'Поділитися', 'Друк']) {
        const box = (await actions.getByText(name, { exact: true }).boundingBox())!;
        expect(box.x, name).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, name).toBeLessThanOrEqual(width);
        expect(box.height, name).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test('Escape closes the menu and returns focus to the toggle', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEditor(page);
    const toggle = page.getByRole('button', { name: 'Ще дії' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Поділитися' }).focus();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#board-more-actions')).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test('clicking outside the menu closes it, and a click inside keeps it open', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEditor(page);
    const toggle = page.getByRole('button', { name: 'Ще дії' });
    await toggle.click();
    await page.locator('#board-more-actions').click({ position: { x: 2, y: 2 } });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Поділитися' }).focus();
    await page.locator('.editor-bar .status').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();

    await toggle.click();
    const title = page.getByLabel('Назва дошки');
    await title.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(title).toBeFocused();
  });

  test('Escape dismisses the share dialog before closing «Ще дії»', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEditor(page);
    const toggle = page.getByRole('button', { name: 'Ще дії' });
    await toggle.click();
    const share = page.getByRole('button', { name: 'Поділитися' });
    await share.click();
    const dialog = page.getByRole('dialog', { name: 'Поділитися дошкою' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(share).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
  });

  test('the first card is never under the settings bar with the menu open', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEditor(page);
    const toggle = page.getByRole('button', { name: 'Ще дії' });
    const settings = page.getByRole('button', { name: 'Налаштування дошки' });
    const slot = page.getByRole('button', { name: /Спочатку.*Обрати символ/ });
    await expect(settings).toHaveCSS('position', 'sticky');

    await toggle.click();
    await expect(page.locator('#board-more-actions')).toBeVisible();
    // The bar scrolls with the page while the menu is open, so it cannot cover the cards.
    await expect(settings).toHaveCSS('position', 'static');
    const bar = (await settings.boundingBox())!;
    const card = (await slot.boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(bar.y);

    // A card the keyboard moves to is scrolled clear of the bar either way.
    await page.getByRole('button', { name: /^Картка 1\W+Спочатку/ }).focus();
    const list = (await page.getByRole('button', { name: /^Картка 1\W+Спочатку/ }).boundingBox())!;
    expect(list.y + list.height).toBeLessThanOrEqual(844 - 80); // above the bottom navigation

    await page.keyboard.press('Escape');
    await expect(settings).toHaveCSS('position', 'sticky');
  });
});

test('closing the tab right after typing asks first, and staying keeps the edit', async ({
  page,
}) => {
  await openEditor(page);
  const asked: string[] = [];
  page.once('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.dismiss();
  });
  const title = page.getByLabel('Назва дошки');
  await title.fill('Щойно введено');
  await page.evaluate(() => location.reload());
  await expect.poll(() => asked).toEqual(['beforeunload']);
  await expect(page.locator('.editor-bar .status')).toContainText('✓ Збережено');

  // Once it is stored nothing is asked.
  page.once('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  await page.reload();
  await expect(title).toHaveValue('Щойно введено');
  expect(asked).toHaveLength(1);
});
