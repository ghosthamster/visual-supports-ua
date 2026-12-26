import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { expect, horizontalOverflow, test } from './fixtures';

const children = { m: 'Максим', s: 'Соня', t: 'Тимко' };
const card = (page: Page, title: string) =>
  page
    .locator('app-board-card')
    .filter({ has: page.getByRole('article', { name: title, exact: true }) });

for (const width of [390, 1280]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test('a board is copied for another child in three taps, without the old ticks', async ({
      page,
    }) => {
      await seedChildren(page, {
        children,
        pictures: { p1: 'чистити зуби' },
        boards: [{ id: 'one', title: 'Ранок', child: 'm', symbols: ['p1'] }],
      });
      await page.getByRole('button', { name: 'Інші дії для «Ранок — Максим»' }).click();
      await page.getByRole('button', { name: 'Дублювати' }).click();
      const dialog = page.getByRole('dialog', { name: 'Для кого копія?' });
      await expect(dialog.getByRole('button')).toHaveText([
        'Соня',
        'Тимко',
        'Максим (ще одна копія)',
        'Без профілю',
        'Кільком дітям одразу',
        'Скасувати',
      ]);
      await dialog.getByRole('button', { name: 'Соня' }).click();
      await expect(page.locator('app-undo-offer')).toContainText(
        'Копію дошки «Ранок» створено для профілю «Соня».',
      );
      const cards = card(page, 'Ранок');
      await expect(cards).toHaveCount(2);
      await expect(cards.filter({ hasText: 'Соня' })).toHaveCount(1);
      expect(await horizontalOverflow(page)).toBe(0);

      await cards.filter({ hasText: 'Соня' }).getByRole('link', { name: 'Відкрити' }).click();
      await expect(page.getByLabel('Профіль дитини')).toHaveValue('s');
      await page.getByRole('link', { name: 'Показати дитині' }).click();
      const step = page.getByRole('button', { name: /чистити зуби/ }).first();
      await expect(step).toHaveAttribute('aria-pressed', 'false');
    });

    test('the child of a board is seen and changed in the editor, and «Скасувати» brings it back', async ({
      page,
    }) => {
      await seedChildren(page, { children, boards: [{ id: 'one', title: 'Ранок', child: 'm' }] });
      await page.goto('/board/one/edit');
      const child = page.getByLabel('Профіль дитини');
      await expect(child).toHaveValue('m');
      await child.selectOption({ label: 'Тимко' });
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.reload();
      await expect(child).toHaveValue('t');
      await child.selectOption({ label: 'Без профілю' });
      await expect(child).toHaveValue('');
      await page.getByRole('button', { name: 'Скасувати останню зміну' }).click();
      await expect(child).toHaveValue('t');
      expect(await horizontalOverflow(page)).toBe(0);
    });
  });
}

