// «Мої завдання»: worksheets saved under a name, each at its own address.
import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { expect, horizontalOverflow, test } from './fixtures';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const title = (page: Page) => page.getByRole('textbox', { name: 'Назва завдання' });
const saved = (page: Page) => page.getByText('✓ Збережено', { exact: true });
const cards = (page: Page) => page.locator('.saved-card');
const names = (page: Page) => page.locator('.saved-title');
const open = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();
// By keyboard: a click this soon, where «Зберегти завдання» was, counts as its double tap.
const leave = (page: Page) => page.getByRole('link', { name: 'До всіх завдань' }).press('Enter');
const pictures = async (page: Page) => {
  await expect(page.locator('.thumb').first()).toBeVisible();
  return page.locator('.thumb > span:not(.cross)').allTextContents();
};

/** «Зберегти завдання» under this name; the new worksheet is open afterwards. */
async function save(page: Page, name: string): Promise<string> {
  await title(page).fill(name);
  await button(page, 'Зберегти завдання').click();
  await page.waitForURL(/\/activities\/[^/]+$/);
  await expect(saved(page)).toBeVisible();
  return page.url();
}

test('save, go on after a reload, copy, delete, undo, and a new device', async ({ page }) => {
  await page.goto('/activities');
  await expect(button(page, 'Зберегти завдання')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мої завдання' })).toHaveCount(0);
  await button(page, 'Лото').click();
  await page.getByLabel('Замінити малюнки набором').selectOption({ label: 'Тварини' });
  await button(page, 'Застосувати').click();
  const animals = await pictures(page);
  const address = await save(page, 'Лото: тварини');
  await expect(page.getByText(/Завдання збережено\./)).toBeFocused();
  // One worksheet is of one kind.
  await expect(button(page, 'Сортування')).toHaveCount(0);

  // Changes are stored by themselves, also right before a reload.
  await page.getByLabel('Розмір поля').selectOption({ label: '2 × 2' });
  await expect(saved(page)).toBeVisible();
  const asked = page.waitForEvent('dialog');
  await title(page).fill('Лото для групи');
  await page.evaluate(() => setTimeout(() => location.reload()));
  const question = await asked;
  expect(question.type()).toBe('beforeunload');
  await question.dismiss();
  await expect(saved(page)).toBeVisible();
  await page.reload();
  await expect(title(page)).toHaveValue('Лото для групи');
  await expect(page.getByLabel('Розмір поля').locator('option:checked')).toHaveText('2 × 2');
  expect(await pictures(page)).toEqual(animals);
  await expect(page).toHaveTitle(/^Збережене завдання/);

  // The draft is still there, and changing it leaves the saved worksheet alone.
  await leave(page);
  await expect(page).toHaveURL(/\/activities$/);
  await expect(title(page)).toHaveValue('Лото: тварини');
  await button(page, 'Очистити').click();
  await title(page).fill('Чернетка');
  await open(page, 'Лото для групи');
  await expect(page).toHaveURL(address);
  expect(await pictures(page)).toEqual(animals);
  await page.goBack();
  await expect(title(page)).toHaveValue('Чернетка');
  await expect(page.locator('.thumb')).toHaveCount(0);

  await button(page, 'Дублювати завдання «Лото для групи»').click();
  await expect(names(page)).toHaveText(['Лото для групи (копія)', 'Лото для групи']);
  await button(page, 'Видалити завдання «Лото для групи»').click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Видалити' }).click();
  await expect(names(page)).toHaveText(['Лото для групи (копія)']);
  await button(page, 'Повернути завдання').click();
  await expect(names(page)).toHaveText(['Лото для групи (копія)', 'Лото для групи']);

  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Зберегти резервну копію').click(),
  ]);
  const file = (await download.path())!;
  await button(page, 'Видалити всі дані').click();
  const erase = page.getByRole('dialog', { name: 'Видалити всі дані?' });
  await erase.getByLabel('Введіть ВИДАЛИТИ для підтвердження').fill('ВИДАЛИТИ');
  await erase.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();
  await expect(button(page, 'Видалити всі дані')).toBeFocused();
  await page.getByLabel('Файл резервної копії').setInputFiles(file);
  const review = page.getByRole('dialog', { name: 'Відновити дані' });
  await expect(review).toContainText('збережених завдань — 2');
  await review.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(page.getByText('Дані об’єднано.')).toBeVisible();
  await page.goto(address);
  await expect(title(page)).toHaveValue('Лото для групи');
  expect(await pictures(page)).toEqual(animals);
});

