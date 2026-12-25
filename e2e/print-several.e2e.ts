import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { damagedLabels, expect, horizontalOverflow, test } from './fixtures';
import { asFirefox, pdfPages, type PrintedBoard, storePrintedBoards } from './print-boards';

const A4 = [210, 297];

const pages = (count: number, mm: number[]) => Array(count).fill({ mm, scale: 1 });

const BOARDS: PrintedBoard[] = [
  { id: 'first', type: 'firstThen', count: 2, title: 'Спершу зошит' },
  {
    id: 'wide',
    type: 'schedule',
    count: 4,
    title: 'Ранок на дошку',
    style: { printFormat: 'whiteboard' },
  },
  { id: 'long', type: 'schedule', count: 9, title: 'Миття рук' },
  { id: 'other', type: 'choice', count: 2, title: 'Перерва' },
];

const start = (page: Page) => page.getByRole('button', { name: 'Надрукувати кілька' });
const tick = (page: Page, title: string) =>
  page.getByRole('checkbox', { name: `Надрукувати «${title}»` });
const next = (page: Page) => page.getByRole('button', { name: 'До друку' });
const count = (page: Page) => page.locator('.print-bar [role=status]');
const sheets = (page: Page) => page.locator('app-print-sheet');

/** Sheets that each board takes on its own print page. */
async function ownSheets(page: Page, id: string): Promise<number> {
  await page.goto(`/board/${id}/print`);
  await expect(sheets(page).first()).toBeVisible();
  return sheets(page).count();
}

test('three boards of both orientations print as one job, each from a new sheet', async ({
  page,
}) => {
  await storePrintedBoards(page, BOARDS);
  let expected = 0;
  for (const id of ['first', 'wide', 'long']) expected += await ownSheets(page, id);
  expect(expected).toBeGreaterThan(3);

  await page.goto('/');
  await start(page).click();
  await expect(count(page)).toHaveText('Торкніться дошок, які треба надрукувати.');
  await expect(next(page)).toBeDisabled();
  await tick(page, 'Спершу зошит').check();
  // Anywhere on the card, and the choice stays when the search changes.
  await page.getByRole('searchbox').fill('ранок');
  await page.getByRole('article', { name: 'Ранок на дошку' }).click({ position: { x: 20, y: 20 } });
  await expect(count(page)).toHaveText('Вибрано дошок: 2, зараз не показано: 1');
  await page.getByRole('searchbox').fill('миття');
  await tick(page, 'Миття рук').check();
  await page.getByRole('searchbox').fill('');
  await expect(count(page)).toHaveText('Вибрано дошок: 3');
  await expect(tick(page, 'Перерва')).not.toBeChecked();
  await next(page).click();

  await expect(page).toHaveURL(/\/board\/print\?id=[a-z]+&id=[a-z]+&id=[a-z]+$/);
  await expect(page).toHaveTitle(/^Друк кількох дошок — /);
  await expect(sheets(page)).toHaveCount(expected);
  await expect(page.getByText(`Дошок: 3, разом ${expected} арк`)).toBeVisible();
  await expect(page.locator('app-print-hint')).toContainText('формат A4, книжкову орієнтацію');
  // One paper for the whole job at 100%, no blank page, and no two sheets on one page.
  expect(await pdfPages(page)).toEqual(pages(expected, A4));

  // The landscape sheet lies on its side at its real size, inside the place of a portrait one. No
  // more than that place: WebKit would print the rest on an extra sheet. No less: it would enlarge
  // a job of landscape boards only.
  await page.emulateMedia({ media: 'print' });
  const [sheet, host] = await page
    .locator('app-print-sheet[data-format=whiteboard]')
    .evaluate((element) =>
      [element.querySelector('.sheet')!, element].map((el) => {
        const { width, height } = el.getBoundingClientRect();
        return [width, height].map((px) => Math.round((px * 25.4) / 96));
      }),
    );
  expect(sheet).toEqual([188, 275]);
  expect(host).toEqual([190, 275]);
  expect(await damagedLabels(page, '.card-label')).toEqual([]);
  await page.emulateMedia({ media: 'screen' });

  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', 'yes');
  });
  await page.getByRole('button', { name: 'Друкувати' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');

  // After a reload the same boards are here, and the way back has them ticked.
  await page.reload();
  await expect(sheets(page)).toHaveCount(expected);
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(count(page)).toHaveText('Вибрано дошок: 3');
  await expect(tick(page, 'Миття рук')).toBeChecked();
  await page.getByRole('button', { name: 'Скасувати' }).click();
  await expect(start(page)).toBeFocused();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(count(page)).toHaveText('');
});

