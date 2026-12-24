import { damagedLabels, expect, horizontalOverflow, test } from './fixtures';

const BOARDS = [
  { search: 'загубилася', title: 'Якщо я загубився', steps: 6 },
  { search: 'сирена вночі', title: 'Нічна тривога', steps: 7 },
  { search: 'хвилина мовчання', title: 'Хвилина мовчання', steps: 6 },
  { search: 'міна', title: 'Незнайомий предмет', steps: 5 },
  { search: 'Пасха', title: 'Великдень', steps: 6 },
];

/** Four cards of the usual size fit on an A4 sheet. */
const SHEETS = 2;

for (const { search, title, steps } of BOARDS) {
  test(`«${title}»: found, shown on a phone and printed on two sheets`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/templates');
    await page.getByRole('searchbox', { name: 'Пошук готових дошок' }).fill(search);
    await page.locator('.template-tile').filter({ hasText: title }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await expect(page.getByLabel('Назва дошки')).toHaveValue(title);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    const board = page.url().replace(/\/edit$/, '');

    await page.getByRole('link', { name: 'Показати дитині' }).click();
    const dialog = page.getByRole('dialog', { name: /Режим показу/ });
    await expect(dialog.locator('.card-label')).toHaveCount(steps);
    expect(await damagedLabels(page, '.card-label')).toEqual([]);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await page.goto(`${board}/print`);
    await expect(page.locator('app-print-sheet').first()).toBeVisible();
    await expect(page.locator('app-print-sheet .card-label')).toHaveCount(steps);
    expect(await damagedLabels(page, 'app-print-sheet .card-label')).toEqual([]);
    await expect(page.locator('app-print-sheet')).toHaveCount(SHEETS);
    await page.emulateMedia({ media: 'print' });
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(SHEETS);
  });
}
