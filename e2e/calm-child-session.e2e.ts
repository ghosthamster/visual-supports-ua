import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { exitAsAdult, solveAdultGateQuestion } from './kid-helpers';

/** Two quick taps of one finger on the same spot, wherever the page has moved in between. */
async function doubleTap(page: Page, target: Locator): Promise<void> {
  const box = (await target.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + Math.min(14, box.height / 2)];
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(100);
  await page.touchscreen.tap(x, y);
}

/** Longer than the pause after which a tap counts again. */
const deliberate = (page: Page) => page.waitForTimeout(600);

async function showBoard(page: Page, template: RegExp): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: template }).first().click();
  await page.waitForURL(/\/edit$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto(page.url().replace(/edit$/, 'show'));
  await expect(page.locator('.show-stage')).toBeVisible();
}

/** Adds the first tile that matches and opens it on the child screen. */
async function openTile(page: Page, add: RegExp, tile: RegExp): Promise<void> {
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: add }).first().click();
  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  await page.waitForURL(/\/kid$/);
  await page.locator('.kid-tile').filter({ hasText: tile }).click();
  await page.waitForURL(/from=kid/);
}

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const blocking = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
  expect(
    blocking.map(({ id, nodes }) => [id, nodes.map(({ target }) => target.join(' '))]),
  ).toEqual([]);
}

