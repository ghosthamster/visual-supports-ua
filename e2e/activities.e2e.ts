import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';

async function start(page: Page, activity: string) {
  await page.goto('/activities');
  await page.getByLabel('Замінити малюнки набором').selectOption('school-day');
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await page.getByRole('button', { name: activity, exact: true }).click();
}

async function order(page: Page) {
  return page
    .locator('.worksheet img')
    .evaluateAll((images) =>
      images.map((image) => image.closest('app-activity-picture')!.getAttribute('data-symbol')),
    );
}

async function checkPrint(page: Page, count: number) {
  const sheets = page.locator('.print-sheet');
  await expect(sheets).toHaveCount(count);
  const preview = await order(page);
  expect(preview.length).toBeGreaterThan(0);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.controls')).toBeHidden();
  await expect(page.locator('.toolbar')).toBeHidden();
  await expect(sheets).toHaveCount(count);
  expect(await order(page)).toEqual(preview);
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page
        .locator('.worksheet img')
        .evaluateAll((images) =>
          images.every((image) => (image as HTMLImageElement).naturalWidth > 0),
        ),
    )
    .toBe(true);
  for (const sheet of await sheets.all()) {
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(sheet.locator('.attribution-text')).toContainText('ARASAAC');
    expect(
      await sheet.evaluate((el) => {
        const body = el.querySelector('.sheet-body')!;
        return (
          body.scrollHeight <= body.clientHeight + 1 &&
          body.scrollWidth <= body.clientWidth + 1 &&
          [...el.querySelectorAll('img')].every((img) => img.height > 30 && img.width > 30)
        );
      }),
    ).toBe(true);
  }
}

test('matching pairs, word column, saved seed and print', async ({ page }) => {
  await start(page, 'Знайди пару');
  await page.getByLabel('Кількість пар').selectOption({ label: '8' });
  await expect(page.locator('.pair')).toHaveCount(8);
  const original = await order(page);
  expect(original).toHaveLength(16);
  expect(original.every((name, i) => i % 2 || name !== original[i + 1])).toBe(true);
  await page.getByRole('button', { name: 'Перемішати ще раз' }).click();
  await expect.poll(() => order(page)).not.toEqual(original);
  await page.getByLabel('Назва завдання').fill('Мій день');
  await page.getByLabel('Праворуч лише слова').check();
  await page.getByLabel('Підписи під малюнками').uncheck();
  await expect(page.locator('.pair strong')).toHaveCount(8);
  const shuffled = await order(page);
  await page.reload();
  await expect(page.locator('.worksheet h2')).toHaveText('Мій день');
  await expect(page.locator('.pair strong')).toHaveCount(8);
  await expect(page.locator('.pair app-activity-picture span')).toHaveCount(0);
  await expect.poll(() => order(page)).toEqual(shuffled);
  await checkPrint(page, 1);
});

test('lotto prints six different 4×4 boards and a sheet of calling cards', async ({ page }) => {
  await start(page, 'Лото');
  await page.getByLabel('Кількість полів').selectOption({ label: '6' });
  await page.getByLabel('Розмір поля').selectOption({ label: '4 × 4' });
  const boards = page.locator('.board');
  await expect(boards).toHaveCount(6);
  await expect(boards.first().locator('img')).toHaveCount(16);
  const ids = await boards.evaluateAll((els) =>
    els.map((el) =>
      [...el.querySelectorAll('app-activity-picture')].map((item) =>
        item.getAttribute('data-symbol'),
      ),
    ),
  );
  expect(new Set(ids.map((items) => items.join('|'))).size).toBe(6);
  await expect(page.locator('.calls .cut')).toHaveCount(new Set(ids.flat()).size);
  await expect(page.locator('.crop-mark')).toHaveCount(4);
  await checkPrint(page, 7);
});

test('sorting prints named categories with optional saved pictures and a cut strip', async ({
  page,
}) => {
  await start(page, 'Сортування');
  await page.getByLabel('Кількість категорій').selectOption({ label: '3' });
  await page.getByLabel('Категорія 1', { exact: true }).fill('Напої');
  await page.getByRole('button', { name: 'Вибрати малюнок для категорії 1' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(page.locator('.column img')).toBeVisible();
  await page.reload();
  await expect(page.locator('.column')).toHaveCount(3);
  await expect(page.locator('.column').first()).toContainText('Напої');
  await expect(page.locator('.column img')).toHaveCount(1);
  await expect(page.locator('.strip .cut')).toHaveCount(6);
  await expect(page.locator('.crop-mark')).toHaveCount(4);
  await checkPrint(page, 1);
});

test('find the same prints one target among five options in each row', async ({ page }) => {
  await start(page, 'Знайди такий самий');
  await page.getByLabel('Варіантів у рядку').selectOption({ label: '5' });
  await page.getByLabel('Кількість рядків').selectOption({ label: '6' });
  await page.getByLabel('Підписи під малюнками').check();
  await expect(page.locator('.find')).toHaveCount(6);
  for (const row of await page.locator('.find').all()) {
    const [target, ...choices] = await row
      .locator('img')
      .evaluateAll((images) =>
        images.map((img) => img.closest('app-activity-picture')!.getAttribute('data-symbol')),
      );
    expect(choices).toHaveLength(5);
    expect(choices.filter((item) => item === target)).toHaveLength(1);
  }
  await checkPrint(page, 1);
});

test('insufficient pictures disable printing, and the picker restores a usable sheet', async ({
  page,
}) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Очистити', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeDisabled();
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByLabel('Підпис під символом').fill('Напій');
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole('button', { name: 'Прибрати «Напій»' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Прибрати «Напій»' })).toBeVisible();
  await page.getByLabel('Замінити малюнки набором').selectOption('food');
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeEnabled();
});

test('navigation and worksheet preview fit phone and tablet widths in high contrast', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('vs-ua-theme', 'contrast'));
  await page.goto('/');
  await page.getByRole('link', { name: 'Завдання' }).click();
  await expect(page.locator('.print-sheet')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 360, 640, 781, 801, 880, 960, 1024, 1100, 1151]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => horizontalOverflow(page), { message: String(width) }).toBe(0);
    await expect
      .poll(
        () =>
          page
            .locator('.main-nav > a:visible, .nav-more-trigger:visible, .theme-trigger, .print-sheet')
            .evaluateAll((elements) =>
              elements.every((el) => el.getBoundingClientRect().right <= innerWidth + 1),
            ),
        { message: String(width) },
      )
      .toBe(true);
  }
  await checkPrint(page, 1);
});

test('uses the app letter case and opens the print dialog for the current worksheet', async ({
  page,
}) => {
  await page.goto('/settings');
  await page.getByLabel('Регістр літер').selectOption('upper');
  await page.getByRole('button', { name: 'Зберегти налаштування' }).click();
  await expect(page.getByText('Налаштування збережено.')).toBeVisible();
  await page.getByRole('link', { name: 'Завдання' }).click();
  await expect(page.locator('.worksheet h2')).toHaveText('ЗНАЙДИ ПАРУ');
  await page.getByLabel('Праворуч лише слова').check();
  const word = page.locator('.pair strong').first();
  await expect(word).toHaveText(/^[А-ЯІЇЄҐ]+$/u);
  await page.evaluate(() => {
    window.print = () => {
      document.title = 'Друк завдання';
    };
  });
  await page.getByRole('button', { name: 'Друкувати' }).click();
  await expect(page).toHaveTitle('Друк завдання');
});