test('boards of one paper print on it; of several, on A4 with their cards kept', async ({
  page,
}) => {
  const board = (id: string, paperSize: 'a4' | 'a5' | 'a3'): PrintedBoard => ({
    id,
    title: id,
    type: 'choice',
    count: 4,
    style: { paperSize },
  });
  await storePrintedBoards(page, [
    board('small', 'a5'),
    board('small2', 'a5'),
    board('plain', 'a4'),
    board('big', 'a3'),
    board('big2', 'a3'),
  ]);
  await page.goto('/board/print?id=small&id=small2');
  await expect(page.locator('app-print-hint')).toContainText('формат A5');
  expect(await pdfPages(page)).toEqual(pages(2, [148, 210]));

  await page.goto('/board/print?id=big&id=big2');
  await expect(page.locator('app-print-hint')).toContainText('формат A3');
  expect(await pdfPages(page)).toEqual(pages(2, [297, 420]));

  await page.goto('/board/print?id=small&id=plain&id=big');
  await expect(page.getByText('Дошки для A3 тут зменшено до A4: «big».')).toBeVisible();
  await expect(
    page.getByText('Картки дошок для A5 не зміняться, але аркуші будуть A4'),
  ).toContainText('«small»');
  await expect(sheets(page).first()).toHaveAttribute('data-paper', 'a5');
  expect(await pdfPages(page)).toEqual(pages(3, A4));
});

test('a deleted board and one without cards are left out, and it says so', async ({ page }) => {
  await seedChildren(page, {
    pictures: { p1: 'чистити зуби' },
    boards: [
      { id: 'a', title: 'Ранок', symbols: ['p1'] },
      { id: 'b', title: 'Вечір', symbols: ['p1', 'gone'] },
      { id: 'c', title: 'Порожня' },
    ],
  });
  await page.goto('/board/print?id=a&id=b&id=c&id=<b>x</b>&id=a');
  await expect(sheets(page)).toHaveCount(2);
  await expect(page.getByText('Дошок, яких уже немає на цьому пристрої: 1.')).toBeVisible();
  await expect(page.getByText('Ще немає карток, тому пропущено: «Порожня».')).toBeVisible();
  // Ticks print as on the board's own page.
  await expect(page.locator('.symbol-card.is-done')).toHaveCount(2);
  expect(await pdfPages(page)).toHaveLength(2);

  await page.goto('/board/print?id=nothing');
  await expect(page.getByText('Немає що друкувати.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Друкувати' })).toHaveCount(0);
  await page.getByRole('link', { name: 'До моїх дошок' }).click();
  await expect(start(page)).toBeVisible();
});

