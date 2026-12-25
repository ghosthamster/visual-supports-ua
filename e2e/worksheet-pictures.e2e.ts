import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';

const kind = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const clear = (page: Page) => page.getByRole('button', { name: 'Очистити', exact: true });
const back = (page: Page) => page.getByRole('button', { name: 'Повернути', exact: true });
const heading = (page: Page, count: number) =>
  page.getByRole('heading', { name: `Малюнки (${count})`, exact: true });

async function usePreset(page: Page, name: string) {
  await page.getByLabel('Замінити малюнки набором').selectOption({ label: name });
  await page.getByRole('button', { name: 'Застосувати' }).click();
}

async function thumbs(page: Page) {
  await expect(page.locator('.thumb').first()).toBeVisible();
  return page.locator('.thumb > span:not(.cross)').allTextContents();
}

test('each worksheet keeps its own pictures, title and settings', async ({ page }) => {
  await page.goto('/activities');
  await usePreset(page, 'Тварини');
  await page.getByLabel('Назва завдання').fill('Рівень 1: тварини');
  await page.getByLabel('Кількість пар').selectOption({ label: '4' });
  const animals = await thumbs(page);

  await kind(page, 'Лото').click();
  await page.getByLabel('Назва завдання').fill('Лото для групи');
  await clear(page).click();
  await expect(heading(page, 0)).toBeVisible();

  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await kind(page, 'Знайди пару').click();
    await expect(page.getByLabel('Назва завдання')).toHaveValue('Рівень 1: тварини');
    expect(await thumbs(page)).toEqual(animals);
    await expect(page.locator('.pair')).toHaveCount(4);
    await kind(page, 'Лото').click();
    await expect(page.getByLabel('Назва завдання')).toHaveValue('Лото для групи');
    await expect(heading(page, 0)).toBeVisible();
  }

  // The pictures of the worksheet changed last are one tap away.
  await page.getByRole('button', { name: 'Взяти малюнки з «Знайди пару»' }).click();
  await expect(heading(page, animals.length)).toBeFocused();
  expect(await thumbs(page)).toEqual(animals);
  await expect(page.locator('#list-status')).toHaveText('Додано малюнки з «Знайди пару».');
  await expect(page.getByRole('button', { name: /^Взяти малюнки/ })).toHaveCount(0);
});

test('two tabs keep the changes of different worksheets', async ({ page, context }) => {
  await page.goto('/activities');
  await expect(heading(page, 8)).toBeVisible();
  const other = await context.newPage();
  await other.goto('/activities');
  await kind(other, 'Лото').click();
  await clear(other).click();
  await expect(heading(other, 0)).toBeVisible();

  await usePreset(page, 'Тварини');
  const animals = await thumbs(page);
  await page.reload();
  expect(await thumbs(page)).toEqual(animals);
  await kind(page, 'Лото').click();
  await expect(heading(page, 0)).toBeVisible();
});

test('an update from one common list loses nothing', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('vs.activities.v1')) return;
    // What the app stored before each worksheet had a list of its own.
    localStorage.setItem(
      'vs.activities.v1',
      JSON.stringify({ kind: 'lotto', pictures: ['word:кіт', 'word:яблуко', 'word:банан'] }),
    );
  });
  await page.goto('/activities');
  const stored = ['кіт', 'яблуко', 'банан'];
  await expect(heading(page, 3)).toBeVisible();
  await clear(page).click();
  await page.reload();
  await expect(heading(page, 0)).toBeVisible();
  for (const name of ['Знайди пару', 'Знайди такий самий', 'Розмальовка', 'З’єднай лінією']) {
    await kind(page, name).click();
    expect(await thumbs(page), name).toEqual(stored);
  }
});

