import type { Page } from '@playwright/test';
import { DEFAULT_CONFIG, STORAGE_KEY } from '../src/app/features/games/game-config';
import { expect, horizontalOverflow, test } from './fixtures';
import { launchKidScreen } from './kid-helpers';
import { storeSchedule } from './own-schedule';

// «Що спочатку?» with the teacher's own schedules.

const TITLE = 'Як ми миємо посуд';
const DISHES = [
  { label: 'Беру губку', photo: true },
  { label: 'Наливаю засіб', photo: true },
  { label: 'Мию тарілку', photo: true },
  { label: 'Витираю насухо' },
];
const play = (page: Page) => page.getByRole('button', { name: 'Почати гру' });
const mine = (page: Page) => page.getByRole('group', { name: 'Мої розклади' });
const readSettings = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).sequence, STORAGE_KEY);

async function openSetup(page: Page) {
  await page.goto('/games');
  await page.getByRole('button', { name: 'Що спочатку?', exact: true }).click();
}

/** Only the teacher's schedule is left to play. */
async function chooseDishes(page: Page) {
  await openSetup(page);
  await storeSchedule(page, 'dishes', TITLE, DISHES);
  await page.reload();
  await mine(page).getByLabel(TITLE).check();
  await page.getByLabel('Усі по черзі').uncheck();
}

async function placeAll(page: Page, labels: string[]) {
  const board = page.getByRole('dialog');
  for (const [i, label] of labels.entries()) {
    await board.getByRole('button', { name: label, exact: true }).click();
    await board.locator('.slot').nth(i).click();
    await expect(board.locator('.slot').nth(i)).toHaveAttribute('aria-label', `${i + 1} ${label}`);
  }
}

test('without a schedule the setup says how to make one', async ({ page }) => {
  await openSetup(page);
  await expect(page.getByText(/складіть розклад, де від 3 до 8 кроків/)).toBeVisible();
  await expect(mine(page)).toHaveCount(0);
  await expect(play(page)).toBeEnabled();
  await page.getByRole('link', { name: 'Створити розклад' }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  // Its five places are still empty, so it is not offered yet.
  await openSetup(page);
  await expect(page.getByRole('link', { name: 'Створити розклад' })).toBeVisible();
});

test('a teacher’s schedule with photos is played in its own strict order', async ({ page }) => {
  await chooseDishes(page);
  // One tap is enough: the ready ones are listed, and none of them is ticked.
  await expect(
    page.getByRole('group', { name: 'Вибір послідовностей' }).getByRole('checkbox', {
      checked: true,
    }),
  ).toHaveCount(0);
  await page.getByLabel('Підписи під малюнками').uncheck();
  await page.reload();
  await expect(mine(page).getByLabel(TITLE)).toBeChecked();
  await play(page).click();
  const board = page.getByRole('dialog');
  await expect(board.getByRole('heading')).toHaveText(TITLE);
  await expect(board.locator('.movable img')).toHaveCount(3);
  await expect
    .poll(() =>
      board
        .locator('.movable img')
        .evaluateAll((images) => images.every((img) => (img as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true);
  // Captions are off; the step without a picture still says what it is.
  await expect(board.locator('.movable .caption')).toHaveText(['Витираю насухо']);
  await board.getByRole('button', { name: 'Мию тарілку', exact: true }).click();
  await board.locator('.slot').first().click();
  await expect(board.getByText('Спробуй ще раз', { exact: true })).toBeVisible();
  await placeAll(
    page,
    DISHES.map(({ label }) => label),
  );
  await expect(board.getByRole('button', { name: 'Ще раз' })).toBeVisible();
  await expect(board.getByRole('group', { name: 'Готово!' })).toBeFocused();
});

test('own schedules go first, then the ready sequences', async ({ page }) => {
  await openSetup(page);
  await storeSchedule(page, 'dishes', TITLE, DISHES);
  await page.reload();
  await mine(page).getByLabel(TITLE).check();
  await play(page).click();
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText(TITLE);
  await placeAll(
    page,
    DISHES.map(({ label }) => label),
  );
  await page.getByRole('button', { name: 'Наступна' }).click();
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText('Мию руки');
});

test('a changed or deleted schedule leaves the other settings as they were', async ({ page }) => {
  await chooseDishes(page);
  await page.getByLabel('Кількість кроків').selectOption({ label: 'Перші 3' });
  await storeSchedule(page, 'dishes', 'Мию посуд сам', DISHES.slice(1));
  await page.reload();
  await expect(mine(page).getByLabel('Мию посуд сам')).toBeChecked();
  await play(page).click();
  await expect(page.getByRole('dialog').locator('.slot')).toHaveCount(3);
  await page.keyboard.press('Escape');

  await storeSchedule(page, 'dishes', TITLE, DISHES.slice(2));
  await page.reload();
  await expect(play(page)).toBeDisabled();
  await expect(page.getByText(/Обраний розклад видалено або в ньому вже не/)).toBeVisible();
  await expect(page.getByLabel('Кількість кроків')).toHaveValue(/3/);
  await page.getByLabel('Усі по черзі').check();
  await expect(play(page)).toBeEnabled();
  expect(await readSettings(page)).toMatchObject({ all: true, own: ['dishes'] });
});

test('the child screen’s game tile plays the own sequence', async ({ page }) => {
  await chooseDishes(page);
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: 'Додати ігри' }).click();
  await launchKidScreen(page, 1);
  await page.locator('.kid-tile').click();
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText(TITLE);
  await expect(page.getByRole('dialog').locator('.slot')).toHaveCount(4);
});

test('a picture that was never downloaded is played as words, and never holds the game', async ({
  page,
}) => {
  await openSetup(page);
  await storeSchedule(page, 'dishes', TITLE, DISHES);
  // The first step's picture has only its address, and nothing answers.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onsuccess = () => {
          const tx = open.result.transaction('symbols', 'readwrite');
          tx.objectStore('symbols').put({
            id: 'photo:dishes-0',
            source: 'arasaac',
            sourceId: '2248',
            labelUk: 'губка',
            keywords: [],
            attribution: '',
            imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
          });
          tx.oncomplete = () => (open.result.close(), resolve());
        };
      }),
  );
  await page.route('https://static.arasaac.org/**', (route) =>
    route.request().url().includes('/2248/') ? route.abort() : undefined,
  );
  await page.reload();
  await mine(page).getByLabel(TITLE).check();
  await page.getByLabel('Підписи під малюнками').uncheck();
  await page.reload();
  // The ready sequences are still waiting for their pictures.
  await play(page).click();
  const cards = page.getByRole('dialog').locator('.movable');
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({ hasText: 'Беру губку' })).toBeVisible();
  await expect(cards.locator('img')).toHaveCount(2);
});