/** Gives stored boards to children, by name. */
function assignChildren(page: Page, names: Record<string, string>): Promise<void> {
  return page.evaluate(
    (names) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onsuccess = () => {
          const tx = open.result.transaction(['boards', 'childProfiles'], 'readwrite');
          const boards = tx.objectStore('boards');
          for (const [id, displayName] of Object.entries(names)) {
            tx.objectStore('childProfiles').put({
              id: 'child-' + id,
              displayName,
              favouriteRewardSymbolIds: [],
              preferredSymbolSize: 'M',
              boardColor: '#ffffff',
            });
            const read = boards.get(id);
            read.onsuccess = () => boards.put({ ...read.result, childProfileId: 'child-' + id });
          }
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    names,
  );
}

/** What the printed sheets hold, in mm: the size of all cards, and the names with what they cover. */
async function printedSheets(page: Page) {
  await page.emulateMedia({ media: 'print' });
  const found = await page.locator('.print-sheet').evaluateAll((sheets) =>
    sheets.map((sheet) => {
      const box = (el: Element) => el.getBoundingClientRect();
      const mm = (el: Element) =>
        [box(el).width, box(el).height].map((px) => Math.round((px * 254) / 96) / 10).join('×');
      const name = sheet.querySelector('.owner');
      const covers = (el: Element) => {
        const [a, b] = [box(name!), box(el)];
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      };
      const [outer, inner] = [box(sheet), name && box(name)];
      return {
        size: mm(sheet),
        body: mm(sheet.querySelector('.sheet-body')!),
        cards: [...sheet.querySelectorAll('.symbol-card, .workbook-strip, .cutout-cell')].map(mm),
        name: name?.textContent,
        inside:
          !inner ||
          (inner.left >= outer.left &&
            inner.right <= outer.right &&
            inner.top >= outer.top &&
            inner.bottom <= outer.bottom),
        covered: name
          ? [...sheet.querySelectorAll('.symbol-card, section, .attribution-text')].filter(covers)
              .length
          : 0,
      };
    }),
  );
  await page.emulateMedia({ media: 'screen' });
  return found;
}

test('boards of several children: the screen names them, the paper only when asked', async ({
  page,
}) => {
  const long = 'Олександра-Вікторія Петренко-Коваленко, друга група, вівторок і четвер';
  const same = BOARDS.map((board) => ({ ...board, title: 'Мій день' }));
  const small: PrintedBoard = { ...same[3], id: 'small', style: { paperSize: 'a5' } };
  await storePrintedBoards(page, [...same, small]);
  await assignChildren(page, { first: 'Марійка', wide: 'Іван', long, small: 'Юрко' });
  await page.goto('/');
  await start(page).click();
  await expect(
    page.getByRole('checkbox', { name: 'Надрукувати «Мій день», Марійка', exact: true }),
  ).toBeVisible();

  await page.goto('/board/print?id=first&id=wide&id=long&id=other&id=small');
  const headings = page.locator('.board > h2');
  await expect(headings).toHaveText([
    /— Марійка/,
    /— Іван/,
    /— Олександра/,
    /^\s*Мій день\s*$/,
    /Юрко/,
  ]);
  await expect(page.locator('.owner')).toHaveCount(0);
  await expect(page).not.toHaveTitle(/Марійка|Іван/);
  const without = await printedSheets(page);
  const count = without.length;
  expect(await pdfPages(page)).toEqual(pages(count, A4));

  const option = page.getByRole('checkbox', { name: 'Надрукувати ім’я дитини' });
  await expect(option).not.toBeChecked();
  await option.check();
  await expect(page.locator('.owner').first()).toBeVisible();
  const blank = (sheets: typeof without) =>
    sheets.map((sheet) => ({ ...sheet, name: undefined, inside: true, covered: 0 }));
  const named = await printedSheets(page);
  const strip = ({ name, inside, covered }: (typeof without)[number]) => ({
    name,
    inside,
    covered,
  });
  // Every sheet of the long schedule, and the turned landscape one, but not the board of nobody.
  expect(named.map(({ name }) => name)).toEqual([
    'Марійка',
    'Іван',
    ...Array(count - 4).fill(long),
    undefined,
    'Юрко',
  ]);
  for (const sheet of named.map(strip)) expect(sheet).toMatchObject({ inside: true, covered: 0 });
  // The same cards on the same sheets at the same scale.
  expect(blank(named)).toEqual(blank(without));
  expect(await pdfPages(page)).toEqual(pages(count, A4));

  const { violations } = await new AxeBuilder({ page }).analyze();
  const blocking = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
  expect(blocking.map(({ id }) => id)).toEqual([]);

  // The choice is kept, on the page of one board too, and never goes into the address.
  expect(page.url()).not.toContain('child');
  await page.goto('/board/wide/print');
  await expect(option).toBeChecked();
  await expect(page.locator('.owner')).toHaveText(['Іван']);
  await expect(page).not.toHaveTitle(/Іван/);
  expect(await pdfPages(page)).toEqual(pages(1, [297, 210]));
  await option.uncheck();
  await expect(page.locator('.owner')).toHaveCount(0);
  await page.goto('/board/other/print');
  await expect(sheets(page).first()).toBeVisible();
  await expect(option).toHaveCount(0);
});

test('the name has its place on the shorter sheets of Firefox', async ({ page }) => {
  await storePrintedBoards(page, BOARDS);
  await assignChildren(page, { first: 'Марійка', wide: 'Іван', long: 'Юрко' });
  await page.goto('/board/print?id=first&id=wide&id=long');
  await expect(sheets(page).first()).toBeVisible();
  expect(await asFirefox(page)).toBeGreaterThan(0);
  const without = await printedSheets(page);
  await page.getByRole('checkbox', { name: 'Надрукувати ім’я дитини' }).check();
  // The names are drawn a moment after the tick.
  await expect(page.locator('.owner')).toHaveCount(without.length);
  const named = await printedSheets(page);
  expect(named.map(({ cards, body, size }) => ({ cards, body, size }))).toEqual(
    without.map(({ cards, body, size }) => ({ cards, body, size })),
  );
  for (const sheet of named) {
    expect(sheet.name).toBeTruthy();
    expect(sheet).toMatchObject({ inside: true, covered: 0 });
  }
});

test('works from the keyboard alone', async ({ page }) => {
  await seedChildren(page, {
    pictures: { p1: 'чистити зуби' },
    boards: ['Ранок', 'Обід', 'Вечір'].map((title) => ({ id: title, title, symbols: ['p1'] })),
  });
  await start(page).press('Enter');
  // The newest board comes first.
  await expect(tick(page, 'Вечір')).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(tick(page, 'Обід')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(count(page)).toHaveText('Вибрано дошок: 2');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Скасувати' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(next(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sheets(page)).toHaveCount(2);
});

test('the focus is never lost: no board found, or one left', async ({ page }) => {
  await seedChildren(page, { boards: ['Ранок', 'Вечір'].map((title) => ({ id: title, title })) });
  await page.getByRole('searchbox').fill('щось інше');
  await expect(page.getByText('Дошок не знайдено')).toBeVisible();
  await start(page).press('Enter');
  const cancel = page.getByRole('button', { name: 'Скасувати' });
  await expect(cancel).toBeFocused();

  const other = await page.context().newPage();
  await other.goto('/');
  await other.getByRole('button', { name: 'Інші дії для «Ранок»' }).click();
  await other.getByRole('button', { name: 'Видалити', exact: true }).click();
  await other.locator('dialog[open]').getByRole('button', { name: 'Видалити' }).click();
  await expect(other.locator('app-board-card')).toHaveCount(1);
  await other.close();
  await page.getByRole('searchbox').fill('');
  await expect(page.locator('app-board-card')).toHaveCount(1);
  await cancel.press('Enter');
  await expect(page.getByRole('heading', { name: 'Збережені дошки' })).toBeFocused();
});

test('one board alone is not worth the button', async ({ page }) => {
  await seedChildren(page, { boards: [{ id: 'a', title: 'Ранок' }] });
  await expect(page.locator('app-board-card')).toHaveCount(1);
  await expect(start(page)).toHaveCount(0);
});

test.describe('320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('nothing scrolls sideways, and a double tap ticks nothing', async ({ page }) => {
    await storePrintedBoards(page, BOARDS);
    await page.goto('/');
    await start(page).dblclick();
    await expect(count(page)).toHaveText('Торкніться дошок, які треба надрукувати.');
    expect(await horizontalOverflow(page)).toBe(0);
    const boxes = page.locator('app-board-card').getByRole('checkbox');
    await boxes.nth(0).check();
    await boxes.nth(2).focus();
    // The bar with the count does not cover the card in focus.
    const bar = (await page.locator('.print-bar').boundingBox())!;
    const box = (await boxes.nth(2).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    await page.keyboard.press('Space');
    expect(await horizontalOverflow(page)).toBe(0);
    await next(page).click();
    await expect(sheets(page).first()).toBeVisible();
    await expect.poll(() => horizontalOverflow(page)).toBe(0);
  });
});

