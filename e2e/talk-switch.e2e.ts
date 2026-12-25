import type { Locator, Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { expect, horizontalOverflow, test } from './fixtures';
import { exitAsAdult, launchKidScreen } from './kid-helpers';
import { storeSchedule } from './own-schedule';
import { storeTalkBoards, talkBoard } from './talk-helpers';

/** In show mode a child goes from one communication board to another, and the sentence stays. */

const core = talkBoard(
  'core',
  'Базові слова',
  [{ label: 'я хочу', symbolId: 'photo:pictures-0' }, 'ще', 'стоп'],
  { createdAt: 1 },
);
const food = talkBoard(
  'food',
  'Їжа',
  [{ label: 'яблуко', symbolId: 'photo:pictures-1' }, 'суп', 'хліб'],
  { createdAt: 2 },
);
const games = talkBoard('games', 'Ігри', ['мʼяч', 'лялька'], { createdAt: 3, sentence: false });

async function store(page: Page, ...boards: ReturnType<typeof talkBoard>[]) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  await storeSchedule(page, 'pictures', 'Малюнки', [
    { label: 'я хочу', photo: true },
    { label: 'яблуко', photo: true },
  ]);
  await storeTalkBoards(page, ...boards);
}

const show = (page: Page) => page.getByRole('dialog', { name: /^Режим показу/ });
const picker = (page: Page) => page.getByRole('dialog', { name: 'Дошки', exact: true });
const opener = (page: Page) => page.getByRole('button', { name: 'Інші дошки' });
const word = (page: Page, label: string) =>
  show(page).locator('.grid').getByRole('button', { name: label, exact: true });
const words = (page: Page) => page.locator('app-talk-show .word');
const centre = async (target: Locator) => {
  const { x, y, width, height } = (await target.boundingBox())!;
  return [x + width / 2, y + height / 2] as const;
};

/** Waits before and after: a second tap on the same place too soon belongs to a burst. */
async function goTo(page: Page, title: string) {
  await page.waitForTimeout(600);
  await opener(page).click();
  await page.waitForTimeout(600);
  await picker(page).getByRole('button', { name: title, exact: true }).click();
  await expect(picker(page)).toBeHidden();
  await expect(page.getByRole('dialog', { name: `Режим показу: ${title}` })).toBeVisible();
  await page.waitForTimeout(600);
}

test('«я хочу» on one board and «яблуко» on another make one sentence', async ({ page }) => {
  await store(page, core, food, games);
  await page.goto('/talk/core/show');
  await word(page, 'я хочу').click();
  const entries = await page.evaluate(() => history.length);
  await goTo(page, 'Їжа');
  await expect(word(page, 'яблуко')).toBeFocused();
  await expect(show(page).getByText('Дошка «Їжа»')).toHaveRole('status');
  await word(page, 'яблуко').click();
  await expect(words(page)).toHaveText(['я хочу', 'яблуко']);
  await expect(words(page).locator('img')).toHaveCount(2);

  // This board builds no sentences: it looks as always, and the sentence waits.
  await goTo(page, 'Ігри');
  await expect(show(page).getByRole('button', { name: 'Сказати' })).toHaveCount(0);
  await word(page, 'лялька').click();
  await expect(words(page)).toHaveText(['лялька']);
  await goTo(page, 'Базові слова');
  await expect(words(page)).toHaveText(['я хочу', 'яблуко']);

  expect(await page.evaluate(() => history.length)).toBe(entries);
  await expect(page).toHaveURL(/\/talk\/core\/show$/);
});

