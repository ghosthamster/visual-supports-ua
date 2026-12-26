import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { launchKidScreen } from './kid-helpers';

/** Longer than the pause in which a child's second tap on the same spot is ignored. */
const deliberate = (page: Page) => page.waitForTimeout(600);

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

    // The gallery is not in the «Більше» menu; it marks the «Дошки» tab instead.
    await expect(
      page.getByRole('navigation', { name: 'Основна навігація' }).getByRole('link', {
        name: 'Дошки',
      }),
    ).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: 'Більше' }).click();
    await expect(
      page.locator('#more-nav-popover').getByRole('link', { name: 'Готові дошки' }),
    ).toHaveCount(0);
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

  test('a search on the home page leads to the ready boards and topics', async ({ page }) => {
    await page.goto('/');
    const search = page.getByRole('searchbox', { name: 'Пошук дошок' });
    await search.fill('тиждень');
    await expect(page.getByText('Серед ваших дошок збігів немає.')).toBeVisible();
    const boards = page.getByRole('link', { name: 'Знайдено 2 готові дошки' });
    await boards.press('Enter');
    // The search goes along with the history, never in the address: it may name a child.
    await expect(page).toHaveURL(/\/templates$/);
    await expect(page.getByRole('searchbox', { name: 'Пошук готових дошок' })).toHaveValue(
      'тиждень',
    );
    await expect(page.locator('.template-tile')).toHaveCount(2);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await page.goBack();
    await expect(search).toHaveValue('тиждень');
    await expect(boards).toBeFocused();

    for (const query of ['не говорить', 'невербальна', 'мовчить', 'спілкування']) {
      await search.fill(query);
      await expect(
        page.getByRole('link', { name: 'Готова дошка спілкування «Базові слова»' }),
      ).toBeVisible();
      await expect(boards).toHaveCount(0);
    }
    await page.getByRole('link', { name: /«Базові слова»/ }).click();
    await expect(page).toHaveURL(/\/talk\/ready\/core-words$/);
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

    await page.getByRole('link', { name: 'Показати дитині' }).click();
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
    await expect(dialog.locator('.card-label', { hasText: 'ВІДКРИТИ КРАН' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Назад' })).toBeDisabled();

    // Right after the switch the keyboard belongs to the steps, not to the view list.
    const next = dialog.getByRole('button', { name: 'Готово, далі' });
    await expect(next).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByText('Крок 2 з 7')).toBeVisible();
    // The live region reads the step's own text after the progress.
    await expect(dialog.locator('.step-progress-label')).toHaveText('Крок 2 з 7: намилити руки');
    await page.keyboard.press('ArrowLeft');
    await expect(dialog.getByText('Крок 1 з 7')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Вигляд розкладу/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Buttons: go on, go back, go on again. «Назад» hands the focus on when it turns off.
    await next.click();
    await expect(dialog.getByText('Крок 2 з 7')).toBeVisible();
    await expect(dialog.locator('.card-label', { hasText: 'НАМИЛИТИ РУКИ' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Назад' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Крок 1 з 7')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Назад' })).toBeDisabled();
    await expect(next).toBeFocused();
    await deliberate(page);
    await next.click();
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
    await expect(dialog.locator('.card-label', { hasText: 'ЧИСТІ РУКИ' })).toBeVisible();

    // Last step: the gentle finish screen of the other views.
    await deliberate(page);
    await dialog.getByRole('button', { name: 'Готово, далі' }).click();
    await expect(dialog.getByText('Усе зроблено! Молодець!')).toBeVisible();

    // «Ще раз» starts over from the first step; every step was ticked off meanwhile.
    await deliberate(page);
    await dialog.getByRole('button', { name: 'Ще раз' }).click();
    await expect(dialog.getByText('Крок 1 з 7')).toBeVisible();
    await expect(dialog.locator('.card-label', { hasText: 'ВІДКРИТИ КРАН' })).toBeVisible();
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
      await deliberate(page);
    }
    await expect(dialog.getByText('Усе зроблено! Молодець!')).toBeVisible();
  });

  test('reduced motion: the step card does not animate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await createFromGallery(page, 'Гігієна', 'Розчесатися');
    await page.getByRole('button', { name: 'По одному кроку' }).click();
    await page.getByRole('link', { name: 'Показати дитині' }).click();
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
    await page.getByRole('link', { name: 'Показати дитині' }).click();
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

  test('the view list stays on screen on a phone, with and without progress', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await createFromGallery(page, 'Гігієна', 'Мити руки крок за кроком');
    await page.getByRole('link', { name: 'Показати дитині' }).click();
    const dialog = page.getByRole('dialog', { name: /Режим показу/ });
    const switchButton = dialog.getByRole('button', { name: /^Вигляд розкладу/ });
    const panel = dialog.locator('.panel');

    const expectOnScreen = async () => {
      const width = page.viewportSize()!.width;
      await expect(panel).toBeVisible();
      const box = (await panel.boundingBox())!;
      expect(box.x, `panel left at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `panel right at ${width}px`).toBeLessThanOrEqual(width);
      for (const option of await panel.getByRole('button').all()) {
        const optionBox = (await option.boundingBox())!;
        expect(optionBox.x).toBeGreaterThanOrEqual(0);
        expect(optionBox.x + optionBox.width).toBeLessThanOrEqual(width);
      }
    };

    // No step done yet: the toolbar has four buttons.
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 640 });
      await switchButton.click();
      await expectOnScreen();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(dialog).toBeVisible();
    }

    // One step done: the reset button joins, so the toolbar is five buttons wide.
    await dialog.locator('button.symbol-card').first().click();
    await expect(dialog.getByText('Готово: 1 / 7')).toBeVisible();
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 640 });
      await switchButton.click();
      await expectOnScreen();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    }

    // Escape also closes it when focus has moved on, still without leaving show mode.
    await switchButton.click();
    await expect(panel).toBeVisible();
    await dialog.getByRole('button', { name: /^Вийти з режиму показу/ }).focus();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(dialog).toBeVisible();
  });

  test('the progress badge does not run under the five toolbar buttons', async ({ page }) => {
    await page.setViewportSize({ width: 680, height: 800 });
    await createFromGallery(page, 'Гігієна', 'Мити руки крок за кроком');
    await page.getByRole('link', { name: 'Показати дитині' }).click();
    const dialog = page.getByRole('dialog', { name: /Режим показу/ });
    await dialog.locator('button.symbol-card').first().click();
    await expect(dialog.getByText('Готово: 1 / 7')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Скинути прогрес/ })).toBeVisible();

    const badge = (await dialog.locator('.progress-badge').boundingBox())!;
    const buttons = await dialog
      .locator('.corner-controls .corner-btn, .corner-controls .trigger')
      .all();
    expect(buttons).toHaveLength(5);
    for (const button of buttons) {
      const box = (await button.boundingBox())!;
      const overlaps =
        badge.x < box.x + box.width &&
        box.x < badge.x + badge.width &&
        badge.y < box.y + box.height &&
        box.y < badge.y + badge.height;
      expect(overlaps, `badge overlaps a toolbar button at x=${box.x}`).toBe(false);
    }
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

    // The step view in show mode, on a step and on the finish screen. (A reload would keep the search.)
    await page.goto('/');
    await createFromGallery(page, 'Гігієна', 'Розчесатися');
    await page.getByRole('link', { name: 'Показати дитині' }).click();
    const dialog = page.getByRole('dialog', { name: /Режим показу/ });
    await dialog.getByRole('button', { name: /^Вигляд розкладу/ }).click();
    await check();
    await dialog.getByRole('button', { name: 'По одному кроку' }).click();
    await expect(dialog.getByText('Крок 1 з 4')).toBeVisible();
    await check();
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
