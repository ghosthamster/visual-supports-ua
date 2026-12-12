import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';

const THEME_STORAGE_KEY = 'vs-ua-theme';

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

async function mockSpeech(page: Page, language = 'uk-UA'): Promise<string[]> {
  const spoken: string[] = [];
  await page.exposeFunction('recordScaleSpeech', (message: string) => spoken.push(message));
  await page.addInitScript((lang) => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: Object.assign(new EventTarget(), {
        getVoices: () => (lang ? [{ lang: 'en-US' }, { lang }] : []),
        cancel: () => undefined,
        speak: (u: SpeechSynthesisUtterance) =>
          Reflect.get(window, 'recordScaleSpeech')([u.text, u.lang, u.voice?.lang].join('/')),
      }),
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
  }, language);
  return spoken;
}

async function createFromTemplate(page: Page, templateTitle = 'Мій голос'): Promise<void> {
  await page.goto('/scales');
  await expect(page.getByRole('heading', { level: 1, name: 'Шкали' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^${templateTitle}`) }).click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  await expect(page.getByLabel('Назва шкали')).toHaveValue(templateTitle);
}

test('create from template, edit a level, show and tap with speech/mute, and print preview', async ({
  page,
}) => {
  const spoken = await mockSpeech(page);

  // Navigate via «Більше» → «Шкали».
  await page.goto('/');
  await page.getByRole('button', { name: 'Більше' }).click();
  await page.locator('#more-nav-popover').getByRole('link', { name: 'Шкали' }).click();
  await page.waitForURL(/\/scales$/);
  await expect(page.locator('.template-card')).toHaveCount(6);

  // Create from template «Мій голос».
  await page.getByRole('button', { name: /^Мій голос/ }).click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  await expect(page.getByLabel('Назва шкали')).toHaveValue('Мій голос');

  // Edit level 2 label and strategy, verify debounced autosave and reload persistence.
  const label2 = page.getByLabel('Підпис рівня 2');
  await label2.fill('Тихий шепіт');
  const strategy2 = page.getByLabel('Що можна зробити на рівні 2 (необов’язково)');
  await strategy2.fill('Говорю тихо поруч із другом.');
  await strategy2.blur();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Підпис рівня 2')).toHaveValue('Тихий шепіт');
  await expect(page.getByLabel('Що можна зробити на рівні 2 (необов’язково)')).toHaveValue(
    'Говорю тихо поруч із другом.',
  );

  // Open show view, tap level 2 -> highlighted, strategy shown, spoken in Ukrainian.
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  await page.waitForURL(/\/scales\/[^/]+\/show$/);
  const dialog = page.getByRole('dialog', { name: /Мій голос/ });
  await expect(dialog).toBeVisible();

  const level2Btn = dialog.getByRole('button', { name: /Тихий шепіт/ });
  await level2Btn.click();
  await expect(level2Btn).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.selected-banner')).toContainText('Говорю тихо поруч із другом.');
  await expect
    .poll(() => spoken)
    .toEqual(['2. Тихий шепіт. Говорю тихо поруч із другом./uk-UA/uk-UA']);

  // Mute via corner toggle -> tapping level 3 does not speak, mute persists.
  await dialog.getByRole('button', { name: 'Вимкнути озвучення' }).click();
  await expect(dialog.getByRole('button', { name: 'Увімкнути озвучення' })).toBeVisible();
  const level3Btn = dialog.getByRole('button', { name: /Спокійний голос/ });
  await level3Btn.click();
  await expect(level3Btn).toHaveAttribute('aria-pressed', 'true');
  expect(spoken).toHaveLength(1);

  // Exit back to editor, verify sound checkbox reflects mute.
  await page.keyboard.press('Escape');
  await page.waitForURL(/\/scales\/[^/]+$/);
  await expect(page.getByLabel('Озвучувати рівні')).not.toBeChecked();

  // Open print preview: A4 portrait poster and 2-per-page cut-out cards.
  await page.getByRole('link', { name: 'Друк на A4' }).click();
  await page.waitForURL(/\/scales\/[^/]+\/print$/);
  const sheet = page.locator('.print-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.poster-level')).toHaveCount(5);
  await expect(sheet.locator('footer')).toContainText('ARASAAC');
  await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  // Switch to 2-per-page cut-out cards.
  await page.getByLabel('Формат друку').selectOption('cards2');
  await expect(sheet.locator('.cut-card')).toHaveCount(2);
  await expect(sheet.locator('.crop-mark')).toHaveCount(4);
  await expect(sheet.locator('footer')).toContainText('ARASAAC');

  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.app-header')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
});

test('backup round-trip preserves scales across delete-all and restore', async ({ page }) => {
  await createFromTemplate(page, 'Як я себе почуваю');
  await page.getByLabel('Назва шкали').fill('Мій настрій у школі');
  await page.getByLabel('Назва шкали').press('Enter');
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  const backupPath = await download.path();
  expect(backupPath).toBeTruthy();

  // Delete all data.
  await page.getByRole('button', { name: 'Видалити всі дані' }).click();
  const eraseDialog = page.getByRole('dialog', { name: 'Видалити всі дані?' });
  await eraseDialog.getByLabel('Введіть ВИДАЛИТИ для підтвердження').fill('ВИДАЛИТИ');
  await eraseDialog.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();

  // Confirm scale list is empty.
  await page.goto('/scales');
  await expect(page.getByText('Мій настрій у школі')).toHaveCount(0);

  // Restore backup via merge.
  await page.goto('/settings');
  await page.locator('input[type="file"][aria-label="Файл резервної копії"]').setInputFiles(
    backupPath!,
  );
  const restoreDialog = page.getByRole('dialog', { name: 'Відновити дані' });
  await expect(restoreDialog).toContainText('шкал — 1');
  await restoreDialog.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(page.getByText('Дані відновлено.')).toBeVisible();

  // Confirm restored scale is back in /scales.
  await page.goto('/scales');
  await expect(page.getByRole('link', { name: 'Мій настрій у школі' })).toBeVisible();
});

test('kid tile flow opens scale inside kid session lock and returns to /kid', async ({ page }) => {
  await createFromTemplate(page, 'Мій біль');
  const scaleUrl = new URL(page.url()).pathname;

  await page.goto('/kid/setup');
  await expect(page.getByRole('heading', { level: 1, name: 'Дитячий екран' })).toBeVisible();
  await page.getByRole('button', { name: 'Додати шкалу «Мій біль»' }).click();
  await expect(page.locator('.selected-item')).toHaveCount(1);

  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  await page.waitForURL(/\/kid$/);
  await expect(page.locator('header.app-header')).toHaveCount(0);

  // Open the scale tile from /kid.
  await page.getByRole('button', { name: 'Мій біль' }).click();
  await page.waitForURL(new RegExp(`${scaleUrl}/show\\?from=kid$`));
  const dialog = page.getByRole('dialog', { name: /Мій біль/ });
  await expect(dialog).toBeVisible();
  await expect(page.locator('header.app-header')).toHaveCount(0);
  await expect(page.locator('a[href*="/scales"]')).toHaveCount(0);

  // Tap a level inside kid mode.
  const levelBtn = dialog.getByRole('button', { name: /Помірно болить/ });
  await levelBtn.click();
  await expect(levelBtn).toHaveAttribute('aria-pressed', 'true');

  // Escape exits cleanly back to /kid.
  await page.keyboard.press('Escape');
  await page.waitForURL(/\/kid$/);
  await expect(page.locator('.kid-tile')).toHaveCount(1);

  // Direct access to editor or show without ?from=kid is blocked by kid lock.
  await page.goto(scaleUrl);
  await page.waitForURL(/\/kid$/);
  await page.goto(`${scaleUrl}/show`);
  await page.waitForURL(/\/kid$/);
});

for (const theme of ['day', 'contrast'] as const) {
  test(`axe and responsive layout across scales pages in ${theme} theme`, async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );

    await page.goto('/scales');
    await expect(page.getByRole('heading', { level: 1, name: 'Шкали' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectNoSeriousViolations(page);

    for (const width of [320, 768, 1280, 1400]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await horizontalOverflow(page), `list @ ${width}px`).toBe(0);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: /^Термометр емоцій/ }).click();
    await page.waitForURL(/\/scales\/[^/]+$/);
    await expect(page.getByLabel('Назва шкали')).toHaveValue('Термометр емоцій');
    await expectNoSeriousViolations(page);

    for (const width of [320, 768, 1400]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await horizontalOverflow(page), `editor @ ${width}px`).toBe(0);
    }

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.getByRole('link', { name: 'Показати дитині' }).click();
    await page.waitForURL(/\/scales\/[^/]+\/show$/);
    const dialog = page.getByRole('dialog', { name: /Термометр емоцій/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /Хвилювання/ }).click();
    await expectNoSeriousViolations(page);

    await page.keyboard.press('Escape');
    await page.waitForURL(/\/scales\/[^/]+$/);
    await page.getByRole('link', { name: 'Друк на A4' }).click();
    await page.waitForURL(/\/scales\/[^/]+\/print$/);
    await expect(page.locator('.print-sheet')).toBeVisible();
    await expectNoSeriousViolations(page);

    await page.setViewportSize({ width: 320, height: 760 });
    expect(await horizontalOverflow(page), 'print @ 320px').toBe(0);
  });
}