test('with one board there is no way to others', async ({ page }) => {
  await store(page, core);
  await page.goto('/talk/core/show');
  await expect(word(page, 'я хочу')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(opener(page)).toHaveCount(0);
});

test('from the keyboard: open, go, come back; Escape closes only the list', async ({ page }) => {
  await store(page, core, food);
  await page.goto('/talk/core/show');
  await opener(page).focus();
  // A held key opens the list and chooses nothing in it.
  for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  const open = picker(page).getByRole('button', { name: 'Базові слова' });
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Escape');
  await expect(picker(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(word(page, 'яблуко')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(words(page)).toHaveText(['яблуко']);
});

test('one Back in the editor closes the show from any board', async ({ page }) => {
  await store(page, core, food);
  await page.goto('/talk');
  await page.goto('/talk/core');
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  await goTo(page, 'Їжа');
  await goTo(page, 'Базові слова');
  await goTo(page, 'Їжа');
  await page.goBack();
  await expect(show(page)).toBeHidden();
  await expect(page).toHaveURL(/\/talk\/core$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Базові слова' })).toBeVisible();
});

test.describe('a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a burst of taps opens the list, or goes to a board, and does nothing more', async ({
    page,
  }) => {
    // Many boards, so that one lies under the button that opens the list.
    const more = Array.from({ length: 10 }, (_, i) =>
      talkBoard(`more-${i}`, `Дошка ${i}`, ['а', 'б', 'в', 'г', 'ґ', 'д'], { createdAt: 10 + i }),
    );
    await store(page, core, food, ...more);
    await page.goto('/talk/core/show');
    const [x, y] = await centre(opener(page));
    for (let i = 0; i < 4; i++) await page.touchscreen.tap(x, y);
    await expect(picker(page)).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
    await page.waitForTimeout(600);

    const [toX, toY] = await centre(picker(page).getByRole('button', { name: 'Дошка 1' }));
    for (let i = 0; i < 4; i++) await page.touchscreen.tap(toX, toY);
    await expect(page.getByRole('dialog', { name: 'Режим показу: Дошка 1' })).toBeVisible();
    await expect(picker(page)).toBeHidden();
    await expect(words(page)).toHaveCount(0);
    await page.waitForTimeout(600);
    await word(page, 'а').tap();
    await expect(words(page)).toHaveText(['а']);
  });
});

test.describe('the child screen', () => {
  const chosen = (page: Page, ids: string[]) =>
    page.evaluate(
      (ids) =>
        localStorage.setItem(
          'vs-ua-kid-home',
          JSON.stringify({ tiles: ids.map((id) => ({ kind: 'talk', talkBoardId: id })) }),
        ),
      ids,
    );

  test('leads only to the boards on it, and one exit returns to it', async ({ page }) => {
    await store(page, core, food, games);
    await chosen(page, ['food', 'core']);
    await page.goto('/kid/setup');
    await launchKidScreen(page, 2);
    await page.locator('.kid-tile').filter({ hasText: 'Базові слова' }).click();
    await word(page, 'я хочу').click();
    await opener(page).click();
    await expect(picker(page).locator('.board')).toHaveText(['Їжа', 'Базові слова']);
    await page.keyboard.press('Escape');
    await goTo(page, 'Їжа');
    await word(page, 'яблуко').click();
    await expect(words(page)).toHaveText(['я хочу', 'яблуко']);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(2);
  });

  test('with one board on it has no way to the others', async ({ page }) => {
    await store(page, core, food, games);
    await chosen(page, ['core']);
    await page.goto('/kid/setup');
    await launchKidScreen(page, 1);
    await page.locator('.kid-tile').click();
    await expect(word(page, 'я хочу')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(opener(page)).toHaveCount(0);
  });

  test('of one child leads only to the boards of that child', async ({ page }) => {
    test.slow();
    await seedChildren(page, { children: { m: 'Максим', s: 'Соня' } });
    await store(page, core, food, games);
    await chosen(page, ['food', 'core']);
    await page.evaluate(() =>
      localStorage.setItem(
        'vs-ua-kid-home-sets',
        JSON.stringify([
          {
            childProfileId: 's',
            tiles: ['games', 'core'].map((id) => ({ kind: 'talk', talkBoardId: id })),
          },
        ]),
      ),
    );
    await page.goto('/kid/setup');
    // Максим has the common tiles, Соня her own.
    for (const [child, titles] of [
      ['s', ['Ігри', 'Базові слова']],
      ['m', ['Їжа', 'Базові слова']],
    ] as const) {
      await page.getByLabel('Для кого екран').selectOption(child);
      await launchKidScreen(page, 2);
      await page.locator('.kid-tile').filter({ hasText: 'Базові слова' }).click();
      await expect(word(page, 'я хочу')).toBeVisible();
      // Whose session it is stays after a reload.
      await page.reload();
      await opener(page).click();
      await expect(picker(page).locator('.board')).toHaveText([...titles]);
      await page.keyboard.press('Escape');
      await goTo(page, titles[0]);
      await page.keyboard.press('Escape');
      await page.waitForURL(/\/kid$/);
      await exitAsAdult(page);
    }
  });
});
