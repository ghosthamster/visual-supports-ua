import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { launchKidScreen } from './kid-helpers';

/** The gallery tile for a template, found by its title. */
const tile = (page: Page, title: string | RegExp) =>
  page.locator('.template-tile').filter({ hasText: title });

async function createFromGallery(page: Page, group: string, title: string): Promise<void> {
  await page.goto('/templates');
  await expect(page.getByRole('heading', { level: 1, name: 'Готові дошки' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^${group}`) }).click();
  await tile(page, title).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expect(page.getByLabel('Назва дошки')).toHaveValue(title);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

test.describe('ready boards gallery', () => {
  test('home links to the gallery, which lists boards by group', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.template-tile')).toHaveCount(6);
    await page.getByRole('link', { name: /^Усі готові дошки \(\d+\)$/ }).click();
    await page.waitForURL('**/templates');
    await expect(page.getByRole('heading', { level: 1, name: 'Готові дошки' })).toBeVisible();
    const total = await page.locator('.template-tile').count();
    expect(total).toBeGreaterThan(36);

    // «Більше» menu leads here too.
    await page.getByRole('button', { name: 'Більше' }).click();
    await expect(page.getByRole('link', { name: 'Готові дошки' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.keyboard.press('Escape');

    // Filter by group: only that section is left.
    await page.getByRole('button', { name: /^Гігієна крок за кроком/ }).click();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Гігієна крок за кроком']);
    await expect(tile(page, 'Мити руки крок за кроком')).toBeVisible();
    await expect(tile(page, 'Одягнутися взимку')).toHaveCount(0);
    expect(await page.locator('.template-tile').count()).toBeLessThan(total);

    // Text filter works inside the group, and nothing found says so.
    await page.getByRole('searchbox', { name: 'Пошук готових дошок' }).fill('душ');
    await expect(page.locator('.template-tile')).toHaveCount(1);
    await expect(tile(page, 'Прийняти душ крок за кроком')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Пошук готових дошок' }).fill('qwertyuiop');
    await expect(page.getByRole('status').filter({ hasText: 'Нічого не знайдено' })).toBeVisible();
    await page.getByRole('button', { name: 'Скинути фільтри' }).click();
    await expect(page.locator('.template-tile')).toHaveCount(total);
  });

  test('step template → show → «По одному кроку» → finish', async ({ page }) => {
    await createFromGallery(page, 'Гігієна', 'Мити руки крок за кроком');
    for (const [i, name] of [
      'відкрити кран',
      'намилити руки',
      'потерти руки',
      'змити мило',
      'закрити кран',
      'витерти руки',
      'чисті руки',
    ].entries()) {
      await expect(
        page.getByRole('button', { name: new RegExp(`^Картка ${i + 1}\\W+${name}`, 'i') }),
      ).toBeVisible();
    }

    await page.getByRole('link', { name: 'Показати дітям' }).click();
    await page.waitForURL(/\/board\/[^/]+\/show$/);
    const dialog = page.getByRole('dialog', { name: /Режим показу/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Готово: 0 / 7')).toBeVisible();

    // The adult switches the view without leaving show mode.
    await dialog.getByRole('button', { name: /^Вигляд розкладу/ }).click();
    await dialog.getByRole('button', { name: 'По одному кроку' }).click();
    await expect(dialog.getByRole('button', { name: 'По одному кроку', exact: true })).toHaveCount(
      0,
    );
    await expect(dialog.getByText('Крок 1 з 7')).toBeVisible();
    await expect(dialog.locator('app-symbol-card')).toHaveCount(1);
    await expect(dialog.getByText('ВІДКРИТИ КРАН')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Назад' })).toBeDisabled();

    // The choice is saved with the board: it survives a reload.
    await page.reload();
    await expect(dialog.getByText('Крок 1 з 7')).toBeVisible();

    // Buttons: go on, go back, go on again.
    await dialog.getByRole('button', { name: 'Готово, далі' }).click();
    await expect(dialog.getByText('Крок 2 з 7')).toBeVisible();
    await expect(dialog.getByText('НАМИЛИТИ РУКИ')).toBeVisible();
    await dialog.getByRole('button', { name: 'Назад' }).click();
    await expect(dialog.getByText('Крок 1 з 7')).toBeVisible();
    await dialog.getByRole('button', { name: 'Готово, далі' }).click();
    await expect(dialog.getByText('Крок 2 з 7')).toBeVisible();

    // Keyboard: Space/Enter/→ go on, ← goes back.
    await page.keyboard.press('Space');
    await expect(dialog.getByText('Крок 3 з 7')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByText('Крок 4 з 7')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(dialog.getByText('Крок 3 з 7')).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Крок 6 з 7')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Крок 7 з 7')).toBeVisible();
    await expect(dialog.getByText('ЧИСТІ РУКИ')).toBeVisible();

    // Last step: the gentle finish screen of the other views.
    await dialog.getByRole('button', { name: 'Готово, далі' }).click();
    await expect(dialog.getByText('Усе зроблено! Молодець!')).toBeVisible();

    // «Ще раз» starts over from the first step; every step was ticked off meanwhile.
    await dialog.getByRole('button', { name: 'Ще раз' }).click();
    await expect(dialog.getByText('Крок 1 з 7')).toBeVisible();
    await expect(dialog.getByText('ВІДКРИТИ КРАН')).toBeVisible();
  });

  test('step view also works for the child on the kid screen, without the view switch', async ({
    page,
  }) => {
    await createFromGallery(page, 'Одягання', 'Роздягнутися в школі');
    await page.getByRole('button', { name: 'По одному кроку' }).click();
    // Leaving through the app waits for the board to be saved (a reload would not).
    await page.getByRole('link', { name: '← Мої дошки' }).click();
    await page.waitForURL(/\/$/);
    const title = 'Роздягнутися в школі';

    await page.goto('/kid/setup');
    await page.getByRole('button', { name: `Додати дошку «${title}»` }).click();
    await launchKidScreen(page, 1);

    await page.getByRole('button', { name: title }).click();
    await page.waitForURL(/\/board\/[^/]+\/show\?from=kid$/);
    const dialog = page.getByRole('dialog', { name: new RegExp(title) });
    await expect(dialog.getByText('Крок 1 з 7')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Вигляд розкладу/ })).toHaveCount(0);
    await expect(page.locator('a')).toHaveCount(0);

    for (let step = 1; step <= 7; step++) {
      await expect(dialog.getByText(`Крок ${step} з 7`)).toBeVisible();
      await dialog.getByRole('button', { name: 'Готово, далі' }).click();
    }
    await expect(dialog.getByText('Усе зроблено! Молодець!')).toBeVisible();
  });

  test('reduced motion: the step card does not animate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await createFromGallery(page, 'Гігієна', 'Розчесатися');
    await page.getByRole('button', { name: 'По одному кроку' }).click();
    await page.getByRole('link', { name: 'Показати дітям' }).click();
    const slot = page.locator('.step-slot');
    await expect(slot).toBeVisible();
    await expect(slot).toHaveCSS('animation-name', 'none');
  });

  test('step view fits a phone without scrolling the page sideways', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await createFromGallery(page, 'Одягання', 'Одягнутися взимку');
    // On a phone the board settings are in a sheet.
    await page.getByRole('button', { name: 'Налаштування дошки' }).click();
    await page
      .getByRole('dialog', { name: 'Налаштування дошки' })
      .getByRole('button', { name: 'По одному кроку' })
      .click();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Показати дітям' }).click();
    const dialog = page.getByRole('dialog', { name: /Режим показу/ });
    await expect(dialog.getByText('Крок 1 з 8')).toBeVisible();
    const next = dialog.getByRole('button', { name: 'Готово, далі' });
    await expect(next).toBeInViewport();
    const box = (await next.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(56);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  });

  test('has no serious accessibility violations, also with a filter and the step view', async ({
    page,
  }) => {
    await page.goto('/templates');
    await expect(page.getByRole('heading', { level: 1, name: 'Готові дошки' })).toBeVisible();
    const check = async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      expect(
        violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .map(({ id, help, nodes }) => ({ id, help, nodes: nodes.map((n) => n.html) })),
      ).toEqual([]);
    };
    await check();
    await page.getByRole('button', { name: /^Школа/ }).click();
    await check();
    await page.getByRole('searchbox', { name: 'Пошук готових дошок' }).fill('qwertyuiop');
    await check();

    // The step view in show mode, on a step and on the finish screen.
    await createFromGallery(page, 'Гігієна', 'Розчесатися');
    await page.getByRole('link', { name: 'Показати дітям' }).click();
    const dialog = page.getByRole('dialog', { name: /Режим показу/ });
    await dialog.getByRole('button', { name: /^Вигляд розкладу/ }).click();
    await check();
    await dialog.getByRole('button', { name: 'По одному кроку' }).click();
    await expect(dialog.getByText('Крок 1 з 4')).toBeVisible();
    await check();
    await page.reload();
    await expect(dialog.getByText('Крок 1 з 4')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByText('Усе зроблено! Молодець!')).toBeVisible();
    // The shared celebration fades in; axe must not sample it half transparent.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await check();
  });
});
