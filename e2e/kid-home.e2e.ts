import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const blocking = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
  expect(
    blocking.map(({ id, impact, help, nodes }) => ({
      id,
      impact,
      help,
      targets: nodes.map(({ target }) => target.join(' ')).slice(0, 5),
    })),
  ).toEqual([]);
}

/** Creates a saved board, a social story, and a talk board using the built-in templates. */
async function seedThreeSupports(page: Page): Promise<{
  boardTitle: string;
  storyTitle: string;
  talkTitle: string;
}> {
  // 1. Create a board from a ready template so it has pictograms.
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).first().click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  const boardTitle = await page.getByLabel('Назва дошки').inputValue();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  // 2. Create a social story from a template.
  await page.goto('/stories');
  await page.getByRole('button', { name: /^Я мию руки/ }).click();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  const storyTitle = await page.getByLabel('Назва історії').inputValue();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  // 3. Create a talk board from a topic.
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Урок' }).click();
  await page.waitForURL(/\/talk\/[^/]+$/);
  const talkTitle = await page.getByLabel('Назва дошки').inputValue();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  return { boardTitle, storyTitle, talkTitle };
}

test.describe('kid home screen', () => {
  test('configure 3 tiles, launch /kid, visit each child mode and return, verify no editor links, then adult exit', async ({
    page,
  }) => {
    const { boardTitle, storyTitle, talkTitle } = await seedThreeSupports(page);

    // Navigate to setup via «Більше» → «Дитячий екран».
    await page.getByRole('button', { name: 'Більше' }).click();
    await page.locator('#more-nav-popover').getByRole('link', { name: 'Дитячий екран' }).click();
    await page.waitForURL('**/kid/setup');
    await expect(page.getByRole('heading', { level: 1, name: 'Дитячий екран' })).toBeVisible();

    // Add board, story, and talk board.
    await page.getByRole('button', { name: `Додати дошку «${boardTitle}»` }).click();
    await page.getByRole('button', { name: `Додати історію «${storyTitle}»` }).click();
    await page.getByRole('button', { name: `Додати дошку спілкування «${talkTitle}»` }).click();

    await expect(page.locator('.selected-item')).toHaveCount(3);

    // Reorder: move the story to position 1 using the keyboard-accessible move button.
    await page.getByRole('button', { name: `Перемістити «${storyTitle}» вище` }).press('Enter');
    await expect(page.locator('.selected-item .item-title')).toHaveText([
      storyTitle,
      boardTitle,
      talkTitle,
    ]);

    // Persistence survives reload.
    await page.reload();
    await expect(page.locator('.selected-item .item-title')).toHaveText([
      storyTitle,
      boardTitle,
      talkTitle,
    ]);

    // Launch /kid.
    await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
    await page.waitForURL('**/kid');

    const kidDialog = page.getByRole('dialog', { name: /Дитячий екран/ });
    await expect(kidDialog).toBeVisible();
    await expect(kidDialog.locator('.kid-tile')).toHaveCount(3);

    // No nav, header, footer, or editor links anywhere in the DOM.
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('footer.app-footer')).toHaveCount(0);
    await expect(page.locator('nav')).toHaveCount(0);
    await expect(page.locator('a')).toHaveCount(0);

    // 1. Open social story reader -> returns to /kid on exit.
    await kidDialog.getByRole('button', { name: storyTitle }).click();
    await page.waitForURL(/\/stories\/[^/]+\/read\?from=kid$/);
    const storyDialog = page.getByRole('dialog', { name: new RegExp(storyTitle) });
    await expect(storyDialog).toBeVisible();
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('a[href*="/edit"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(kidDialog.locator('.kid-tile')).toHaveCount(3);

    // 2. Open board show mode -> returns to /kid on exit.
    await kidDialog.getByRole('button', { name: boardTitle }).click();
    await page.waitForURL(/\/board\/[^/]+\/show\?from=kid$/);
    const boardDialog = page.getByRole('dialog', { name: new RegExp(boardTitle) });
    await expect(boardDialog).toBeVisible();
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('a[href*="/edit"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(kidDialog.locator('.kid-tile')).toHaveCount(3);

    // 3. Open talk board kid mode -> returns to /kid on exit.
    await kidDialog.getByRole('button', { name: talkTitle }).click();
    await page.waitForURL(/\/talk\/[^/]+\/show\?from=kid$/);
    const talkDialog = page.getByRole('dialog', { name: new RegExp(talkTitle) });
    await expect(talkDialog).toBeVisible();
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('a[href*="/talk"]')).toHaveCount(0);
    await expect(page.locator('input')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(kidDialog.locator('.kid-tile')).toHaveCount(3);

    // Guarded adult exit: single click shows hint and stays on /kid; double-tap exits to /kid/setup.
    const exitBtn = kidDialog.getByRole('button', { name: /Вийти з режиму показу/ });
    await exitBtn.click();
    await expect(kidDialog).toBeVisible();
    await expect(kidDialog.locator('.exit-hint')).toHaveClass(/is-visible/);
    await exitBtn.click();
    await page.waitForURL(/\/kid\/setup$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Дитячий екран' })).toBeVisible();
    await expect(page.locator('header.app-header')).toBeVisible();
  });

  test('timer tile launches visual timer directly and returns to /kid on exit', async ({ page }) => {
    await page.goto('/kid/setup');
    await page.getByRole('button', { name: '2 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 2 хв/ }).click();
    await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
    await page.waitForURL(/\/kid$/);

    const kidDialog = page.getByRole('dialog', { name: /Дитячий екран/ });
    await kidDialog.getByRole('button', { name: 'Таймер · 2 хв' }).click();
    await page.waitForURL(/\/timer\?from=kid&duration=120$/);

    const timerDialog = page.getByRole('dialog', { name: /Таймер/ });
    await expect(timerDialog.getByRole('timer')).toBeVisible();
    await expect(page.locator('form.setup')).toHaveCount(0);
    await expect(page.locator('header.app-header')).toHaveCount(0);

    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(kidDialog.locator('.kid-tile')).toHaveCount(1);
  });

  const LAYOUT_VIEWPORTS = [
    { width: 320, height: 568 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1920, height: 1080 },
  ] as const;

  test('layout sweep at 320×568, 768×1024, 1024×768, 1920×1080 has no scrollbars for 1–6 tiles', async ({
    page,
  }) => {
    await seedThreeSupports(page);

    // Add 3 supports + 3 timer presets = 6 tiles total, then test counts 6 down to 1.
    await page.goto('/kid/setup');
    await page.locator('.picker-group').nth(0).getByRole('button', { name: /^Додати/ }).first().click();
    await page.locator('.picker-group').nth(1).getByRole('button', { name: /^Додати/ }).first().click();
    await page.locator('.picker-group').nth(2).getByRole('button', { name: /^Додати/ }).first().click();
    for (const preset of ['1 хв', '5 хв', '10 хв']) {
      await page.getByRole('button', { name: preset, exact: true }).click();
      await page.getByRole('button', { name: new RegExp(`Додати таймер · ${preset}`) }).click();
    }
    await expect(page.locator('.selected-item')).toHaveCount(6);
    const fullConfig = await page.evaluate(() => localStorage.getItem('vs-ua-kid-home')!);
    const allTiles = JSON.parse(fullConfig).tiles as unknown[];

    for (const count of [1, 2, 3, 4, 5, 6]) {
      await page.evaluate(
        (tiles) => localStorage.setItem('vs-ua-kid-home', JSON.stringify({ tiles })),
        allTiles.slice(0, count),
      );
      await page.goto('/kid');
      await expect(page.locator('.kid-tile')).toHaveCount(count);

      for (const viewport of LAYOUT_VIEWPORTS) {
        await page.setViewportSize(viewport);
        await expect.poll(() => horizontalOverflow(page), {
          message: `${count} tiles @ ${viewport.width}×${viewport.height}`,
        }).toBe(0);

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const grid = document.querySelector<HTMLElement>('.kid-grid')!;
          const exitBtn = document.querySelector<HTMLElement>('.show-btn--exit')!.getBoundingClientRect();
          const tiles = Array.from(document.querySelectorAll<HTMLElement>('.kid-tile')).map(
            (el) => {
              const rect = el.getBoundingClientRect();
              const picRect = el.querySelector<HTMLElement>('.kid-tile__picture')!.getBoundingClientRect();
              const label = el.querySelector<HTMLElement>('.kid-tile__label')!;
              return {
                x: rect.x,
                y: rect.y,
                right: rect.right,
                bottom: rect.bottom,
                width: rect.width,
                height: rect.height,
                picHeight: picRect.height,
                fontSize: parseFloat(getComputedStyle(label).fontSize),
                overlapsExit:
                  rect.right > exitBtn.left + 1 &&
                  rect.left < exitBtn.right - 1 &&
                  rect.bottom > exitBtn.top + 1 &&
                  rect.top < exitBtn.bottom - 1,
              };
            },
          );
          return {
            docScrollW: doc.scrollWidth,
            docClientW: doc.clientWidth,
            docScrollH: doc.scrollHeight,
            docClientH: doc.clientHeight,
            gridScrollW: grid.scrollWidth,
            gridClientW: grid.clientWidth,
            gridScrollH: grid.scrollHeight,
            gridClientH: grid.clientHeight,
            tiles,
          };
        });

        const tag = `${count} tiles @ ${viewport.width}×${viewport.height}`;
        expect(metrics.docScrollW, `${tag} doc horizontal scroll`).toBeLessThanOrEqual(
          metrics.docClientW,
        );
        expect(metrics.docScrollH, `${tag} doc vertical scroll`).toBeLessThanOrEqual(
          metrics.docClientH,
        );
        expect(metrics.gridScrollW, `${tag} grid horizontal scroll`).toBeLessThanOrEqual(
          metrics.gridClientW + 1,
        );
        expect(metrics.gridScrollH, `${tag} grid vertical scroll`).toBeLessThanOrEqual(
          metrics.gridClientH + 1,
        );

        for (const tile of metrics.tiles) {
          expect(tile.x, `${tag} tile x>=0`).toBeGreaterThanOrEqual(-0.5);
          expect(tile.y, `${tag} tile y>=0`).toBeGreaterThanOrEqual(-0.5);
          expect(tile.right, `${tag} tile right`).toBeLessThanOrEqual(viewport.width + 0.5);
          expect(tile.bottom, `${tag} tile bottom`).toBeLessThanOrEqual(viewport.height + 0.5);
          expect(tile.width, `${tag} touch width`).toBeGreaterThanOrEqual(56);
          expect(tile.height, `${tag} touch height`).toBeGreaterThanOrEqual(56);
          expect(tile.picHeight, `${tag} picture height`).toBeGreaterThanOrEqual(56);
          expect(tile.fontSize, `${tag} label font size`).toBeGreaterThanOrEqual(16);
          expect(tile.overlapsExit, `${tag} overlaps corner exit`).toBe(false);
        }
      }
    }
  });

  for (const theme of ['day', 'contrast'] as const) {
    test(`axe clean on /kid/setup and /kid (${theme} theme)`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('vs-ua-theme', t), theme);
      const { boardTitle, storyTitle, talkTitle } = await seedThreeSupports(page);

      await page.goto('/kid/setup');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.getByRole('button', { name: `Додати дошку «${boardTitle}»` }).click();
      await page.getByRole('button', { name: `Додати історію «${storyTitle}»` }).click();
      await page.getByRole('button', { name: `Додати дошку спілкування «${talkTitle}»` }).click();
      await page.getByRole('button', { name: /Додати таймер/ }).click();
      await expectNoSeriousViolations(page);

      await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
      await page.waitForURL(/\/kid$/);
      await expect(page.locator('.kid-tile')).toHaveCount(4);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });
  }
});