test('«Очистити» is taken back, with the focus on the way back', async ({ page }) => {
  await page.goto('/activities');
  const before = await thumbs(page);
  await clear(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#list-status')).toHaveText('Малюнки прибрано.');
  await expect(back(page)).toBeFocused();
  await expect(back(page)).toHaveAccessibleDescription('Малюнки прибрано.');
  await page.keyboard.press('Enter');
  await expect(page.locator('#list-status')).toHaveText('Малюнки повернуто.');
  await expect(heading(page, before.length)).toBeFocused();
  expect(await thumbs(page)).toEqual(before);
  await expect(back(page)).toHaveCount(0);

  // A double click clears once and opens nothing.
  await clear(page).dblclick();
  await expect(heading(page, 0)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The offer ends with the next change of the list, and when the worksheet is left.
  await usePreset(page, 'Тварини');
  await expect(back(page)).toBeVisible();
  await page.locator('.thumb').first().click();
  await expect(back(page)).toHaveCount(0);
  await clear(page).click();
  await kind(page, 'Лото').click();
  await expect(back(page)).toHaveCount(0);
  await expect(page.locator('#list-status')).toBeEmpty();
});

test('the steps of an own sequence are taken back too', async ({ page }) => {
  await page.goto('/activities');
  await kind(page, 'Послідовність').click();
  await page.getByRole('button', { name: 'Редагувати як власну' }).click();
  const steps = page.locator('.sequence-step-row');
  await expect(steps.first()).toBeVisible();
  const count = await steps.count();
  await page.getByLabel('Підпис кроку 1').fill('Мій крок');
  await clear(page).click();
  await expect(steps).toHaveCount(0);
  await expect(back(page)).toBeFocused();
  // An option of the sheet is no change of the steps.
  await page.getByLabel('Номери на картках').check();
  await back(page).click();
  await expect(steps).toHaveCount(count);
  await expect(page.getByLabel('Підпис кроку 1')).toHaveValue('Мій крок');
  await expect(page.getByLabel('Номери на картках')).toBeChecked();
});

test('a changed card set stays changed after a reload, until it is reset', async ({ page }) => {
  await page.goto('/sets/requests');
  const badge = page.locator('.summary-badge');
  const reset = page.getByRole('button', { name: 'Повернути початковий набір' });
  await expect(badge).toContainText('Обрано 12 із 12');
  await expect(reset).toBeHidden();
  const tiles = page.locator('.card-tile');
  await tiles.first().click();
  await expect(reset).toBeVisible();
  await page.getByRole('searchbox').fill('кіт');
  await page.getByRole('button', { name: 'Додати картку кіт', exact: true }).click();
  await expect(badge).toContainText('Обрано 12 із 13');

  await page.reload();
  await expect(badge).toContainText('Обрано 12 із 13');
  await expect(tiles.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(tiles.last()).toContainText(/кіт/i);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-card')).toHaveCount(12);
  await page.emulateMedia({ media: 'screen' });

  // A shared link to another set opens it as it is.
  await page.goto('/sets/emotions');
  await expect(page.locator('.card-tile[aria-pressed="false"]')).toHaveCount(0);
  await expect(page.locator('.card-tile').first()).toBeVisible();

  await page.goto('/sets/requests');
  await reset.click();
  await expect(badge).toContainText('Обрано 12 із 12');
  const undo = page.getByRole('button', { name: 'Повернути мої зміни' });
  await expect(undo).toBeFocused();
  await page.waitForTimeout(400);
  await undo.click();
  await expect(badge).toContainText('Обрано 12 із 13');
  await page.waitForTimeout(400);
  await reset.click();
  await page.reload();
  await expect(badge).toContainText('Обрано 12 із 12');
  await expect(reset).toBeHidden();
});

for (const [width, percent] of [
  [320, 100],
  [390, 200],
]) {
  test(`the new buttons fit a ${width} px screen with ${percent} % text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.addInitScript((size) => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = size + '%';
      });
    }, percent);
    /** The button lies inside its section, and its words inside the button. */
    const fits = async (name: string) => {
      const button = page.getByRole('button', { name, exact: true });
      await expect(button).toBeVisible();
      expect(
        await button.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const section = el.closest('section')!.getBoundingClientRect();
          return (
            box.left >= section.left &&
            box.right <= section.right &&
            el.scrollWidth <= el.clientWidth + 1 &&
            el.scrollHeight <= el.clientHeight + 1
          );
        }),
        name,
      ).toBe(true);
    };
    await page.goto('/activities');
    // The longest title the button can name.
    await kind(page, 'Знайди такий самий').click();
    await usePreset(page, 'Тварини');
    await kind(page, 'Лото').click();
    await clear(page).click();
    await fits('Взяти малюнки з «Знайди такий самий»');
    await fits('Повернути');
    expect(await horizontalOverflow(page)).toBe(0);
    await back(page).click();
    const title = page.locator('h2:focus');
    await expect(title).toHaveText(/^Малюнки \(/);
    // In view, below the sticky header.
    await expect
      .poll(() =>
        title.evaluate((el) => {
          const { left, top, height } = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(left + 20, top + height / 2));
        }),
      )
      .toBe(true);

    await page.goto('/sets/requests');
    const second = page.locator('.card-tile').nth(1);
    await expect(second).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const place = () => second.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    const before = await place();
    await page.locator('.card-tile').first().click();
    await fits('Повернути початковий набір');
    // The button had its place before: the other cards stay under the finger.
    expect(await place()).toBe(before);
  });
}

test('a set of cards over the own pictures is taken back, beside the work of another tab', async ({
  page,
  context,
}) => {
  await page.goto('/activities');
  await page.locator('.thumb').first().click();
  const own = await thumbs(page);
  await usePreset(page, 'Тварини');
  await expect(page.getByRole('button', { name: 'Застосувати' })).toBeFocused();
  await usePreset(page, 'Транспорт');
  expect(await thumbs(page)).not.toEqual(own);
  await expect(back(page)).toHaveAccessibleDescription(/Малюнки замінено/);

  const other = await context.newPage();
  await other.route('https://static.arasaac.org/**', (route) => route.abort());
  await other.goto('/activities');
  await kind(other, 'Лото').click();
  await usePreset(other, 'Тварини');
  const animals = await thumbs(other);

  await back(page).click();
  await expect(page.locator('#list-status')).toHaveText('Малюнки повернуто.');
  await expect(heading(page, own.length)).toBeFocused();
  expect(await thumbs(page)).toEqual(own);
  await page.reload();
  expect(await thumbs(page)).toEqual(own);
  await kind(page, 'Лото').click();
  await expect.poll(() => thumbs(page)).toEqual(animals);
});

test('a saved worksheet takes a set back too, and stores it', async ({ page }) => {
  await page.goto('/activities');
  const own = await thumbs(page);
  await page.getByRole('button', { name: 'Зберегти завдання' }).click();
  await page.waitForURL(/\/activities\/[^/]+$/);
  await usePreset(page, 'Тварини');
  await expect(page.getByText('✓ Збережено', { exact: true })).toBeVisible();
  await back(page).click();
  await expect(page.getByText('✓ Збережено', { exact: true })).toBeVisible();
  await page.reload();
  expect(await thumbs(page)).toEqual(own);
});

test('«Редагувати як власну» gives the own steps back', async ({ page }) => {
  await page.goto('/activities');
  await kind(page, 'Послідовність').click();
  const edit = page.getByRole('button', { name: 'Редагувати як власну' });
  const labels = page.locator('.sequence-step-row input');
  await edit.click();
  // Nothing of the teacher's was there yet.
  await expect(back(page)).toHaveCount(0);
  await labels.first().fill('Мій перший крок');
  const source = page.locator('select').filter({ hasText: 'Власна' }).first();
  await source.selectOption('preset');
  await edit.click();
  await expect(labels.first()).not.toHaveValue('Мій перший крок');
  await expect(back(page)).toBeFocused();
  await back(page).click();
  await expect(labels.first()).toHaveValue('Мій перший крок');
  await expect(page.locator('#list-status')).toHaveText('Ваші попередні кроки повернуто.');
});
