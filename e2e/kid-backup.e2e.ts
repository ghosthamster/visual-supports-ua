import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, test } from './fixtures';
import { exitAsAdult, launchKidScreen } from './kid-helpers';

async function merge(page: Page, file: string): Promise<void> {
  await page.goto('/settings');
  await page.locator('input[type="file"][aria-label="Файл резервної копії"]').setInputFiles(file);
  const dialog = page.getByRole('dialog', { name: 'Відновити дані' });
  await expect(dialog).toContainText('плиток дитячого екрана — 2');
  await dialog.getByRole('button', { name: 'Об’єднати' }).click();
}

test('a backup brings the child screen to an empty device and leaves a chosen one alone', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  const title = await page.getByLabel('Назва дошки').inputValue();
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: `Додати дошку «${title}»` }).click();
  await page.getByRole('button', { name: /Додати таймер · 5 хв/ }).click();
  await expect(page.locator('.selected-item')).toHaveCount(2);

  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  const file = (await download.path())!;
  const saved = JSON.parse(await readFile(file, 'utf8'));
  expect(saved.schemaVersion).toBe(10);
  expect(saved.kidHome.tiles).toHaveLength(2);

  await page.getByRole('button', { name: 'Видалити всі дані' }).click();
  const erase = page.getByRole('dialog', { name: 'Видалити всі дані?' });
  await erase.getByLabel('Введіть ВИДАЛИТИ для підтвердження').fill('ВИДАЛИТИ');
  await erase.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();

  await merge(page, file);
  await expect(page.getByText('Плитки дитячого екрана теж відновлено.')).toBeVisible();
  await page.goto('/kid/setup');
  await launchKidScreen(page, 2);
  await expect(page.getByRole('button', { name: title })).toBeVisible();
  await exitAsAdult(page);

  // This device now has a choice of its own.
  await page.getByRole('button', { name: `Прибрати дошку «${title}»` }).click();
  await expect(page.locator('.selected-item')).toHaveCount(1);
  await merge(page, file);
  await expect(page.getByText('лишилися ті, що були на цьому пристрої')).toBeVisible();
  await page.goto('/kid/setup');
  await expect(page.locator('.selected-item')).toHaveCount(1);
});