test('a change in another tab comes here; two changes keep both versions', async ({
  page,
  context,
}) => {
  await page.goto('/activities');
  const address = await save(page, 'Пари');
  const other = await context.newPage();
  await other.goto(address);
  await title(other).fill('Пари 2');
  await expect(title(page)).toHaveValue('Пари 2');

  // This tab was typed in, and before it could save the other one did.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const field = document.querySelector<HTMLInputElement>('.controls input')!;
        field.value = 'Мої пари';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('worksheets', 'readwrite');
          const store = tx.objectStore('worksheets');
          store.getAll().onsuccess = ({ target }) => {
            const [sheet] = (target as IDBRequest).result;
            store.put({ ...sheet, title: 'Чужі пари', updatedAt: sheet.updatedAt + 1000 });
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
  );
  await expect(page.getByText(/змінено в іншій вкладці/)).toBeVisible();
  await expect(title(page)).toHaveValue('Мої пари');
  await button(page, 'Зберегти як нове завдання').click();
  await expect(saved(page)).toBeVisible();
  expect(page.url()).not.toBe(address);
  await leave(page);
  // Both are there. Which one is the newer depends on how long this browser took.
  await expect
    .poll(async () => (await names(page).allInnerTexts()).sort())
    .toEqual(['Мої пари', 'Чужі пари']);
});

test('a double tap on a tablet saves once and does not shuffle the opened worksheet', async ({
  page,
}) => {
  // On a phone the actions stand below the kinds, so another place of the new page is under the finger.
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/activities');
  const keep = button(page, 'Зберегти завдання');
  await expect(keep).toBeVisible();
  const { x, y, width, height } = (await keep.boundingBox())!;
  // The time between the taps does not depend on how busy the computer is.
  const stopClock = (later: number) =>
    page.evaluate((ms) => {
      const now = performance.now() + ms;
      performance.now = () => now;
    }, later);
  // On an iPad each tap of a double tap counts as a first one.
  const tap = () => page.mouse.click(x + width / 2, y + height / 2, { clickCount: 1 });
  await stopClock(0);
  await tap();
  await expect(saved(page)).toBeVisible();
  // «Перемішати ще раз» is there now: without it this test proves nothing.
  const under = await page.evaluate(
    ([left, top]) => document.elementFromPoint(left, top)?.closest('button')?.textContent?.trim(),
    [x + width / 2, y + height / 2],
  );
  expect(under).toBe('Перемішати ще раз');
  const before = await page.locator('app-activity-sheets').innerText();
  await stopClock(400);
  await tap();
  await expect(page.locator('app-activity-sheets')).toHaveText(before, { useInnerText: true });
  // A tap that comes later is a new wish.
  await stopClock(600);
  await tap();
  await expect(page.locator('app-activity-sheets')).not.toHaveText(before, { useInnerText: true });
  await leave(page);
  await expect(names(page)).toHaveCount(1);
});

test('a copy of the last worksheet of the short list keeps the focus and its place', async ({
  page,
}) => {
  await page.goto('/activities');
  for (const name of ['А', 'Б', 'В', 'Г', 'Ґ']) {
    await save(page, name);
    await leave(page);
  }
  await expect(names(page)).toHaveText(['Ґ', 'Г', 'В', 'Б']);
  const copy = button(page, 'Дублювати завдання «Б»');
  await copy.press('Enter');
  await expect(names(page)).toHaveText(['Б (копія)', 'Ґ', 'Г', 'В', 'Б']);
  await expect(copy).toBeFocused();
  await expect(button(page, 'Показати всі (6)')).toBeVisible();
});

test('a child session does not open a saved worksheet', async ({ page }) => {
  await page.goto('/activities');
  const address = await save(page, 'Пари');
  await page.evaluate(() => sessionStorage.setItem('vs-ua-kid-session', '1'));
  await page.goto(address);
  await expect(page).toHaveURL(/\/kid/);
});

for (const [width, text] of [
  [320, '100%'],
  [390, '200%'],
  [320, '200%'],
] as const) {
  test(`${width} px, text ${text}: the list and an opened worksheet fit`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/activities');
    await expect(button(page, 'Зберегти завдання')).toBeVisible();
    await page.addStyleTag({ content: `html { font-size: ${text} !important }` });
    for (const name of [
      'Найдовша назва завдання для нашої групи «Сонечко»',
      'Два',
      'Три',
      'Ч',
      'П',
    ])
      await save(page, name.slice(0, 48)).then(async () => {
        await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
        await leave(page);
      });
    await expect(cards(page)).toHaveCount(4);
    await button(page, 'Показати всі (5)').click();
    await expect(cards(page)).toHaveCount(5);
    await expect(names(page).last()).toBeFocused();
    await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await button(page, 'Видалити завдання «Два»').click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Видалити' }).click();
    await expect(button(page, 'Повернути завдання')).toBeFocused();
    await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
}

test('a very long word under a picture stays in its box', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const word = 'довгеслово'.repeat(20);
  await seedChildren(page, { pictures: { 'photo:long': word } });
  await page.goto('/activities');
  await button(page, '+ Додати малюнок').click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('tab', { name: 'Мої фото' }).click();
  await picker.getByRole('button', { name: `Обрати: ${word}` }).click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await save(page, 'Довге слово');
  const box = button(page, `Прибрати «${word}»`);
  await expect(box).toBeVisible();
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect(await horizontalOverflow(page)).toBe(0);
});