test('many schedules: the latest are listed, the rest on request', async ({ page }) => {
  await openSetup(page);
  for (let i = 1; i <= 8; i++) await storeSchedule(page, 'plan-' + i, 'План ' + i, DISHES);
  await page.reload();
  const boxes = mine(page).getByRole('checkbox');
  await expect(boxes).toHaveCount(6);
  await page.getByRole('button', { name: 'Показати ще 2' }).press('Enter');
  await expect(boxes).toHaveCount(8);
  await expect(boxes.nth(6)).toBeFocused();
});

for (const [width, height] of [
  [320, 568],
  [320, 640],
  [360, 740],
  [390, 844],
  [740, 360],
  [820, 1180],
  [1280, 800],
]) {
  test(`eight steps with long captions fit ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openSetup(page);
    const steps = [
      'Відкриваю кран',
      'Беру губку',
      'Наливаю засіб для миття посуду на губку',
      'Мию тарілку',
      'Споліскую водою',
      'Закриваю кран',
      'Витираю рушником',
      'Ставлю на місце',
    ].map((label, i) => ({ label, photo: i !== 5 }));
    await storeSchedule(page, 'long', 'Як ми миємо посуд після обіду', steps);
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_CONFIG,
        game: 'sequence',
        sequence: { ...DEFAULT_CONFIG.sequence, all: false, own: ['long'] },
      }),
    ] as const);
    await page.reload();
    await expect(mine(page).getByLabel('Як ми миємо посуд')).toBeChecked();
    expect(await horizontalOverflow(page)).toBe(0);
    if (process.env['SHOTS']) {
      await page.screenshot({ path: `${process.env['SHOTS']}/setup-${width}.png`, fullPage: true });
    }
    await play(page).click();
    const cards = page.getByRole('dialog').locator('.card');
    await expect(cards).toHaveCount(16);
    await page.getByRole('dialog').getByRole('button', { name: 'Беру губку' }).click();
    await page.getByRole('dialog').locator('.slot').nth(1).click();
    if (process.env['SHOTS']) {
      await page.screenshot({ path: `${process.env['SHOTS']}/play-${width}.png` });
    }
    const small = await cards.evaluateAll((all) =>
      all.flatMap((card) => {
        const { left, right, top, bottom } = card.getBoundingClientRect();
        const inside =
          left >= 0 &&
          right <= innerWidth &&
          top >= 0 &&
          bottom <= innerHeight &&
          right - left >= 44;
        const caption = card.querySelector('.caption')?.getBoundingClientRect();
        const whole = !caption || (caption.top >= top && caption.bottom <= bottom);
        return inside && whole && bottom - top >= 44 && card.scrollHeight <= card.clientHeight + 2
          ? []
          : [`${card.ariaLabel}: ${right - left}×${bottom - top}, ${card.scrollHeight}`];
      }),
    );
    expect(small).toEqual([]);
  });
}
