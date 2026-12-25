import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { brokenWords, expect, horizontalOverflow, mockArasaac, test } from './fixtures';
import { type ScheduleStep, setStyle, storeSchedule } from './own-schedule';

// «Зміна плану»: the child sees which step is off and what is instead of it.

const PLAIN: ScheduleStep[] = ['Ранкове коло', 'Прогулянка', 'Малювання', 'Обід', 'Сон'].map(
  (label) => ({ label, photo: true }),
);
const CHANGED: ScheduleStep[] = [
  { ...PLAIN[0], done: true },
  { ...PLAIN[1], cancelled: true },
  { label: 'Мультфільм', photo: true, replaces: true },
  { ...PLAIN[3], cancelled: true },
  PLAIN[4],
];

async function store(page: Page, steps: ScheduleStep[], id = 'day') {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  await storeSchedule(page, id, 'Мій день', steps);
}

const card = (page: Page, number: number) =>
  page.getByRole('button', { name: new RegExp(`^Картка ${number}\\b`) });
const tools = (page: Page) => page.getByRole('dialog', { name: /^Картка/ });
const step = (page: Page, name: string) =>
  page.locator('app-board-view button.symbol-card').filter({ hasText: name });
const captions = (page: Page) =>
  page.locator('app-schedule-board app-symbol-card .card-label').allTextContents();

async function seriousProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => [id, nodes.map(({ target }) => target.join(' '))]);
}

async function choosePicture(page: Page) {
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
}