for (const width of [320, 390]) {
  test(`text at 200 % on a ${width} px phone: the bar does not cover the cards`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await storePrintedBoards(page, BOARDS);
    await page.goto('/');
    await page.addStyleTag({ content: 'html { font-size: 32px !important; }' });
    await start(page).click();
    await page.locator('app-board-card').getByRole('checkbox').nth(1).check({ timeout: 5000 });
    await expect(count(page)).toHaveText('Вибрано дошок: 1');
    expect(await horizontalOverflow(page)).toBe(0);
    await next(page).click();
    await expect(sheets(page).first()).toBeVisible();
  });
}

test('the filter by child is there again after the print page, and never in the address', async ({
  page,
}) => {
  await seedChildren(page, {
    children: { c1: 'Марко', c2: 'Соня' },
    boards: [
      { id: 'one', title: 'Ранок', child: 'c1' },
      { id: 'two', title: 'Вечір', child: 'c1' },
      { id: 'three', title: 'Обід', child: 'c2' },
    ],
  });
  const filter = page.getByLabel('Профіль дитини');
  const cards = page.locator('app-board-card');
  await expect(cards).toHaveCount(3);
  await filter.selectOption('Марко');
  await expect(cards).toHaveCount(2);
  await expect(page).toHaveURL(/\/$/);
  await start(page).click();
  await tick(page, 'Ранок').check();
  await next(page).click();
  await page.getByRole('button', { name: '← Назад' }).click();
  await expect(cards).toHaveCount(2);
  await expect(filter).toHaveValue('c1');
  await expect(tick(page, 'Ранок')).toBeChecked();
  await expect(page).toHaveURL(/\/$/);
  await expect(page).not.toHaveTitle(/Марко/);

  // So it is after a reload and after another Back; another tab has its own.
  await page.reload();
  await expect(cards).toHaveCount(2);
  await expect(filter).toHaveValue('c1');
  const other = await page.context().newPage();
  await other.goto('/');
  await expect(other.locator('app-board-card')).toHaveCount(3);
  await other.close();
  await page.goto('/stories');
  await page.goBack();
  await expect(cards).toHaveCount(2);

  // The way back to the list of a child who is deleted shows all boards.
  await page.goto('/stories');
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onsuccess = () => {
          const tx = open.result.transaction('childProfiles', 'readwrite');
          tx.objectStore('childProfiles').delete('c1');
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.goBack();
  await expect(cards).toHaveCount(3);
  await expect(filter).toHaveValue('');

  // Another visit by a link starts with all children again.
  await page.getByRole('navigation').getByRole('link', { name: 'Історії' }).first().click();
  await expect(page).toHaveURL(/\/stories$/);
  await page.getByRole('navigation').getByRole('link', { name: 'Дошки' }).first().click();
  await expect(cards).toHaveCount(3);
  await expect(filter).toHaveValue('');
});
