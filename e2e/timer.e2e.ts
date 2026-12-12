import { expect, test } from './fixtures';

test.describe('visual timer', () => {
  test('opens from library header, runs a 1-minute timer with page.clock to «Готово!»', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-03-02T09:00:00Z') });

    await page.goto('/');
    await page.getByRole('link', { name: 'Таймер' }).click();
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

    await page.reload();
    await expect(page.getByRole('button', { name: '1 хв', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('radio', { name: 'Синій' })).toBeChecked();
    await expect(page.locator('.picked strong')).toHaveText('обід');
  });
});
