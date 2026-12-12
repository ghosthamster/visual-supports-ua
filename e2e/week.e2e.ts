import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';
import { launchKidScreen } from './kid-helpers';

async function checkAccessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  // Monday in the browser's local time zone.
  await page.clock.setFixedTime(await page.evaluate(() => new Date(2026, 11, 14, 9).getTime()));
});

test('create, label, copy and show independent days', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Тиждень/ }).click();
  await expect(page.getByLabel('Назва дошки')).toHaveValue('Тиждень');
  await expect(page.locator('.column:visible')).toHaveCount(5);
  await page.getByRole('button', { name: 'Додати картку' }).click();
  await page.getByRole('button', { name: /^Понеділок, 1\. Обрати/ }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await page.getByRole('button', { name: /^Картка 1/ }).click();
  await page.getByLabel('Підпис на цій дошці').fill('Випити води');
  await page.getByRole('button', { name: 'Готово', exact: true }).click();
  await page.getByLabel(/Нотатка на день/).fill('Взяти пляшку');
  await page.getByRole('button', { name: 'Копіювати день' }).click();
  await page.getByRole('checkbox', { name: 'Вівторок' }).check();
  await page.getByRole('checkbox', { name: 'Четвер' }).check();
  await page.getByRole('button', { name: 'Скопіювати' }).click();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Вівторок, 1 картка' })).toBeVisible();
  await checkAccessibility(page);
  await page.getByRole('link', { name: 'Показати дітям' }).click();
  await expect(page.locator('.day-nav')).toContainText('Понеділок');
  await expect(page.locator('.note')).toHaveText('Взяти пляшку');
  await checkAccessibility(page);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.day-nav')).toContainText('Вівторок');
  await page.getByRole('button', { name: /Випити води/ }).click();
  await expect(page.locator('.celebration-overlay')).toBeVisible();
  await page.getByRole('button', { name: 'Попередній день' }).click();
  await expect(page.locator('button.symbol-card')).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await page.getByRole('button', { name: 'Наступний день' }).click();
  await expect(page.locator('button.symbol-card')).toHaveAttribute('aria-pressed', 'true');
});

test('360×640 editor shows a single day and keyboard moves focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/board/new/week');
  await page.getByRole('button', { name: 'Пн–Нд' }).click();
  await expect(page.locator('.day-tab:visible')).toHaveCount(7);
  await expect(page.locator('.column:visible')).toHaveCount(1);
  await page.getByRole('button', { name: 'Понеділок, 0 карток' }).press('ArrowLeft');
  await expect(page.getByRole('button', { name: 'Неділя, 0 карток' })).toBeFocused();
  await page.getByRole('button', { name: 'Додати картку' }).click();
  await expect(page.getByRole('button', { name: 'Неділя, 1 картка' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await horizontalOverflow(page)).toBe(0);
  await checkAccessibility(page);
  await page.getByRole('button', { name: 'Понеділок, 0 карток' }).click();
  await expect(page.locator('button.symbol-card:visible')).toHaveCount(0);
});

test('kid screen opens the local day with the phone layout and reduced motion', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(await page.evaluate(() => new Date(2026, 11, 20, 9).getTime()));
  const title = 'Тиждень дозвілля';
  await page.goto('/templates');
  await page.locator('.template-tile').filter({ hasText: title }).click();
  await expect(page.getByRole('button', { name: 'Неділя, 2 картки' })).toHaveAttribute(
    'aria-current',
    'date',
  );
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: 'Додати дошку «' + title + '»' }).click();
  await launchKidScreen(page, 1);
  await page.getByRole('button', { name: title }).click();
  await page.waitForURL(/\/show\?from=kid$/);
  await expect(page.locator('.day-nav')).toContainText('Неділя');
  await expect(page.locator('.symbol-card.is-reduced-motion img')).toHaveCount(2);
  await expect(page.locator('.symbol-card img').first()).toBeInViewport();
  await expect(page.locator('a')).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBe(0);
});

test('gallery and A4 landscape preview keep all 56 cards on one sheet', async ({ page }) => {
  await page.goto('/templates');
  await page.locator('.template-tile').filter({ hasText: 'Шкільний тиждень' }).click();
  await expect(page.getByRole('button', { name: 'Понеділок, 3 картки' })).toBeVisible();
  await page.getByRole('button', { name: 'Пн–Нд' }).click();
  const copy = async (targets: string[]) => {
    await page.getByRole('button', { name: 'Копіювати день' }).click();
    for (const name of targets) await page.getByRole('checkbox', { name }).check();
    await page.getByRole('button', { name: 'Скопіювати' }).click();
  };
  // Use the public import flow for a dense schedule with long captions.
  await copy(['Субота', 'Неділя']);
  await page.getByRole('button', { name: 'Поділитися', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Завантажити файл/ }).click();
  const file = await download;
  const data = JSON.parse(await readFile(await file.path(), 'utf8'));
  data.board.days = data.board.days.map(() => ({ count: 8, note: 'я'.repeat(60) }));
  data.board.items = Array.from({ length: 56 }, () => ({
    ...data.board.items[0],
    label: 'Довгий підпис '.repeat(12),
  }));
  data.board.title = 'Тиждень '.repeat(20);
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({
    name: 'week.vsboard.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.getByRole('button', { name: /Зберегти/ }).click();
  await page.getByRole('link', { name: 'Друк', exact: true }).click();
  await expect(page.locator('.sheet--landscape')).toHaveCount(1);
  await expect(page.locator('.print-day')).toHaveCount(7);
  await expect(page.locator('.week-card img')).toHaveCount(56);
  await expect(page.locator('.print-attribution')).toContainText('ARASAAC');
  await checkAccessibility(page);
  await page.emulateMedia({ media: 'print' });
  const body = page.locator('.sheet-body');
  expect(
    await body.evaluate(
      (el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
    ),
  ).toBe(true);
  expect(
    await page
      .locator('.week-card img')
      .evaluateAll((images) => images.every((img) => img.getBoundingClientRect().height >= 38)),
  ).toBe(true);
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  expect(pdf).toMatch(/\/MediaBox\s*\[0 0 84\d[^ ]* 59\d/);
});