async function expectInside(page: Page, target: Locator): Promise<void> {
  const box = (await target.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

for (const viewport of [
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width}×${viewport.height}, touch`, () => {
    test.use({ viewport, hasTouch: true });

    test('a double tap chooses once; a later tap takes the choice back', async ({ page }) => {
      await showBoard(page, /Вибір: перекус/);
      const chosen = page.locator('.symbol-card[aria-pressed="true"]');
      const first = page.locator('button.symbol-card').first();
      await doubleTap(page, first);
      await expect(chosen).toHaveCount(1);
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await deliberate(page);
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await first.tap();
      await expect(chosen).toHaveCount(0);
    });

    test('a double tap on first-then, tokens and a scale counts once', async ({ page }) => {
      await showBoard(page, /урок → перерва/);
      const step = page.locator('button.symbol-card').first();
      await doubleTap(page, step);
      await deliberate(page);
      await expect(step).toHaveAttribute('aria-pressed', 'true');
      // The last card brings «Ще раз» under the finger: the second tap must not start anew.
      await doubleTap(page, page.locator('button.symbol-card').nth(1));
      await deliberate(page);
      await expect(page.locator('.celebration-heading')).toBeVisible();

      await showBoard(page, /5 зірочок/);
      const slot = page.locator('.token-slot').first();
      await doubleTap(page, slot);
      await deliberate(page);
      await expect(slot).toHaveAttribute('aria-pressed', 'true');

      await page.goto('/scales');
      await page.getByRole('button', { name: /^Мій голос/ }).click();
      await page.waitForURL(/\/scales\/[^/]+/);
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.goto(`/scales/${/\/scales\/([^/?]+)/.exec(page.url())![1]}/show`);
      const level = page.locator('.level-btn').nth(1);
      await expect(level).toBeVisible();
      await doubleTap(page, level);
      await deliberate(page);
      await expect(level).toHaveAttribute('aria-pressed', 'true');
    });

    test('a double tap ticks one step in every view of a schedule', async ({ page }) => {
      await showBoard(page, /Ранкова рутина/);
      const cards = page.locator('.schedule-list button.symbol-card');
      const count = await cards.count();
      expect(count).toBeGreaterThan(3);
      // The list scrolls to the next step, which may then lie under the finger.
      for (let i = 0; i < count - 1; i++) {
        await cards.nth(i).scrollIntoViewIfNeeded();
        await doubleTap(page, cards.nth(i));
        await deliberate(page);
        await expect(
          page.locator('.schedule-list button[aria-pressed="true"].symbol-card'),
        ).toHaveCount(i + 1);
      }
      const setView = async (name: string) => {
        await page.getByRole('button', { name: /^Вигляд розкладу/ }).click();
        await page.getByRole('button', { name, exact: true }).click();
        await deliberate(page);
      };
      // One step is left; take the last tick back to have two.
      await cards.nth(count - 2).tap();
      await setView('Зараз і далі');
      const ticked = page.locator('.strip-dot.is-done');
      await expect(ticked).toHaveCount(count - 2);
      await doubleTap(page, page.locator('.now-next-slot--now button.symbol-card'));
      await deliberate(page);
      await expect(ticked).toHaveCount(count - 1);
      await page.locator('.now-next-slot--now button.symbol-card').tap();
      const again = page.locator('.celebration-reset-btn');
      await expect(again).toBeVisible();
      await deliberate(page);
      await again.tap();
      await setView('По одному кроку');
      const next = page.getByRole('button', { name: 'Готово, далі' });
      for (const step of [2, 3]) {
        await doubleTap(page, next);
        await deliberate(page);
        await expect(page.locator('.step-progress-label')).toContainText(`Крок ${step} з ${count}`);
      }
    });

    test('the end of a story leads back to the tiles, still in the child session', async ({
      page,
    }) => {
      await page.goto('/stories');
      await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
      await page.waitForURL(/\/edit$/);
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await openTile(page, /^Додати історію/, /Я мию руки/);
      const last = page.locator('.dot-btn').last();
      await last.tap();
      // «Читати ще раз» may come under the finger: the second tap must not start the story anew.
      await doubleTap(page, page.getByRole('button', { name: 'Далі' }));
      await deliberate(page);
      const back = page.getByRole('button', { name: 'До вибору' });
      await expect(back).toBeVisible();
      await expect(page.locator('.end-actions button')).toHaveCount(2);
      await expectInside(page, back);
      await expectAccessible(page);
      await deliberate(page);
      await doubleTap(page, back);
      await page.waitForURL(/\/kid$/);
      await deliberate(page);
      await expect(page).toHaveURL(/\/kid$/);
      await exitAsAdult(page);
    });

    test('a child sees the timer without controls, and its end leads back', async ({ page }) => {
      await page.clock.install();
      await openTile(page, /Додати таймер/, /Таймер/);
      await expect(page.getByRole('timer')).toBeVisible();
      for (const name of [/Пауза/, /\+1 хв/, /Звук/, /Цифри/]) {
        await expect(page.getByRole('button', { name })).toHaveCount(0);
      }
      // Space pauses only for the teacher.
      await page.keyboard.press('Space');
      await expect(page.getByText('Пауза')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'До вибору' })).toHaveCount(0);
      await page.clock.runFor('05:05');
      const back = page.getByRole('button', { name: 'До вибору' });
      await expect(back).toBeVisible();
      await expectInside(page, back);
      await expectAccessible(page);
      await back.tap();
      await page.waitForURL(/\/kid$/);
    });

    test('a finished board leads back to the tiles', async ({ page }) => {
      await showBoard(page, /5 зірочок/);
      await openTile(page, /^Додати дошку/, /зірочок/);
      const slots = page.locator('.token-slot');
      for (let i = 0; i < 5; i++) await slots.nth(i).tap();
      const back = page.getByRole('button', { name: 'До вибору' });
      await expect(back).toBeVisible();
      await expectInside(page, back);
      await expectInside(page, page.getByRole('button', { name: 'Ще раз' }));
      await expectAccessible(page);
      await deliberate(page);
      await back.tap();
      await page.waitForURL(/\/kid$/);
      // The tokens are kept: the board is finished when the child opens it again.
      await deliberate(page);
      await page
        .locator('.kid-tile')
        .filter({ hasText: /зірочок/ })
        .tap();
      await expect(page.locator('.board-finished-btn')).toBeVisible();
      await expect(page.locator('.celebration-overlay')).toHaveCount(0);
      await expectInside(page, back);
      await expectInside(page, page.locator('.board-finished-btn'));
      await expectAccessible(page);
      await deliberate(page);
      await back.tap();
      await page.waitForURL(/\/kid$/);
    });
  });
}

test('outside a child session nothing offers the way to the tiles', async ({ page }) => {
  await showBoard(page, /5 зірочок/);
  for (let i = 0; i < 5; i++) await page.locator('.token-slot').nth(i).click();
  await expect(page.getByRole('button', { name: 'Ще раз' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'До вибору' })).toHaveCount(0);
});

test('four choices fit a phone on its side, above and below the line', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await showBoard(page, /Вибір: перекус/);
  const cards = page.locator('button.symbol-card');
  await expect(cards).toHaveCount(4);
  for (const chosen of [false, true]) {
    if (chosen) await cards.first().click();
    await expect(page.locator('.choice-confirmation')).toHaveCount(chosen ? 1 : 0);
    for (let i = 0; i < 4; i++) await expectInside(page, cards.nth(i));
    const board = page.locator('.choice-board');
    expect(await board.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  }
});

for (const [width, height] of [
  [320, 640],
  [390, 844],
  [1024, 768],
]) {
  test(`text at 200%, ${width} px: the choice covers nothing, and a phone’s menu fits`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await showBoard(page, /Вибір: перекус/);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.locator('button.symbol-card').nth(1).click();
    const banner = page.locator('.choice-confirmation');
    await expect(banner).toBeVisible();
    // The chosen card grows a little: measure when it has finished.
    await expect(async () => {
      const gaps = await banner.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const cards = [...document.querySelectorAll('button.symbol-card')];
        const inside = [...el.children].every((child) => {
          const c = child.getBoundingClientRect();
          return (
            c.left >= box.left && c.right <= box.right && c.top >= box.top && c.bottom <= box.bottom
          );
        });
        return {
          inside,
          onScreen: box.left >= 0 && box.right <= innerWidth && box.top >= 0,
          clear: cards.every((card) => card.getBoundingClientRect().top >= box.bottom),
          cards: cards.every((card) => {
            const c = card.getBoundingClientRect();
            return c.left >= 0 && c.right <= innerWidth;
          }),
        };
      });
      expect(gaps).toEqual({ inside: true, onScreen: true, clear: true, cards: true });
    }).toPass();

    // A tablet's header still needs more room than it has with such text.
    if (width >= 640) return;
    await page.goto('/about');
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    const nav = page.locator('.app-header a, .app-header button:visible');
    await expect
      .poll(() =>
        nav.evaluateAll(
          (items) =>
            items
              .map((item) => item.getBoundingClientRect())
              .filter((box) => box.width && (box.left < 0 || box.right > innerWidth)).length,
        ),
      )
      .toBe(0);
  });
}

test.describe('leaving without holding', () => {
  test('slow Enter or Space, and a screen reader’s click, leave on the second press', async ({
    page,
  }) => {
    await showBoard(page, /Вибір: перекус/);
    const url = page.url();
    const exit = page.locator('.show-btn--exit');
    // A screen reader activates the button without a pointer, as `click()` does.
    const presses = {
      Enter: () => page.keyboard.press('Enter'),
      Space: () => page.keyboard.press('Space'),
      'screen reader': () => exit.evaluate((button: HTMLElement) => button.click()),
    };
    for (const press of Object.values(presses)) {
      if (page.url() !== url) await page.goto(url);
      // The child starts on a card; the exit is one step back.
      await expect(page.locator('.presentation button').first()).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(exit).toBeFocused();
      await press();
      await expect(page.locator('.exit-hint')).toHaveText('Натисніть ще раз, щоб вийти');
      await page.waitForTimeout(1200);
      await expect(page).toHaveURL(url);
      await press();
      await page.waitForURL(/\/edit$/);
    }
  });

  test.describe('touch', () => {
    test.use({ hasTouch: true });

    test('two slow taps of a child stay', async ({ page }) => {
      await showBoard(page, /Вибір: перекус/);
      const url = page.url();
      const exit = page.locator('.show-btn--exit');
      await exit.tap();
      await page.waitForTimeout(1200);
      await exit.tap();
      await page.waitForTimeout(500);
      await expect(page).toHaveURL(url);
    });
  });

  test('the lock of the child screen opens the question for a screen reader', async ({ page }) => {
    await page.goto('/kid');
    const lock = page.locator('.kid-exit-btn');
    await expect(lock).toBeVisible();
    await lock.evaluate((button: HTMLElement) => button.click());
    const gate = page.getByRole('dialog', { name: 'Вихід для дорослого' });
    await expect(gate).toBeVisible();
    await gate.locator('input').fill(String(await solveAdultGateQuestion(gate)));
    await gate.getByRole('button', { name: 'Вийти' }).click();
    await page.waitForURL(/\/kid\/setup$/);
  });
});
