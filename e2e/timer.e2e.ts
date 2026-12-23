import { expect, test } from './fixtures';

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