test('the copy dialog works from the keyboard and keeps the focus in the list', async ({
  page,
}) => {
  await seedChildren(page, { children, boards: [{ id: 'one', title: 'Ранок', child: 'm' }] });
  const menu = page.getByRole('button', { name: 'Інші дії для «Ранок — Максим»' });
  await menu.press('Enter');
  const copy = page.getByRole('button', { name: 'Дублювати' });
  await copy.press('Enter');
  await expect(page.getByRole('button', { name: 'Соня', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(copy).toBeFocused();
  await expect(page.locator('app-board-card')).toHaveCount(1);
  await copy.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('app-board-card')).toHaveCount(2);
  await expect(
    card(page, 'Ранок').filter({ hasText: 'Максим' }).locator('button').first(),
  ).toBeFocused();
});

test('one board is copied for several children at once from the keyboard', async ({ page }) => {
  await seedChildren(page, {
    children,
    boards: [
      { id: 'one', title: 'Ранок', child: 'm' },
      { id: 'two', title: 'Вечір' },
    ],
  });
  // An offer to bring a deleted board back outlives the copies.
  await page.getByRole('button', { name: 'Інші дії для «Вечір»' }).click();
  await page.getByRole('button', { name: 'Видалити', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Видалити' }).click();
  await expect(page.locator('app-board-card')).toHaveCount(1);

  await page.getByRole('button', { name: 'Інші дії для «Ранок — Максим»' }).press('Enter');
  await page.getByRole('button', { name: 'Дублювати' }).press('Enter');
  await page.getByRole('button', { name: 'Кільком дітям одразу' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Для кого копія?' });
  await expect(dialog.getByRole('button', { name: 'Позначити всіх' })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Створити копії' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Тимко' }).press('Space');
  await dialog.getByRole('checkbox', { name: 'Соня' }).press('Space');
  await dialog.getByRole('button', { name: 'Створити 2 копії' }).press('Enter');
  const offer = page.locator('app-undo-offer');
  await expect(offer).toContainText(
    'Створено 2 копії дошки «Ранок»: для профілів «Соня», «Тимко». Дошку «Вечір» видалено.',
  );
  await expect(page.locator('app-board-card h3')).toHaveText(['Ранок', 'Ранок', 'Ранок']);
  await expect(
    page.getByRole('button', { name: 'Інші дії для «Ранок — Максим»' }).last(),
  ).toBeFocused();
  await offer.getByRole('button').first().click();
  await expect(card(page, 'Вечір')).toHaveCount(1);
});

for (const [name, width, height, text] of [
  ['a phone', 320, 640, 100],
  ['a phone with 200 % text', 320, 640, 200],
  ['a phone on its side', 640, 320, 100],
] as const) {
  test(`a class of 25 fits the copy dialog on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await seedChildren(page, {
      children: Object.fromEntries(
        Array.from({ length: 25 }, (_, i) => [
          `c${10 + i}`,
          `Дитина ${String(i + 1).padStart(2, '0')}`,
        ]),
      ),
      boards: [{ id: 'one', title: 'Ранок', child: 'c10' }],
    });
    await page.addStyleTag({ content: `html { font-size: ${text}% !important; }` });
    await page.getByRole('button', { name: 'Інші дії для «Ранок — Дитина 01»' }).click();
    await page.getByRole('button', { name: 'Дублювати' }).click();
    await page.getByRole('button', { name: 'Кільком дітям одразу' }).click();
    const dialog = page.getByRole('dialog', { name: 'Для кого копія?' });
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await dialog.locator('.choices').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
      0,
    );
    await dialog.getByRole('button', { name: 'Позначити всіх' }).click();
    const make = dialog.getByRole('button', { name: 'Створити 24 копії' });
    // The names scroll by themselves: the button is there without going past all of them.
    if (text === 100 && height > 600) await expect(make).toBeInViewport({ ratio: 1 });
    await make.click();
    await expect(page.locator('app-undo-offer')).toContainText('«Дитина 05» та ще 20.');
    await expect(page.getByText('Дитина 25', { exact: true }).first()).toBeAttached();
    expect(await horizontalOverflow(page)).toBe(0);
  });
}

test.describe('a double click', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('on «Дублювати» only asks for whom, it does not pick a child', async ({ page }) => {
    await seedChildren(page, { children, boards: [{ id: 'one', title: 'Ранок', child: 'm' }] });
    await page.getByRole('button', { name: 'Інші дії для «Ранок — Максим»' }).click();
    const copy = page.getByRole('button', { name: 'Дублювати' });
    // Where the dialog will put the name of a child.
    await copy.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 300));
    await copy.dblclick();
    const dialog = page.getByRole('dialog', { name: 'Для кого копія?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Соня' }).click();
    await expect(page.locator('app-undo-offer')).toContainText('для профілю «Соня»');
    await expect(page.locator('app-board-card')).toHaveCount(2);
  });
});

test('without profiles «Дублювати» copies at once, and the editor has no child field', async ({
  page,
}) => {
  await seedChildren(page, { boards: [{ id: 'one', title: 'Ранок' }] });
  await page.getByRole('button', { name: 'Інші дії для «Ранок»' }).click();
  await page.getByRole('button', { name: 'Дублювати' }).click();
  await expect(card(page, 'Ранок (копія)')).toHaveCount(1);
  await page.goto('/board/one/edit');
  await expect(page.getByLabel('Назва дошки')).toHaveValue('Ранок');
  await expect(page.getByLabel('Профіль дитини')).toHaveCount(0);
});

test('a copy made in the editor opens with its child in focus', async ({ page }) => {
  await seedChildren(page, { children, boards: [{ id: 'one', title: 'Ранок', child: 'm' }] });
  await page.goto('/board/one/edit');
  await page.getByRole('button', { name: 'Дублювати' }).press('Enter');
  await page.getByRole('button', { name: 'Соня', exact: true }).press('Enter');
  await page.waitForURL(/\/board\/(?!one\/)[^/]+\/edit$/);
  await expect(page.getByLabel('Профіль дитини')).toHaveValue('s');
  await expect(page.getByLabel('Профіль дитини')).toBeFocused();
  await expect(page.getByLabel('Назва дошки')).toHaveValue('Ранок');
});

test('several copies made in an editor leave the original open and say what was made', async ({
  page,
}) => {
  await seedChildren(page, { children, boards: [{ id: 'one', title: 'Ранок', child: 'm' }] });
  const copyForAll = async () => {
    await page.getByRole('button', { name: 'Дублювати' }).press('Enter');
    await page.getByRole('button', { name: 'Кільком дітям одразу' }).press('Enter');
    await page.getByRole('button', { name: 'Позначити всіх' }).press('Enter');
    await page.getByRole('button', { name: 'Створити 2 копії' }).press('Enter');
  };
  await page.goto('/board/one/edit');
  await copyForAll();
  await expect(
    page.getByText('Створено 2 копії дошки «Ранок»: для профілів «Соня», «Тимко».'),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/board\/one\/edit$/);
  await expect(page.getByRole('button', { name: 'Дублювати' })).toBeFocused();

  await page.goto('/stories');
  await page.getByLabel('Профіль дитини').selectOption({ label: 'Максим' });
  await page.getByRole('button', { name: '+ Нова історія' }).click();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  await expect(page.getByLabel('Профіль дитини')).toHaveValue('m');
  const { pathname } = new URL(page.url());
  await copyForAll();
  await expect(page.getByText(/^Створено 2 копії історії .* «Соня», «Тимко»\.$/)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(pathname);
  await expect(page.getByRole('button', { name: 'Дублювати' })).toBeFocused();
  await page.goto('/stories');
  await expect(page.locator('app-story-card')).toHaveCount(3);
});

test('a story is copied for another child, from the list and the editor', async ({ page }) => {
  await seedChildren(page, { children });
  await page.goto('/stories');
  await page.getByLabel('Профіль дитини').selectOption({ label: 'Максим' });
  await page.getByRole('button', { name: '+ Нова історія' }).click();
  await expect(page.getByLabel('Профіль дитини')).toHaveValue('m');
  await page.getByRole('button', { name: 'Дублювати' }).click();
  await page.getByRole('button', { name: 'Тимко' }).click();
  await expect(page.getByLabel('Профіль дитини')).toHaveValue('t');
  await expect(page.getByLabel('Профіль дитини')).toBeFocused();
  await page.goto('/stories');
  await page.getByRole('searchbox').fill('Тимко');
  const found = page.locator('app-story-card');
  await expect(found).toHaveCount(1);
  await found.getByRole('button', { name: /^Інші дії/ }).click();
  await found.getByRole('button', { name: 'Дублювати' }).click();
  await page.getByRole('button', { name: 'Соня', exact: true }).click();
  await page.getByRole('searchbox').fill('');
  await expect(found).toHaveCount(3);
  await expect(page.getByRole('link', { name: /^Читати історію .* — Соня»$/ })).toHaveCount(1);
});

test('copies with one title are told apart by the names of their controls', async ({ page }) => {
  await seedChildren(page, {
    children,
    boards: [
      { id: 'one', title: 'Ранок', child: 'm' },
      { id: 'two', title: 'Ранок', child: 's' },
      { id: 'three', title: 'Ранок' },
    ],
  });
  for (const action of ['Відкрити дошку', 'Показати дошку', 'Друк дошки']) {
    for (const [id, name] of [
      ['one', 'Ранок — Максим'],
      ['two', 'Ранок — Соня'],
      ['three', 'Ранок'],
    ]) {
      await expect(
        page.getByRole('link', { name: `${action} «${name}»`, exact: true }),
      ).toHaveAttribute('href', new RegExp(`^/board/${id}/`));
    }
  }
  await page.getByRole('button', { name: 'Інші дії для «Ранок — Соня»' }).click();
  await page.getByRole('button', { name: 'Видалити', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Видалити дошку «Ранок — Соня»?' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Видалити' }).click();
  await expect(page.locator('app-undo-offer')).toContainText('Дошку «Ранок — Соня» видалено.');
  await page.getByRole('button', { name: 'Повернути дошку' }).click();
  await expect(page.locator('app-board-card')).toHaveCount(3);

  // The common screen may have the board of each child.
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: 'Додати дошку «Ранок — Соня»' }).click();
  await page.getByRole('button', { name: 'Додати дошку «Ранок — Максим»' }).click();
  await expect(page.locator('.selected-item .item-meta')).toHaveText([
    'Розклад · Соня',
    'Розклад · Максим',
  ]);
  await page.getByRole('button', { name: 'Прибрати «Ранок — Соня»' }).click();
  await expect(page.locator('.selected-item .item-meta')).toHaveText(['Розклад · Максим']);
  // The child's own screen says no name.
  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  await expect(page.locator('.kid-tile')).toHaveText(['Ранок']);
});

test.describe('search at 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('finds words in any order, says why, and narrows by the kind of board', async ({ page }) => {
    await seedChildren(page, {
      children,
      pictures: { p1: 'чистити зуби' },
      boards: [
        ...Array.from({ length: 12 }, (_, i) => ({
          id: `b${i}`,
          title: `Дошка ${i + 1}`,
          child: i % 2 ? 's' : 'm',
          type: i < 9 ? 'schedule' : 'choice',
        })),
        { id: 'ball', title: 'Прогулянка', child: 's', words: ['М’яч'], symbols: ['p1'] },
      ],
    });
    const search = page.getByRole('searchbox', { name: /^Пошук дошок/ });
    const titles = page.locator('app-board-card h3');
    await search.fill('Соня 2');
    await expect(titles).toHaveText(['Дошка 2']);
    await expect(page.getByText('Знайдено дошок: 1')).toBeVisible();
    await search.fill("м'яч соня");
    await expect(titles).toHaveText(['Прогулянка']);
    await expect(page.getByText('На картках: М’яч')).toBeVisible();
    await search.fill('зуби');
    await expect(page.getByText('На картках: чистити зуби')).toBeVisible();
    await search.fill('');
    await page.getByLabel('Вид дошки').selectOption({ label: 'Вибір' });
    await expect(titles).toHaveCount(3);
    expect(await horizontalOverflow(page)).toBe(0);
    await search.fill('Тимко');
    await page.getByRole('button', { name: 'Скинути фільтри' }).click();
    await expect(titles).toHaveCount(13);
  });
});
