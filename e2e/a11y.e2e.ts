import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const THEME_STORAGE_KEY = 'vs-ua-theme';
const THEMES = ['day', 'night'] as const;

async function expectNoSeriousViolations(page: Page, skip: string[] = []): Promise<void> {
  const builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
    'best-practice',
  ]);
  for (const selector of skip) builder.exclude(selector);
  const { violations } = await builder.analyze();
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

async function openEditorWithCards(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

for (const theme of THEMES) {
  test.describe(`axe, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [THEME_STORAGE_KEY, theme],
      );
    });

    const pages: [string, string, string][] = [
      ['library', '/', 'Мої дошки'],
      ['activities', '/activities', 'Завдання'],
      ['card sets', '/sets', 'Набори карток'],
      ['card set «Прохання»', '/sets/requests', 'Прохання'],
      ['themes', '/themes', 'Порівняння тем оформлення'],
      ['timer', '/timer', 'Таймер'],
      ['settings', '/settings', 'Налаштування'],
    ];
    for (const [name, url, heading] of pages) {
      test(name, async ({ page }) => {
        await page.goto(url);
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expectNoSeriousViolations(page);
      });
    }

    test('board editor', async ({ page }) => {
      await openEditorWithCards(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    test('symbol picker with search results', async ({ page }) => {
      await openEditorWithCards(page);
      await page.getByRole('button', { name: /^Картка 1\b/ }).click();
      await page
        .getByRole('dialog', { name: 'Картка 1' })
        .getByRole('button', { name: 'Обрати символ' })
        .click();
      const picker = page.getByRole('dialog', { name: 'Вибір символу' });
      await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
      await expect(picker.locator('[data-tile^="search:"]').first()).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('running visual timer', async ({ page }) => {
      await page.goto('/timer');
      await page.getByRole('button', { name: 'обід', exact: true }).click();
      await page.getByRole('button', { name: 'Запустити таймер' }).click();
      const dialog = page.getByRole('dialog', { name: /Таймер/ });
      await expect(dialog.getByRole('timer')).toBeVisible();
      await expectNoSeriousViolations(page);
    });
  });
}
