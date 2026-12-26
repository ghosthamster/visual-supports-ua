import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';
import { seedThreeSupports, solveAdultGateQuestion } from './kid-helpers';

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

async function holdExitButtonWithMouse(page: Page, holdMs = 2150): Promise<void> {
  const exitBtn = page.locator('.kid-exit-btn');
  const box = await exitBtn.boundingBox();
  if (!box) {
    throw new Error('Adult exit button has no bounding box');
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

test.describe('kid home screen', () => {
  test('full flow through every tile type and back, old exits blocked, adult gate works by mouse', async ({
    page,
  }) => {
    // Many full page loads in a row: wall-clock time scales with how busy the machine is.
    test.slow();
    const { boardTitle, storyTitle, talkTitle } = await seedThreeSupports(page);

    // Navigate to setup via «Більше» → «Дитячий екран».
    await page.getByRole('button', { name: 'Більше' }).click();
    await page.locator('#more-nav-popover').getByRole('link', { name: 'Дитячий екран' }).click();
    await page.waitForURL('**/kid/setup');
    await expect(page.getByRole('heading', { level: 1, name: 'Дитячий екран' })).toBeVisible();

    // Add board, story, talk board, and 2-minute timer (all 4 tile types).
    await page.getByRole('button', { name: `Додати дошку «${boardTitle}»` }).click();
    await page.getByRole('button', { name: `Додати історію «${storyTitle}»` }).click();
    await page.getByRole('button', { name: `Додати дошку спілкування «${talkTitle}»` }).click();
    await page.getByRole('button', { name: '2 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 2 хв/ }).click();

    await expect(page.locator('.selected-item')).toHaveCount(4);

    // Reorder: move the story to position 1 using the keyboard-accessible move button.
    await page.getByRole('button', { name: `Перемістити «${storyTitle}» вище` }).press('Enter');
    await expect(page.locator('.selected-item .item-title')).toHaveText([
      storyTitle,
      boardTitle,
      talkTitle,
      'Таймер · 2 хв',
    ]);

    // Persistence survives reload.
    await page.reload();
    await expect(page.locator('.selected-item .item-title')).toHaveText([
      storyTitle,
      boardTitle,
      talkTitle,
      'Таймер · 2 хв',
    ]);

    // Launch /kid.
    await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
    await page.waitForURL(/\/kid$/);

    await expect(page.locator('.kid-tile')).toHaveCount(4);

    // No nav, header, footer, or links anywhere in the DOM.
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('footer.app-footer')).toHaveCount(0);
    await expect(page.locator('nav')).toHaveCount(0);
    await expect(page.locator('a')).toHaveCount(0);

    // 1. Open social story reader -> returns to /kid on exit.
    await page.getByRole('button', { name: storyTitle }).click();
    await page.waitForURL(/\/stories\/[^/]+\/read\?from=kid$/);
    const storyDialog = page.getByRole('dialog', { name: new RegExp(storyTitle) });
    await expect(storyDialog).toBeVisible();
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('a[href*="/edit"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(4);

    // 2. Open board show mode -> returns to /kid on exit.
    await page.getByRole('button', { name: boardTitle }).click();
    await page.waitForURL(/\/board\/[^/]+\/show\?from=kid$/);
    const boardDialog = page.getByRole('dialog', { name: new RegExp(boardTitle) });
    await expect(boardDialog).toBeVisible();
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('a[href*="/edit"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(4);

    // 3. Open talk board kid mode -> returns to /kid on exit.
    await page.getByRole('button', { name: talkTitle }).click();
    await page.waitForURL(/\/talk\/[^/]+\/show\?from=kid$/);
    const talkDialog = page.getByRole('dialog', { name: new RegExp(talkTitle) });
    await expect(talkDialog).toBeVisible();
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('a[href*="/talk"]')).toHaveCount(0);
    await expect(page.locator('input')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(4);

    // 4. Open visual timer tile -> auto-starts 2 min timer and returns to /kid on exit.
    await page.getByRole('button', { name: 'Таймер · 2 хв' }).click();
    await page.waitForURL(/\/timer\?from=kid&duration=120$/);
    const timerDialog = page.getByRole('dialog', { name: /Таймер/ });
    await expect(timerDialog.getByRole('timer')).toBeVisible();
    await expect(page.locator('form.setup')).toHaveCount(0);
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(4);

    // Old exits (double-tap / double-click and Escape on /kid) must NO LONGER exit.
    const exitBtn = page.locator('.kid-exit-btn');
    await exitBtn.click();
    await expect(page.locator('.exit-hint')).toHaveClass(/is-visible/);
    await exitBtn.click();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/kid$/);
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Вихід для дорослого' })).toBeHidden();

    // Mouse 2-second press-and-hold opens the «Вихід для дорослого» dialog.
    await holdExitButtonWithMouse(page);
    const gateDialog = page.getByRole('dialog', { name: 'Вихід для дорослого' });
    await expect(gateDialog).toBeVisible();

    // Wrong answer keeps the dialog open and stays on /kid.
    const answer = await solveAdultGateQuestion(gateDialog);
    const input = gateDialog.locator('input');
    await expect(input).toBeFocused();
    await input.fill(String(answer + 1));
    await gateDialog.getByRole('button', { name: 'Вийти' }).click();
    await expect(gateDialog.getByRole('alert')).toContainText('Неправильна відповідь');
    await expect(gateDialog).toBeVisible();
    await expect(page).toHaveURL(/\/kid$/);

    // Escape inside the dialog closes ONLY the dialog and does not exit kid mode.
    await page.keyboard.press('Escape');
    await expect(gateDialog).toBeHidden();
    await expect(page).toHaveURL(/\/kid$/);
    await expect(exitBtn).toBeFocused();

    // Reopen by mouse hold, enter the right answer -> ends session and goes to /kid/setup.
    await holdExitButtonWithMouse(page);
    await expect(gateDialog).toBeVisible();
    const freshAnswer = await solveAdultGateQuestion(gateDialog);
    await gateDialog.locator('input').fill(String(freshAnswer));
    await gateDialog.getByRole('button', { name: 'Вийти' }).click();
    await page.waitForURL(/\/kid\/setup$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Дитячий екран' })).toBeVisible();
    await expect(page.locator('header.app-header')).toBeVisible();
  });

  /** Launches a child session with a single 2-minute timer tile, after some adult history entries. */
  async function launchTimerSession(page: Page): Promise<void> {
    // Enough entries that Back never runs out of pages and lands on the initial blank page.
    for (const url of ['/', '/stories', '/settings', '/about', '/talk']) await page.goto(url);
    await page.goto('/kid/setup');
    await page.getByRole('button', { name: '2 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 2 хв/ }).click();
    await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(1);
  }

  // The next three tests were one long test: all those reloads did not fit in the 30 s budget
  // on a busy machine.
  test('active session blocks browser Back and survives a reload', async ({ page }) => {
    await launchTimerSession(page);

    // Repeated browser Back stays in kid mode.
    for (let i = 0; i < 3; i++) {
      await page.goBack();
      await expect(page).toHaveURL(/\/kid$/);
      await expect(page.locator('header.app-header')).toHaveCount(0);
      await expect(page.locator('.kid-tile')).toHaveCount(1);
    }

    // Reloading in the same tab keeps the session active.
    await page.reload();
    await expect(page).toHaveURL(/\/kid$/);
    await expect(page.locator('header.app-header')).toHaveCount(0);
  });

  test('active session redirects deep links and invalid URLs to /kid', async ({ page }) => {
    const { boardId } = await seedThreeSupports(page);
    await page.goto('/kid/setup');
    await page.getByRole('button', { name: '2 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 2 хв/ }).click();
    await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(1);

    // Deep links to editor, settings, setup, missing ?from=kid, and invalid/matrix URLs redirect to /kid.
    for (const url of [
      `/board/${boardId}/edit`,
      '/settings',
      '/kid/setup',
      '/timer',
      '/kid/bad?from=kid',
      '/kid;foo=1',
    ]) {
      await page.goto(url);
      await page.waitForURL(/\/kid$/);
      await expect(page.locator('header.app-header')).toHaveCount(0);
      await expect(page.locator('.kid-tile')).toHaveCount(1);
    }
  });

  test('active session exits via the keyboard adult gate', async ({ page }) => {
    await launchTimerSession(page);

    // Keyboard-only adult gate: focus exit button, press Enter, solve math, press Enter.
    const exitBtn = page.locator('.kid-exit-btn');
    await exitBtn.focus();
    await page.keyboard.press('Enter');
    const gateDialog = page.getByRole('dialog', { name: 'Вихід для дорослого' });
    await expect(gateDialog).toBeVisible();
    await expect(gateDialog.locator('input')).toBeFocused();

    const answer = await solveAdultGateQuestion(gateDialog);
    await page.keyboard.type(String(answer));
    await page.keyboard.press('Enter');

    await page.waitForURL(/\/kid\/setup$/);
    await expect(page.locator('header.app-header')).toBeVisible();
    await expect(page.locator('footer.app-footer')).toBeVisible();
  });

  test('?from=kid without an active session shows the normal shell', async ({ page }) => {
    for (const url of ['/?from=kid', '/settings?from=kid', '/timer?from=kid&duration=120']) {
      await page.goto(url);
      await expect(page.locator('header.app-header')).toBeVisible();
      await expect(page.locator('footer.app-footer')).toBeVisible();
    }
    await expect(page.locator('form.setup')).toBeVisible();

    for (const invalid of ['/kid/bad?from=kid', '/kid;foo=1']) {
      await page.goto(invalid);
      await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
      await expect(page.locator('header.app-header')).toBeVisible();
      await expect(page.locator('footer.app-footer')).toBeVisible();
    }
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
    // Many full page loads in a row: wall-clock time scales with how busy the machine is.
    test.slow();
    await seedThreeSupports(page);

    // Add 3 supports + 3 timer presets = 6 tiles total, then test counts 1 to 6.
    await page.goto('/kid/setup');
    await page
      .locator('.picker-group')
      .nth(0)
      .getByRole('button', { name: /^Додати/ })
      .first()
      .click();
    await page
      .locator('.picker-group')
      .nth(1)
      .getByRole('button', { name: /^Додати/ })
      .first()
      .click();
    await page
      .locator('.picker-group')
      .nth(2)
      .getByRole('button', { name: /^Додати/ })
      .first()
      .click();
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
        await expect
          .poll(() => horizontalOverflow(page), {
            message: `${count} tiles @ ${viewport.width}×${viewport.height}`,
          })
          .toBe(0);

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const grid = document.querySelector<HTMLElement>('.kid-grid')!;
          const exitBtn = document
            .querySelector<HTMLElement>('.kid-exit-btn')!
            .getBoundingClientRect();
          const tiles = Array.from(document.querySelectorAll<HTMLElement>('.kid-tile')).map(
            (el) => {
              const rect = el.getBoundingClientRect();
              const picRect = el
                .querySelector<HTMLElement>('.kid-tile__picture')!
                .getBoundingClientRect();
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
    test(`axe clean on /kid/setup, /kid, and adult exit dialog (${theme} theme)`, async ({
      page,
    }) => {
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

      // Open the adult exit gate dialog and verify it is also axe-clean.
      await page.locator('.kid-exit-btn').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Вихід для дорослого' })).toBeVisible();
      await expectNoSeriousViolations(page);
    });
  }
});

test.describe('a new user on a phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('gets from an empty setup to a child screen with a game, a timer and a story', async ({
    page,
  }) => {
    await page.goto('/kid/setup');
    const start = page.getByRole('region', { name: 'З чого почати' });
    await expect(start).toBeVisible();
    // The WebKit project opens its own profile: the size asked for above must reach it.
    expect(await page.evaluate(() => innerWidth)).toBe(320);
    // No list of empty groups.
    await expect(page.getByText(/ще немає/)).toHaveCount(0);
    expect(await horizontalOverflow(page)).toBe(0);
    await expectNoSeriousViolations(page);

    await start.getByRole('button', { name: 'Додати ігри' }).click();
    await start.getByRole('button', { name: /Додати таймер/ }).click();
    await expect(page.locator('.selected-item')).toHaveCount(2);

    await start.getByRole('link', { name: 'Вибрати готову історію' }).click();
    await page.waitForURL(/\/stories$/);
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
    await expectNoSeriousViolations(page);

    await page.getByRole('link', { name: 'Повернутися й додати' }).click();
    await page.waitForURL(/\/kid\/setup$/);
    const add = page.getByRole('button', { name: 'Додати «Я мию руки» на дитячий екран' });
    await expect(add).toBeInViewport();
    await expectNoSeriousViolations(page);
    await add.click();
    await expect(add).toHaveCount(0);
    const open = page.getByRole('button', { name: 'Відкрити дитячий екран' });
    await expect(open).toBeFocused();
    await open.press('Enter');
    await expect(page.locator('.kid-tile')).toHaveCount(3);
  });

  test('the way back stays while opening a received file, but not on a print page', async ({
    page,
  }) => {
    await page.goto('/kid/setup');
    await page.getByRole('link', { name: 'Вибрати готову історію' }).click();
    const back = page.getByRole('link', { name: 'Повернутися й додати' });
    await expect(back).toBeVisible();
    await page.getByRole('link', { name: 'Відкрити надіслану' }).click();
    await page.waitForURL(/\/import$/);
    await expect(back).toBeVisible();
    await page.goBack();
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await page.getByRole('link', { name: /Друк/ }).click();
    await page.waitForURL(/\/print$/);
    await expect(page.locator('.print-sheet, app-print-sheet').first()).toBeVisible();
    await expect(back).toHaveCount(0);
    await page.goBack();
    await expect(back).toBeVisible();
  });

  test('the way back disappears when the teacher goes elsewhere', async ({ page }) => {
    await page.goto('/kid/setup');
    await page.getByRole('link', { name: 'Вибрати готову дошку' }).click();
    const back = page.getByRole('link', { name: 'Повернутися й додати' });
    await expect(back).toBeVisible();
    await page.getByRole('link', { name: 'Про проєкт' }).click();
    await page.waitForURL(/\/about$/);
    await expect(back).toHaveCount(0);
  });
});