test('the teacher replaces a step, and the child sees it at once', async ({ page }) => {
  await store(page, [{ ...PLAIN[0], done: true }, ...PLAIN.slice(1)]);
  await page.goto('/board/day/show');
  await expect(step(page, 'Прогулянка')).toBeVisible();

  // The same browser, another tab.
  const editor = await page.context().newPage();
  await mockArasaac(editor);
  await editor.goto('/board/day/edit');
  await card(editor, 2).click();
  await tools(editor).getByRole('button', { name: 'Замінити іншим' }).click();
  await choosePicture(editor);
  await expect(card(editor, 2)).toContainText('Скасовано');
  await expect(card(editor, 3)).toContainText('пити');
  await expect(card(editor, 4)).toContainText('Малювання');

  await expect(step(page, 'Прогулянка')).toHaveCount(0);
  await expect(page.locator('.schedule-row.is-cancelled')).toContainText('Скасовано');
  expect(await captions(page)).toEqual([
    'Ранкове коло',
    'Прогулянка',
    'пити',
    'Малювання',
    'Обід',
    'Сон',
  ]);
  const instead = page.getByRole('button', { name: /^Замість «Прогулянка» буде «пити»/ });
  await expect(page.getByText('Готово: 1 / 5')).toBeVisible();

  // A tap on the cancelled card does nothing; one on the new step ticks it.
  await page.locator('.symbol-card.is-cancelled').click();
  await expect(page.getByText('Готово: 1 / 5')).toBeVisible();
  await page.waitForTimeout(600);
  await instead.click();
  await expect(page.getByText('Готово: 2 / 5')).toBeVisible();
  await expect(step(page, 'Малювання')).toHaveClass(/is-highlighted/);
  await page.reload();
  await expect(page.getByText('Готово: 2 / 5')).toBeVisible();
  await expect(page.locator('.symbol-card.is-cancelled')).toHaveCount(1);

  // A new day: the usual plan is back, and the undo brings the change back.
  // Back in the editor, which looks for the ticks made meanwhile.
  await editor.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(editor.locator('.symbol-card.is-done')).toHaveCount(2);
  await editor.getByRole('button', { name: 'Повернути звичайний план' }).click();
  await expect(card(editor, 3)).toContainText('Малювання');
  await expect(card(editor, 1)).toBeFocused();
  await expect(step(page, 'Прогулянка')).toBeVisible();
  await expect(step(page, 'пити')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Скасувати останню зміну' }).click();
  await expect(card(editor, 2)).toContainText('Скасовано');
  await expect(page.locator('.symbol-card.is-cancelled')).toHaveCount(1);
});

test('a step is cancelled, moved with its replacement, returned; a new one is put after it', async ({
  page,
}) => {
  await store(page, PLAIN);
  await page.goto('/board/day/edit');
  await card(page, 2).click();
  await tools(page).getByRole('button', { name: 'Скасувати крок' }).click();
  const back = tools(page).getByRole('button', { name: 'Повернути крок' });
  await expect(back).toBeFocused();
  await back.click();
  await expect(tools(page).getByRole('button', { name: 'Скасувати крок' })).toBeFocused();
  await tools(page).getByRole('button', { name: 'Вставити після' }).click();
  // Leaving the picker changes nothing.
  await page.getByRole('dialog', { name: 'Вибір символу' }).press('Escape');
  await expect(card(page, 6)).toHaveCount(0);
  await card(page, 2).click();
  await tools(page).getByRole('button', { name: 'Вставити після' }).click();
  await choosePicture(page);
  await expect(card(page, 3)).toContainText('пити');
  await expect(page.locator('.plan-changed')).toHaveCount(0);

  await card(page, 4).click();
  await tools(page).getByRole('button', { name: 'Замінити іншим' }).click();
  await choosePicture(page);
  await card(page, 4).click();
  await expect(tools(page)).toContainText('Замість цього кроку буде «пити»');
  await tools(page).getByRole('button', { name: '↑ Раніше' }).click();
  await tools(page).getByRole('button', { name: 'Готово' }).click();
  await expect(card(page, 3)).toContainText('Малювання');
  await expect(card(page, 3)).toContainText('Скасовано');
  await expect(card(page, 4)).toContainText('пити');
  await card(page, 3).click();
  await tools(page).getByRole('button', { name: 'Повернути крок' }).click();
  await tools(page).getByRole('button', { name: 'Готово' }).click();
  await expect(page.locator('.card-entry')).toHaveCount(6);
  await expect(page.locator('.cancelled-tag')).toHaveCount(0);
});

test('the very step on the screen is cancelled: the next one comes, and nothing is celebrated', async ({
  page,
}) => {
  await store(page, [{ ...PLAIN[0], done: true }, PLAIN[1], PLAIN[2]]);
  await setStyle(page, 'day', { showMode: 'step' });
  await page.goto('/board/day/show');
  const progress = page.locator('.step-progress-label');
  await expect(progress).toContainText('Крок 2 з 3: Прогулянка');
  const editor = await page.context().newPage();
  await mockArasaac(editor);
  await editor.goto('/board/day/edit');
  for (const number of [2, 3]) {
    await card(editor, number).click();
    await tools(editor).getByRole('button', { name: 'Скасувати крок' }).click();
    await tools(editor).getByRole('button', { name: 'Готово' }).click();
    if (number === 2) {
      await expect(progress).toContainText('Крок 2 з 2: Малювання');
      await expect(page.locator('app-plan-change-note')).toContainText('Скасовано: Прогулянка');
    }
  }
  // The adult cancelled the last step to do, the child has done nothing just now.
  await expect(page.getByText('Усі кроки виконано')).toBeVisible();
  await expect(page.locator('app-board-celebration')).toHaveCount(0);
});

test('a tap on a step that was cancelled meanwhile does not tick it', async ({ page }) => {
  await store(page, PLAIN);
  await page.goto('/board/day/show');
  await expect(step(page, 'Прогулянка')).toBeVisible();
  // The page still reads the board once more when it begins to watch it.
  await page.waitForTimeout(1000);
  // Written past the app, so this tab hears of it only with the tap.
  await storeSchedule(
    page,
    'day',
    'Мій день',
    PLAIN.map((entry, i) => (i === 1 ? { ...entry, cancelled: true } : entry)),
  );
  await step(page, 'Прогулянка').click();
  await expect(page.locator('.schedule-row.is-cancelled')).toHaveCount(1);
  await expect(page.getByText('Готово: 0 / 4')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Готово: 0 / 4')).toBeVisible();
});

test('a day of a week takes a change of its own', async ({ page }) => {
  await page.goto('/templates');
  await page.locator('.template-tile').filter({ hasText: 'Шкільний тиждень' }).click();
  await page.getByRole('button', { name: 'Вівторок, 2 картки' }).click();
  await card(page, 1).click();
  await tools(page).getByRole('button', { name: 'Замінити іншим' }).click();
  await choosePicture(page);
  await expect(page.getByRole('button', { name: 'Вівторок, 3 картки' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Вівторок, 1. скасовано: письмо' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Понеділок, 3 картки' })).toBeVisible();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  expect(await seriousProblems(page)).toEqual([]);
  const show = page.url().replace(/edit$/, 'show');
  // A Tuesday: the week opens on the day of the change, whenever the test runs.
  await page.clock.setFixedTime(await page.evaluate(() => new Date(2026, 11, 15, 9).getTime()));
  await page.goto(show);
  await expect(page.locator('.day-nav')).toContainText('Вівторок');
  await expect(page.locator('.schedule-row.is-cancelled')).toHaveCount(1);
  await page.goto(show.replace(/show$/, 'print'));
  await expect(page.locator('.week-card app-cancel-mark')).toHaveCount(1);
});

test('the usual plan of one day of a week comes back, another day keeps its change', async ({
  page,
}) => {
  await page.goto('/templates');
  await page.locator('.template-tile').filter({ hasText: 'Шкільний тиждень' }).click();
  for (const day of ['Понеділок', 'Вівторок']) {
    await page.getByRole('button', { name: new RegExp(`^${day}, \\d картки`) }).click();
    await card(page, 1).click();
    await tools(page).getByRole('button', { name: 'Скасувати крок' }).click();
    await tools(page).getByRole('button', { name: 'Готово' }).click();
  }
  const cancelled = (day: string) =>
    page.getByRole('button', { name: new RegExp(`^${day}, 1\\. скасовано`) });
  await expect(cancelled('Понеділок')).toBeVisible();
  await expect(page.locator('.plan-changed')).toContainText('План цього дня змінено');
  await page.getByRole('button', { name: 'Повернути звичайний план' }).click();
  await expect(cancelled('Вівторок')).toHaveCount(0);
  await expect(cancelled('Понеділок')).toBeVisible();
});

for (const [name, style] of Object.entries({
  vertical: {},
  horizontal: { orientation: 'horizontal' },
  strip: { printFormat: 'workbook' },
  whiteboard: { printFormat: 'whiteboard' },
} as const)) {
  test(`the marks change no size and no page on paper: ${name}`, async ({ page }) => {
    const sheets = async (id: string) => {
      await page.goto(`/board/${id}/print`);
      await expect(page.locator('app-print-sheet app-symbol-card img').first()).toBeVisible();
      await page.emulateMedia({ media: 'print' });
      const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString(
        'latin1',
      );
      const boxes = await page
        .locator('app-print-sheet app-symbol-card, app-print-sheet .card-media')
        .evaluateAll((cards) =>
          cards.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return [x, y, width, height].map(Math.round);
          }),
        );
      await page.emulateMedia({ media: 'screen' });
      return { pages: pdf.match(/\/Type\s*\/Page\b/g)!.length, boxes };
    };
    await store(page, CHANGED);
    await storeSchedule(
      page,
      'plain',
      'Мій день',
      CHANGED.map(({ label, photo, done }) => ({ label, photo, done })),
    );
    for (const id of ['day', 'plain']) await setStyle(page, id, style);
    const plain = await sheets('plain');
    expect(await sheets('day')).toEqual(plain);
    const marks = page.locator('app-print-sheet app-cancel-mark');
    expect(await marks.count()).toBeGreaterThanOrEqual(2);
    // The word is inside the picture.
    const outside = await marks.evaluateAll(
      (all) =>
        all.filter((mark) => {
          const area = mark.getBoundingClientRect();
          const word = mark.querySelector('span')!.getBoundingClientRect();
          return word.left < area.left || word.right > area.right || word.top < area.top;
        }).length,
    );
    expect(outside).toBe(0);
  });
}

