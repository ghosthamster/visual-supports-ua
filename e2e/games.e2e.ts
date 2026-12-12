import type { Locator, Page } from '@playwright/test';
import { findCardSetPreset } from '../src/app/features/card-sets/card-sets.data';
import { expect, test } from './fixtures';

const food = findCardSetPreset('food')!.labels;
const play = (page: Page) => page.getByRole('button', { name: 'Почати гру' });
const dialog = (page: Page) => page.getByRole('dialog');

async function setup(page: Page, title: string) {
  await page.goto('/games');
  await page.getByRole('button', { name: title, exact: true }).click();
}

async function binFor(card: Locator) {
  const label = await card.getAttribute('aria-label');
  return food.includes(label!) ? 0 : 1;
}

test('memory plays offline after setup, keeps matches visible and reshuffles', async ({ page }) => {
  await setup(page, 'Знайди пару');
  await page.getByLabel('Кількість пар').selectOption({ label: '2' });
  await expect(play(page)).toBeEnabled();
  // Simulate revisiting without ARASAAC, then lose connectivity completely.
  await page.route('https://static.arasaac.org/**', (route) => route.abort());
  await page.reload();
  await expect(play(page)).toBeEnabled();
  await page.context().setOffline(true);
  await play(page).click();
  const board = dialog(page);
  const cards = board.locator('.card');
  await expect(cards).toHaveCount(4);
  await expect(board.locator('img')).toHaveCount(0);
  for (let i = 1; i < 4; i++) {
    await cards.first().click();
    await cards.nth(i).click();
    await expect(cards.nth(i)).not.toHaveClass(/back/);
    if (await board.locator('.found').count()) break;
    await expect(board.getByText('Спробуй ще раз')).toBeVisible();
  }
  await expect(board.locator('.found')).toHaveCount(2);
  await board.locator('.back').first().click();
  await expect(board.locator('.back')).toHaveCount(1);
  await board.locator('.back').first().click();
  await expect(board.locator('.found')).toHaveCount(4);
  await expect
    .poll(() =>
      board
        .locator('img')
        .evaluateAll((images) => images.every((img) => (img as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true);
  await board.getByRole('button', { name: 'Ще раз' }).click();
  await expect(board.locator('.back')).toHaveCount(4);
  await cards.first().click();
  await board.getByRole('button', { name: /Скинути прогрес/ }).dblclick();
  await expect(board.locator('.back')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(play(page)).toBeFocused();
});

test('odd one out uses the selected outsider category and allows another try', async ({ page }) => {
  await setup(page, 'Що зайве?');
  await page.getByLabel('Кількість малюнків').selectOption({ label: '4' });
  await page.getByLabel('Зайвий малюнок').selectOption('category:animals');
  await page.getByLabel('Підписи під малюнками').uncheck();
  await page.getByLabel('Озвучувати після натискання').check();
  await page.reload();
  await expect(page.getByLabel('Зайвий малюнок')).toHaveValue('category:animals');
  await expect(page.getByLabel('Озвучувати після натискання')).toBeChecked();
  await play(page).click();
  const cards = dialog(page).locator('.card');
  await expect(cards).toHaveCount(4);
  await expect(cards.locator('span')).toHaveCount(0);
  const groups = await Promise.all((await cards.all()).map(binFor));
  expect(groups.filter(Boolean)).toHaveLength(1);
  await cards.nth(groups.indexOf(0)).click();
  await expect(dialog(page).getByText('Спробуй ще раз')).toBeVisible();
  await cards.nth(groups.indexOf(1)).click();
  await expect(dialog(page).getByText(/Готово!/)).toBeVisible();
});

test('sort from start to finish using only the keyboard', async ({ page }) => {
  await page.goto('/games');
  const tabTo = async (control: Locator) => {
    for (let i = 0; i < 32; i++) {
      await page.keyboard.press('Tab');
      if (await control.evaluate((el) => el === document.activeElement)) return;
    }
    throw new Error('Tab did not reach ' + control);
  };
  await tabTo(page.getByRole('button', { name: 'Розклади по групах' }));
  await page.keyboard.press('Enter');
  await expect(play(page)).toBeEnabled();
  await tabTo(play(page));
  await page.keyboard.press('Enter');
  const board = dialog(page);
  const card = board.locator('.movable');
  await expect(card).toBeVisible();
  await page.keyboard.press('Tab');
  for (let i = 0; i < 4; i++) {
    await expect(card).toBeFocused();
    const index = await binFor(card);
    await page.keyboard.press('Space');
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    if (index) await page.keyboard.press('Tab');
    await expect(board.locator('.bin').nth(index)).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(board.getByRole('button', { name: 'Ще раз' })).toBeFocused();
});

test('sorting supports dragging, tapping and three bins on a tablet', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await setup(page, 'Розклади по групах');
  await page.getByLabel('Кількість груп').selectOption({ label: '3' });
  await play(page).click();
  const board = dialog(page);
  const card = board.locator('.movable');
  const bins = board.locator('.bin');
  await expect(bins).toHaveCount(3);
  for (let i = 0; i < 6; i++) {
    const label = await card.getAttribute('aria-label');
    const bin = findCardSetPreset('animals')!.labels.includes(label!) ? 2 : await binFor(card);
    if (i === 0) {
      await card.dragTo(bins.nth(bin));
    } else {
      await card.click();
      await bins.nth(bin).click();
    }
    if (i < 5) await expect(card).not.toHaveAttribute('aria-label', label!);
  }
  await expect(board.getByText(/Готово!/)).toBeVisible();
});

test('receptive prompt can be repeated and answered from six pictures', async ({ page }) => {
  await setup(page, 'Покажи…');
  await page.getByLabel('Кількість малюнків').selectOption({ label: '6' });
  await play(page).click();
  const board = dialog(page);
  const prompt = await board.getByRole('heading').innerText();
  const word = prompt.match(/Покажи «(.+)»/)![1];
  await board.getByRole('button', { name: 'Повторити' }).click();
  await expect(board.getByRole('heading')).toHaveText(prompt);
  await expect(board.locator('.card')).toHaveCount(6);
  await board.getByRole('button', { name: word, exact: true }).click();
  await expect(board.getByText(/Готово!/)).toBeVisible();
});

test('custom picks survive a reload and missing choices prevent play', async ({ page }) => {
  await setup(page, 'Знайди пару');
  await page.getByLabel('Джерело малюнків').selectOption('custom');
  await expect(play(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByLabel('Підпис під символом').fill('Напій');
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: 'Прибрати «Напій»' }).click();
  await expect(page.locator('.remove')).toHaveCount(0);
  await expect(play(page)).toBeDisabled();
});

test('kid tile starts the prepared game without revealing setup and exits to kid home', async ({
  page,
}) => {
  await setup(page, 'Що зайве?');
  await expect(play(page)).toBeEnabled();
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: 'Додати ігри' }).click();
  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  await page.getByRole('button', { name: 'Ігри', exact: true }).click();
  await expect(dialog(page).getByRole('heading')).toHaveText('Що зайве?');
  await expect(page.locator('.options, .app-header')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/kid$/);
});

test('tablet targets stay large with eight pairs and reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1024, height: 768 });
  await setup(page, 'Знайди пару');
  await page.getByLabel('Кількість пар').selectOption({ label: '8' });
  await expect(play(page)).toBeEnabled();
  await expect(play(page)).toBeInViewport({ ratio: 1 });
  await play(page).click();
  const board = dialog(page);
  await expect(board.locator('.card')).toHaveCount(16);
  await board.locator('.card').first().click();
  await expect(board.locator('img')).toHaveCount(1);
  expect(
    await board.getByRole('button').evaluateAll((buttons) =>
      buttons.every((button) => {
        const { width, height } = button.getBoundingClientRect();
        return width >= 64 && height >= 64;
      }),
    ),
  ).toBe(true);
  expect(
    await board.locator('.stage').evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeLessThanOrEqual(1);
});
