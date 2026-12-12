import { expect, horizontalOverflow, test } from './fixtures';

test.describe('social stories', () => {
  test('create from template, edit text, read with keyboard, and open print preview', async ({
    page,
  }) => {
    await page.goto('/stories');
    await expect(page.getByRole('heading', { level: 1, name: 'Соціальні історії' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeVisible();

    // Create from a starter template in one tap.
    await page.getByRole('button', { name: /^Я мию руки/ }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByLabel('Назва історії')).toHaveValue('Я мию руки');
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    // Edit page 1 text and verify autosave + persistence after reload.
    const page1 = page.getByLabel('Текст сторінки 1');
    await page1.fill('Перед обідом я спокійно мию руки.');
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('Текст сторінки 1')).toHaveValue(
      'Перед обідом я спокійно мию руки.',
    );

    // Open kid-facing reader and step through all 5 pages with the keyboard.
    await page.getByRole('link', { name: 'Читати' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/read$/);
    const dialog = page.getByRole('dialog', { name: /Я мию руки/ });
    await expect(dialog.getByText('Перед обідом я спокійно мию руки.')).toBeVisible();
    await expect(dialog.locator('img').first()).toBeVisible();

    // Advance through all 5 pages using ArrowRight to reach the calm end screen.
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('ArrowRight');
    }
    await expect(dialog.getByRole('heading', { name: 'Історію прочитано!' })).toBeVisible();

    // Restart and exit reader via Escape.
    await dialog.getByRole('button', { name: 'Читати ще раз' }).click();
    await expect(dialog.getByText('Перед обідом я спокійно мию руки.')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);

    // Open A4 print preview and test 1, 2, 4 pages per sheet + cut lines + attribution.
    await page.getByRole('link', { name: 'Друк' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/print$/);

    const sheets = page.locator('.print-sheet');
    // Default is 2 per sheet -> 5 pages = 3 A4 sheets.
    await expect(sheets).toHaveCount(3);
    await expect(sheets.first().locator('.attribution-text')).toContainText('ARASAAC');
    await expect(sheets.first().locator('.crop-mark')).toHaveCount(4);

    // Switch to 4 per sheet -> 5 pages = 2 A4 sheets.
    await page.getByLabel('Сторінок на аркуші').selectOption('4');
    await expect(sheets).toHaveCount(2);

    // Switch to 1 per sheet -> 5 pages = 5 A4 sheets, no cut marks.
    await page.getByLabel('Сторінок на аркуші').selectOption('1');
    await expect(sheets).toHaveCount(5);
    await expect(sheets.first().locator('.crop-mark')).toHaveCount(0);

    // Verify print stylesheet keeps white paper and hides toolbar.
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.print-tools')).toBeHidden();
    await expect(sheets.first()).toBeVisible();
  });

  test('stories list supports duplicate, rename, and delete', async ({ page }) => {
    await page.goto('/stories');
    await page.getByRole('button', { name: /^Коли звучить тривога/ }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.getByRole('link', { name: '← Історії' }).click();
    await page.waitForURL(/\/stories$/);

    const cards = page.locator('app-story-card');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('Коли звучить тривога');

    // Duplicate.
    await cards.first().getByRole('button', { name: /Інші дії/ }).click();
    await cards.first().getByRole('button', { name: 'Дублювати' }).click();
    await expect(cards).toHaveCount(2);

    // Rename the duplicated story.
    await cards.first().getByRole('button', { name: /Інші дії/ }).click();
    await cards.first().getByRole('button', { name: 'Перейменувати' }).click();
    await cards.first().getByLabel('Назва історії').fill('Наше укриття');
    await cards.first().getByRole('button', { name: 'Зберегти' }).click();
    await expect(cards.first()).toContainText('Наше укриття');

    // Delete the renamed story.
    await cards.first().getByRole('button', { name: /Інші дії/ }).click();
    await cards.first().getByRole('button', { name: 'Видалити' }).click();
    const confirm = page.getByRole('dialog', { name: 'Видалити історію' });
    await confirm.getByRole('button', { name: 'Видалити' }).click();
    await expect(cards).toHaveCount(1);
  });

  for (const width of [640, 768, 1024, 1280]) {
    test(`header with «Історії» fits cleanly at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/stories');
      await expect(page.getByRole('heading', { level: 1, name: 'Соціальні історії' })).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);
      const nav = await page.getByRole('navigation', { name: 'Основна навігація' }).boundingBox();
      const theme = await page.getByRole('button', { name: /^Тема/ }).boundingBox();
      expect(nav).not.toBeNull();
      expect(theme).not.toBeNull();
      expect(nav!.x + nav!.width).toBeLessThanOrEqual(width);
      expect(theme!.x + theme!.width).toBeLessThanOrEqual(width);
    });
  }
});