const VIEWS = {
  list: {},
  row: { orientation: 'horizontal' },
  nowNext: { showMode: 'nowNext' },
  step: { showMode: 'step' },
} as const;

for (const theme of ['day', 'night', 'calm', 'contrast']) {
  test(`axe, ${theme} theme: a changed plan in the editor and every view`, async ({ page }) => {
    test.slow();
    await page.addInitScript((value) => localStorage.setItem('vs-ua-theme', value), theme);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Without a tick: the pale look of a done step is older than this and not what is checked here.
    await store(page, [PLAIN[0], ...CHANGED.slice(1)]);
    // WebKit may still draw a button of the dialog as disabled for a moment: only what stays counts.
    const check = () => expect.poll(() => seriousProblems(page), { timeout: 10_000 }).toEqual([]);
    await page.goto('/board/day/edit');
    await expect(card(page, 2)).toBeVisible();
    await check();
    await card(page, 2).click();
    await check();
    for (const style of Object.values(VIEWS)) {
      await page.goto('/board/day/edit');
      await setStyle(page, 'day', { showMode: 'all', orientation: 'vertical', ...style });
      await page.goto('/board/day/show');
      await expect(step(page, 'Мультфільм').or(page.locator('.step-stage'))).toBeVisible();
      await check();
    }
  });
}

for (const text of ['100%', '200%']) {
  test(`320 px, text at ${text}: a changed plan stays inside the screen`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 320, height: 640 });
    await store(page, CHANGED);
    const enlarge = () => page.addStyleTag({ content: `html { font-size: ${text} !important }` });
    await page.goto('/board/day/edit');
    await enlarge();
    await expect(page.getByRole('button', { name: 'Повернути звичайний план' })).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
    await card(page, 2).click();
    expect(await tools(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    for (const style of Object.values(VIEWS)) {
      await page.goto('/board/day/edit');
      await setStyle(page, 'day', { showMode: 'all', orientation: 'vertical', ...style });
      await page.goto('/board/day/show');
      await expect(step(page, 'Мультфільм').or(page.locator('.step-stage'))).toBeVisible();
      await enlarge();
      expect(await horizontalOverflow(page)).toBe(0);
      const words = page.locator('.step-tags, app-plan-change-note, .strip-dot');
      expect(await brokenWords(words)).toEqual([]);
      const cut = await page
        .locator('.step-tags')
        .evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).length);
      expect(cut).toBe(0);
    }
  });
}
