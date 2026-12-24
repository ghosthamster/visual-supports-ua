import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PASSPORT_TEMPLATES } from '../src/app/features/passports/passport-templates';
import { COLOUR_PNG, expect, horizontalOverflow, test } from './fixtures';

const THEME_STORAGE_KEY = 'vs-ua-theme';
const FIRST_TEMPLATE = PASSPORT_TEMPLATES[0].title;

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

/** Replaces the browser's speech engine with one that records what it was asked to say. */
async function mockSpeech(page: Page): Promise<string[]> {
  const spoken: string[] = [];
  await page.exposeFunction('recordPassportSpeech', (message: string) => spoken.push(message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: Object.assign(new EventTarget(), {
        getVoices: () => [{ lang: 'en-US' }, { lang: 'uk-UA' }],
        cancel: () => undefined,
        speak: (u: SpeechSynthesisUtterance) =>
          Reflect.get(window, 'recordPassportSpeech')([u.text, u.lang, u.voice?.lang].join('/')),
      }),
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
  });
  return spoken;
}

function countPdfPages(pdf: Buffer): number {
  return pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 0;
}

async function createFromTemplate(page: Page, title = FIRST_TEMPLATE): Promise<void> {
  await page.goto('/passports');
  await expect(page.getByRole('heading', { level: 1, name: 'Паспорт дитини' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await page.waitForURL(/\/passports\/[^/]+$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

test('creates a passport, edits it, reads it aloud, prints it and passes the accessibility check', async ({
  page,
}) => {
  const spoken = await mockSpeech(page);

  // «Більше» → «Паспорт дитини».
  await page.goto('/');
  await page.getByRole('button', { name: 'Більше' }).click();
  await page.locator('#more-nav-popover').getByRole('link', { name: 'Паспорт дитини' }).click();
  await page.waitForURL(/\/passports$/);
  await expect(page.locator('.template-card')).toHaveCount(PASSPORT_TEMPLATES.length);
  await expect(page.getByText('Тут з’являться створені на цьому пристрої паспорти.')).toBeVisible();
  await expectNoSeriousViolations(page);

  // Create from the first example: all six sections come with items and pictograms.
  await page.getByRole('button', { name: new RegExp(`^${FIRST_TEMPLATE}`) }).click();
  await page.waitForURL(/\/passports\/[^/]+$/);
  const editorUrl = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { level: 1, name: 'Паспорт дитини' })).toBeVisible();
  for (const heading of [
    'Мене звати…',
    'Я спілкуюся так',
    'Мені подобається',
    'Мені не подобається / мене засмучує',
    'Що мені допомагає заспокоїтися',
    'Як зрозуміти, що мені погано',
    'Важливо знати',
  ]) {
    await expect(page.getByRole('heading', { level: 2, name: heading, exact: true })).toBeVisible();
  }
  await expect(page.locator('.picture-slot img').first()).toBeVisible();

  // Name and age are saved on their own, and the heading follows the name.
  await page.getByLabel('Ім’я або псевдонім').fill('Марійка');
  await page.getByLabel('Скільки мені років (необов’язково)').fill('7 років');
  await expect(page.getByRole('heading', { level: 1, name: 'Паспорт: Марійка' })).toBeVisible();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  // A new item with a pictogram chosen in the symbol picker.
  const likes = page.getByRole('region', { name: 'Мені подобається' });
  const before = await likes.locator('li.item').count();
  await likes.getByRole('button', { name: 'Додати пункт до розділу «Мені подобається»' }).click();
  const added = likes.getByRole('textbox', {
    name: `Пункт ${before + 1} розділу «Мені подобається»`,
  });
  await expect(added).toBeFocused();
  await added.fill('Пити сік через трубочку');
  await likes
    .getByRole('button', {
      name: `Картинка пункту ${before + 1} розділу «Мені подобається»: обрати`,
    })
    .click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(likes.locator('li.item').nth(before).locator('.picture-slot img')).toBeVisible();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  // Everything is still there after a reload.
  await page.reload();
  await expect(page.getByLabel('Ім’я або псевдонім')).toHaveValue('Марійка');
  await expect(
    page
      .getByRole('region', { name: 'Мені подобається' })
      .getByRole('textbox', { name: `Пункт ${before + 1} розділу «Мені подобається»` }),
  ).toHaveValue('Пити сік через трубочку');
  await expectNoSeriousViolations(page);

  // View mode: every item has a read-aloud button.
  await page.getByRole('link', { name: 'Переглянути й озвучити' }).click();
  await page.waitForURL(/\/passports\/[^/]+\/view$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Про мене' })).toBeVisible();
  await expect(page.locator('.name')).toHaveText('Марійка');
  const speakButtons = page.locator('li.item button.speak');
  expect(await speakButtons.count()).toBeGreaterThan(20);
  await page.getByRole('button', { name: 'Озвучити: Пити сік через трубочку' }).click();
  await expect.poll(() => spoken).toEqual(['Пити сік через трубочку/uk-UA/uk-UA']);
  await page.getByRole('button', { name: 'Озвучити ім’я' }).click();
  await expect.poll(() => spoken.at(-1)).toBe('Мене звати Марійка. 7 років./uk-UA/uk-UA');
  await expectNoSeriousViolations(page);

  // Print preview: A4 sheets with coloured heading bands and large pictograms.
  await page.goto(`${editorUrl}/print`);
  const sheets = page.locator('.print-sheet');
  await expect(sheets.first()).toBeVisible();
  await expect(page.locator('.overflow-warning')).toHaveCount(0);
  await expect(sheets.first().locator('.p-title')).toHaveText('Про мене');
  await expect(sheets.first().locator('.p-name')).toHaveText('Марійка');
  await expect(sheets.first().locator('footer')).toContainText('ARASAAC');
  await expect(sheets.first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const bands = page.locator('.p-section .p-band');
  expect(await bands.count()).toBeGreaterThanOrEqual(6);
  const colours = await bands.evaluateAll((els) =>
    els.map((el) => getComputedStyle(el).backgroundColor),
  );
  expect(new Set(colours).size).toBe(6);
  const picture = page.locator('.p-picture').first();
  await expect(picture).toBeVisible();
  const box = (await picture.boundingBox())!;
  expect(box.width).toBeGreaterThan(60); // about 19 mm
  await expectNoSeriousViolations(page);

  // On paper: toolbar and header are hidden and the PDF has exactly as many pages as sheets.
  const count = await sheets.count();
  expect(count).toBeLessThanOrEqual(3);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-tools')).toBeHidden();
  await expect(page.locator('.app-header')).toBeHidden();
  await expect(page.locator('h1.sr-only')).toBeHidden();
  const pdf = await page.pdf({ format: 'A4', printBackground: true });
  expect(countPdfPages(pdf), 'PDF pages').toBe(count);
  await page.emulateMedia({ media: 'screen' });
});

for (const template of PASSPORT_TEMPLATES) {
  test(`the example «${template.title}» prints on at most two A4 sheets`, async ({ page }) => {
    await createFromTemplate(page, template.title);
    await page.getByRole('button', { name: 'Додати фото' }).click();
    const picker = page.getByRole('dialog', { name: 'Вибір символу' });
    await expect(picker.getByRole('tab', { name: 'Мої фото' })).toBeFocused();
    await picker.getByLabel('Файл із фото').setInputFiles({
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: COLOUR_PNG,
    });
    await picker.getByLabel('Підпис під символом').fill('Приклад');
    await picker.getByRole('button', { name: 'Зберегти і додати' }).click();
    await expect(picker).toBeHidden();
    await page.getByLabel('Ім’я або псевдонім').fill('Приклад');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Паспорт: Приклад');
    // Go straight to print, before the name debounce expires.
    await page.getByRole('link', { name: 'Друк на A4' }).click();
    await expect(page.locator('.p-name')).toHaveText('Приклад');
    await expect(page.locator('.p-photo')).toHaveCount(1);
    await expect(page.locator('.p-picture').first()).toBeVisible();
    await page.locator('.passport-page img').evaluateAll(async (images) => {
      await Promise.all(images.map((image) => (image as HTMLImageElement).decode()));
      await document.fonts.ready;
    });
    const sheets = page.locator('.print-sheet');
    await expect(sheets.first()).toBeVisible();
    await expect(page.locator('.overflow-warning')).toHaveCount(0);
    const count = await sheets.count();
    expect(count).toBeLessThanOrEqual(2);
    await page.emulateMedia({ media: 'print' });
    expect(
      await page
        .locator('.passport-page')
        .evaluateAll((pages) =>
          pages.every(
            (sheet) =>
              sheet.scrollHeight <= sheet.clientHeight + 1 &&
              sheet.scrollWidth <= sheet.clientWidth + 1,
          ),
        ),
    ).toBe(true);
    const pdf = await page.pdf({ format: 'A4', printBackground: true });
    expect(countPdfPages(pdf), 'PDF pages').toBe(count);
    // Firefox adds a blank page after each sheet of a flex column with a gap.
    await expect(page.locator('.sheets-preview')).toHaveCSS('display', 'block');
  });
}

test('duplicates and deletes a passport from the list', async ({ page }) => {
  await createFromTemplate(page);
  await page.getByLabel('Ім’я або псевдонім').fill('Марійка');
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  await page.getByRole('link', { name: '← Усі паспорти' }).click();
  await page.waitForURL(/\/passports$/);
  const cards = page.locator('.saved-card');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Марійка');

  await page.getByRole('button', { name: 'Дублювати паспорт «Марійка»' }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: 'Копію паспорта' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Марійка (копія)', exact: true })).toBeVisible();

  // The deletion asks first; cancel keeps both.
  await page.getByRole('button', { name: 'Видалити паспорт «Марійка (копія)»' }).click();
  const dialog = page.getByRole('dialog', { name: 'Видалити паспорт «Марійка (копія)»' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Скасувати' }).click();
  await expect(cards).toHaveCount(2);

  await page.getByRole('button', { name: 'Видалити паспорт «Марійка (копія)»' }).click();
  await dialog.getByRole('button', { name: 'Видалити', exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Марійка (копія)', exact: true })).toHaveCount(0);
});

test('backup keeps passports across delete-all and restore, and old backups still import', async ({
  page,
}) => {
  await createFromTemplate(page);
  await page.getByLabel('Ім’я або псевдонім').fill('Марійка');
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  const backupPath = (await download.path())!;
  const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
  expect(backup.schemaVersion).toBe(8);
  expect(backup.passports).toHaveLength(1);
  expect(backup.passports[0].name).toBe('Марійка');

  await page.getByRole('button', { name: 'Видалити всі дані' }).click();
  const eraseDialog = page.getByRole('dialog', { name: 'Видалити всі дані?' });
  await eraseDialog.getByLabel('Введіть ВИДАЛИТИ для підтвердження').fill('ВИДАЛИТИ');
  await eraseDialog.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();
  await page.goto('/passports');
  await expect(page.locator('.saved-card')).toHaveCount(0);

  await page.goto('/settings');
  const picker = page.locator('input[type="file"][aria-label="Файл резервної копії"]');
  await picker.setInputFiles(backupPath);
  const restore = page.getByRole('dialog', { name: 'Відновити дані' });
  await expect(restore).toContainText('паспортів дітей — 1');
  await restore.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(page.getByText('Дані відновлено.')).toBeVisible();
  await page.goto('/passports');
  await expect(page.getByRole('link', { name: 'Марійка', exact: true })).toBeVisible();

  // A backup made before passports existed (schema 5, no `passports`) restores without touching them.
  const old = { ...backup, schemaVersion: 5, passports: undefined };
  await page.goto('/settings');
  await picker.setInputFiles({
    name: 'old.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(old)),
  });
  const oldRestore = page.getByRole('dialog', { name: 'Відновити дані' });
  // Only what the file holds is listed.
  await expect(oldRestore).toContainText('У копії: ');
  await expect(oldRestore).not.toContainText('паспортів дітей —');
  await oldRestore.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(page.getByText('Дані відновлено.')).toBeVisible();
  await page.goto('/passports');
  await expect(page.locator('.saved-card')).toHaveCount(1);
});

test('deleting a symbol used in a passport says so, and keeps the text of the item', async ({
  page,
}) => {
  await createFromTemplate(page);
  const editorUrl = new URL(page.url()).pathname;
  await expect(page.locator('.picture-slot img').first()).toBeVisible();

  await page.goto('/symbols');
  await page.getByRole('button', { name: 'Видалити: музика' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.warning')).toContainText('в 1 паспорті');
  await dialog.getByRole('button', { name: 'Видалити й прибрати з паспортів' }).click();
  await expect(page.getByRole('button', { name: 'Видалити: музика' })).toHaveCount(0);

  await page.goto(editorUrl);
  const likes = page.getByRole('region', { name: 'Мені подобається' });
  await expect(likes.getByRole('textbox').first()).toHaveValue('Музика й пісеньки.');
  await expect(likes.locator('li.item').first().locator('.picture-slot img')).toHaveCount(0);
});

for (const theme of ['day', 'contrast'] as const) {
  test(`passport pages pass axe and fit narrow screens in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await createFromTemplate(page);
    const base = new URL(page.url()).pathname;
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    for (const [name, path, heading] of [
      ['list', '/passports', 'Паспорт дитини'],
      ['editor', base, 'Паспорт дитини'],
      ['view', `${base}/view`, 'Про мене'],
    ] as const) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expectNoSeriousViolations(page);
      for (const width of [320, 768, 1400]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await horizontalOverflow(page), `${name} @ ${width}px`).toBe(0);
      }
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${base}/print`);
    await expect(page.locator('.print-sheet').first()).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.setViewportSize({ width: 320, height: 760 });
    // The preview follows the screen with the next frame.
    await expect.poll(() => horizontalOverflow(page), { message: 'print @ 320px' }).toBe(0);
  });
}

test('a removed item can be put back in its place', async ({ page }) => {
  await createFromTemplate(page);
  const likes = page.getByRole('region', { name: 'Мені подобається' });
  const texts = () =>
    likes
      .locator('[id^="item-"]')
      .evaluateAll((all) => all.map((field) => (field as HTMLInputElement).value));
  await expect(likes.locator('li.item').first()).toBeVisible();
  const before = await texts();
  const pictures = await likes.locator('.picture-slot img').count();
  const restore = likes.getByRole('button', { name: /^Повернути видалений пункт/ });

  await likes.getByRole('button', { name: /^Видалити пункт 1 / }).click();
  await expect(likes.locator('li.item')).toHaveCount(before.length - 1);
  await expect(restore).toBeVisible();
  await expect(page.getByRole('button', { name: /^Повернути видалений пункт/ })).toHaveCount(1);
  // Deleting an empty item afterwards must not lose the filled one.
  await likes.getByRole('button', { name: /^Додати пункт/ }).click();
  await expect(likes.locator('li.item')).toHaveCount(before.length);
  await likes
    .getByRole('button', { name: new RegExp(`^Видалити пункт ${before.length} `) })
    .press('Enter');
  await expect(likes.locator('li.item')).toHaveCount(before.length - 1);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await restore.press('Enter');
  await expect.poll(texts).toEqual(before);
  await expect(likes.locator('.picture-slot img')).toHaveCount(pictures);
  await expect(likes.locator('[id^="item-"]').first()).toBeFocused();
  await expect(restore).toHaveCount(0);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await expect(likes.locator('li.item')).toHaveCount(before.length);
  await expect.poll(texts).toEqual(before);
});
