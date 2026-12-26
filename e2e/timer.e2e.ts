import type { Locator } from '@playwright/test';
import { brokenWords, expect, test } from './fixtures';
import { launchKidScreen } from './kid-helpers';

test.describe('visual timer', () => {
  test('opens from «Більше → Дитині», runs a 1-minute timer with page.clock to «Готово!»', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-03-02T09:00:00Z') });

    await page.goto('/');
    await page.getByRole('button', { name: 'Більше' }).click();
    await page.locator('#more-nav-popover').getByRole('link', { name: 'Таймер' }).click();
    await page.waitForURL('**/timer');
    await expect(page.getByRole('heading', { level: 1, name: 'Таймер' })).toBeVisible();

    // Choose 1 minute, blue colour, and a «Що потім?» pictogram.
    await page.getByRole('button', { name: '1 хв', exact: true }).click();
    await page.getByRole('radio', { name: 'Синій' }).check();
    await page.getByRole('button', { name: 'обід', exact: true }).click();
    await expect(page.locator('.picked strong')).toHaveText('обід');

    // Start the full-screen visual timer.
    await page.getByRole('button', { name: 'Запустити таймер' }).click();

    const dialog = page.getByRole('dialog', { name: /Таймер/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('timer')).toBeVisible();

    // Digits are hidden by default; sound is on by default.
    await expect(dialog.locator('.digits')).toBeHidden();
    await expect(dialog.getByRole('button', { name: 'Цифри' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(dialog.getByRole('button', { name: 'Звук' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Toggle digits on to inspect exact countdown.
    await dialog.getByRole('button', { name: 'Цифри' }).click();
    await expect(dialog.locator('.digits')).toHaveText('01:00');
    await expect(dialog.locator('.then-kicker')).toHaveText('Потім');

    // Advance 30 seconds: disc shrinks and readout reaches 00:30.
    await page.clock.fastForward(30_000);
    await expect(dialog.locator('.digits')).toHaveText('00:30');

    // Move focus off the Digits button so Space toggles pause/resume.
    await dialog.locator('.show-btn--exit').focus();
    await page.keyboard.press('Space');
    await expect(dialog.locator('.paused-badge')).toHaveText('Пауза');
    await page.clock.fastForward(15_000);
    await expect(dialog.locator('.digits')).toHaveText('00:30');

    await page.keyboard.press('Space');
    await expect(dialog.locator('.paused-badge')).toBeHidden();

    // Advance the remaining 30 seconds to reach «Готово!».
    await page.clock.fastForward(31_000);
    await expect(dialog.getByText('Готово!', { exact: true })).toBeVisible();
    await expect(dialog.locator('[role="status"].sr-only')).toHaveText(
      'Час вийшов. Готово! Далі: обід.',
    );
    await expect(dialog.locator('.then-kicker')).toHaveText('Тепер');
    await expect(dialog.locator('.then figcaption')).toHaveText('обід');
    await expect(dialog.locator('.wedge')).toHaveCount(0);

    // +1 хв extends even after finishing and restarts the countdown.
    await dialog.getByRole('button', { name: /\+1 хв/ }).click();
    await expect(dialog.getByText('Готово!', { exact: true })).toBeHidden();
    await expect(dialog.locator('.digits')).toHaveText('01:00');

    // Esc exits back to teacher setup, and saved settings survive reload.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect.poll(() => page.evaluate(() => history.state?.fullScreenView)).toBeFalsy();

    await page.reload();
    await expect(page.getByRole('button', { name: '1 хв', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('radio', { name: 'Синій' })).toBeChecked();
    await expect(page.locator('.picked strong')).toHaveText('обід');
  });

  test('a reload goes on from the real end time; a paused timer stays paused', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-02T09:00:00Z') });
    await page.goto('/timer');
    await page.getByRole('button', { name: '2 хв', exact: true }).click();
    await page.getByLabel('Показувати цифри').check();
    await page.getByRole('button', { name: 'Запустити таймер' }).click();
    const dialog = page.getByRole('dialog', { name: /Таймер/ });
    const digits = dialog.locator('.digits');
    await expect(digits).toHaveText('02:00');
    await page.clock.fastForward(60_000);
    await expect(digits).toHaveText(/^(01:00|00:5\d)$/);
    await page.reload();
    await expect(digits).toHaveText(/^(01:00|00:[45]\d)$/);
    await page.clock.fastForward(20_000);
    await expect(digits).toHaveText(/^(00:40|00:[23]\d)$/);

    await dialog.getByRole('button', { name: 'Пауза' }).click();
    // The click returns before the page is drawn again and the run is stored.
    await expect(dialog.locator('.paused-badge')).toBeVisible();
    const paused = (await digits.textContent())!;
    await page.clock.fastForward(30_000);
    await page.reload();
    await expect(dialog.locator('.paused-badge')).toBeVisible();
    await expect(digits).toHaveText(paused);

    // It ends while the page is away: the end is shown, and leaving it clears the timer.
    await dialog.getByRole('button', { name: 'Продовжити' }).click();
    await expect(dialog.locator('.paused-badge')).toBeHidden();
    await page.goto('about:blank');
    await page.clock.setSystemTime(new Date('2026-03-02T09:30:00Z'));
    await page.goto('/timer');
    await expect(dialog.getByText('Готово!', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // Leaving steps back over the timer's own history entry; only then may the page load again.
    await expect.poll(() => page.evaluate(() => history.state?.fullScreenView)).toBeFalsy();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Запустити таймер' })).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });

  test('child timers go on after a reload, and two of them never mix', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-02T09:00:00Z') });
    await page.goto('/kid/setup');
    for (const minutes of ['1', '2']) {
      await page.getByRole('button', { name: minutes + ' хв', exact: true }).click();
      await page.getByRole('button', { name: `Додати таймер · ${minutes} хв` }).click();
    }
    await launchKidScreen(page, 2);
    const timer = page.getByRole('timer');
    await page.getByRole('button', { name: 'Таймер · 2 хв' }).click();
    await expect(timer).toBeVisible();
    await page.clock.runFor(30_000);
    await page.reload();
    await expect(timer).toHaveAccessibleName(/Залишилося: 1 хвилина [12]?\d секунд/);

    // The other tile, and the same tile again, start from their beginning.
    for (const [minutes, name] of [
      ['1', /Залишилося: (1 хвилина|5\d секунд)/],
      ['2', /Залишилося: (2 хвилини|1 хвилина 5\d секунд)/],
    ] as const) {
      await page.keyboard.press('Escape');
      await page.waitForURL(/\/kid$/);
      await page.getByRole('button', { name: `Таймер · ${minutes} хв` }).click();
      await expect(timer).toHaveAccessibleName(name);
    }
    // Another length by address does not take over the running timer.
    await page.goto('/timer?from=kid&duration=60');
    await expect(timer).toHaveAccessibleName(/Залишилося: (1 хвилина$|5\d секунд)/);
  });

  const VIEWPORTS = [
    { width: 375, height: 667 },
    { width: 360, height: 640 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ] as const;

  for (const viewport of VIEWPORTS) {
    test(`caption does not intersect teacher toolbar at ${viewport.width}×${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/timer');
      await page.getByRole('button', { name: '1 хв', exact: true }).click();
      await page.getByRole('button', { name: 'обід', exact: true }).click();
      await page.getByRole('button', { name: 'Запустити таймер' }).click();

      const dialog = page.getByRole('dialog', { name: /Таймер/ });
      await expect(dialog).toBeVisible();

      // Enable digits and pause to trigger the tallest stacked layout.
      await dialog.getByRole('button', { name: 'Цифри' }).click();
      await dialog.getByRole('button', { name: 'Пауза' }).click();
      await expect(dialog.locator('.digits')).toBeVisible();
      await expect(dialog.locator('.paused-badge')).toBeVisible();

      const caption = dialog.locator('.then figcaption');
      const toolbar = dialog.getByRole('toolbar', { name: 'Керування таймером' });
      const disc = dialog.locator('.disc-wrap');

      const [captionBox, toolbarBox, discBox] = await Promise.all([
        caption.boundingBox(),
        toolbar.boundingBox(),
        disc.boundingBox(),
      ]);

      expect(captionBox).not.toBeNull();
      expect(toolbarBox).not.toBeNull();
      expect(discBox).not.toBeNull();

      const intersects = (
        a: { x: number; y: number; width: number; height: number },
        b: { x: number; y: number; width: number; height: number },
      ) =>
        a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

      expect(intersects(captionBox!, toolbarBox!)).toBe(false);
      expect(intersects(discBox!, toolbarBox!)).toBe(false);
      // Caption stays fully above the toolbar row and within the viewport.
      expect(captionBox!.y + captionBox!.height).toBeLessThanOrEqual(toolbarBox!.y);
      expect(captionBox!.y).toBeGreaterThanOrEqual(0);
      expect(toolbarBox!.y + toolbarBox!.height).toBeLessThanOrEqual(viewport.height);
    });
  }
});

test('the start button follows the choice of time or squares, before all that is optional', async ({
  page,
}) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  await page.goto('/timer');
  /** What the keyboard and a screen reader meet, in the order of the page, from top to bottom. */
  const order = async (...parts: Locator[]) => {
    const tops: number[] = [];
    for (const part of parts) tops.push((await part.boundingBox())!.y);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    const [first, ...rest] = await Promise.all(parts.map((part) => part.elementHandle()));
    let before = first!;
    for (const next of rest) {
      expect(
        await before.evaluate(
          (a, b) => !!(a.compareDocumentPosition(b!) & Node.DOCUMENT_POSITION_FOLLOWING),
          next,
        ),
      ).toBe(true);
      before = next!;
    }
  };
  /** In the first screen and a half of the page, opened at its top. */
  const nearTop = async (button: Locator) => {
    const box = (await button.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height * 1.5);
    expect(await button.evaluate((el) => getComputedStyle(el).position)).toBe('static');
  };

  const start = page.getByRole('button', { name: 'Запустити таймер' });
  await nearTop(start);
  await expect(start).toHaveAccessibleDescription(/Нижче — за бажанням/);
  await order(
    page.getByText('Тривалість:'),
    start,
    page.getByRole('radio', { name: 'Синій' }),
    page.getByRole('searchbox', { name: 'Пошук картинки' }),
    page.getByLabel('М’який звук наприкінці'),
  );

  await page.getByRole('button', { name: 'Відлік без хвилин' }).click();
  const count = page.getByRole('button', { name: 'Почати відлік' });
  await nearTop(count);
  await order(
    page.getByRole('group', { name: 'Скільки квадратиків?' }),
    count,
    page.getByRole('heading', { name: 'Як показувати' }),
    page.getByRole('radio', { name: 'Синій' }),
    page.getByRole('button', { name: 'Надрукувати смужки' }),
  );

  await page.getByRole('button', { name: 'Скільки днів до…' }).click();
  const print = page.getByRole('button', { name: 'Надрукувати аркуш' });
  await expect(print).toBeVisible();
  await nearTop(print);
  await order(
    page.getByRole('button', { name: 'Вибрати картинку події' }),
    print,
    page.getByRole('heading', { name: 'Як користуватися' }),
  );
});

test('Enter in the picture search or on a colour does not start the timer', async ({ page }) => {
  await page.goto('/timer');
  await page.getByLabel('Пошук картинки').fill('обід');
  await page.keyboard.press('Enter');
  await page.getByRole('radio', { name: 'Синій' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Знайдені картинки' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The button still does, also by keyboard.
  await page.getByRole('button', { name: 'Запустити таймер' }).press('Enter');
  await expect(page.getByRole('dialog', { name: /Таймер/ })).toBeVisible();
});

test('the names of the colours stay whole at every width', async ({ page }) => {
  await page.goto('/timer');
  const names = page.locator('.color-name');
  await expect(names).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 420, 440, 480, 700, 844, 890, 1024]) {
    await page.setViewportSize({ width, height: 700 });
    await expect.poll(() => brokenWords(names), { message: String(width) }).toEqual([]);
  }
});
