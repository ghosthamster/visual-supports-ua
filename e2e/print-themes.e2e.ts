// A print looks the same in every theme of the app.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { storePrintedBoards } from './print-boards';

const THEMES = ['night', 'calm', 'contrast'];

/** Opens the new item of a list made from a ready one, on its print page. */
async function printNew(page: Page, list: string, name: RegExp): Promise<void> {
  await page.goto(list);
  await page.getByRole('button', { name }).first().click();
  await page.waitForURL(new RegExp(`${list}/[^/]+(/edit)?$`));
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto(new URL(page.url()).pathname.replace(/\/edit$/, '') + '/print');
}

async function printed(page: Page, theme: string): Promise<Buffer> {
  await page.evaluate((theme) => (document.documentElement.dataset['theme'] = theme), theme);
  return page.screenshot({ fullPage: true, animations: 'disabled' });
}

/** Compares the open print view, as it goes to the printer, with the one of the day theme. */
async function expectSameInThemes(page: Page, sheet: string): Promise<void> {
  // First: the sheets of card sets are hidden on the screen.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator(sheet).first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Only those that print: a hidden lazy picture never loads.
    const shown = [...document.images].filter((image) => image.getClientRects().length);
    await Promise.all(shown.map((image) => image.decode().catch(() => undefined)));
  });
  await page.addStyleTag({ content: '*, ::before, ::after { transition: none !important; }' });
  const day = await printed(page, 'day');
  for (const theme of THEMES)
    expect((await printed(page, theme)).equals(day), `${theme} prints as day`).toBe(true);
  await page.emulateMedia({ media: 'screen' });
}

test('boards', async ({ page }) => {
  await storePrintedBoards(page, [
    { id: 'first', type: 'firstThen', count: 2 },
    { id: 'choice', type: 'choice', count: 4 },
    { id: 'token', type: 'token', count: 5 },
    { id: 'list', type: 'schedule', count: 6, style: { showDoneColumn: true } },
    { id: 'words', type: 'schedule', count: 3, style: { wordsOnly: true } },
    { id: 'wide', type: 'schedule', count: 5, style: { printFormat: 'whiteboard' } },
    { id: 'strips', type: 'token', count: 5, style: { printFormat: 'workbook' } },
  ]);
  for (const id of ['first', 'choice', 'token', 'list', 'words', 'wide', 'strips']) {
    await page.goto(`/board/${id}/print`);
    await expectSameInThemes(page, '.print-sheet app-symbol-card');
  }
  await page.goto('/board/list/print');
  const what = page.getByRole('combobox', { name: 'Що друкувати' });
  await what.selectOption('observation');
  await expectSameInThemes(page, 'app-observation-sheet .print-sheet');
  await what.selectOption('myDay');
  await expectSameInThemes(page, 'app-my-day-sheet .print-sheet');
});

test('a board with its own high contrast keeps it in every theme', async ({ page }) => {
  await storePrintedBoards(page, [
    { id: 'plain', type: 'schedule', count: 3 },
    { id: 'strong', type: 'schedule', count: 3, style: { highContrast: true } },
  ]);
  const frame = page.locator('.print-sheet .schedule-board');
  await page.goto('/board/strong/print');
  await expectSameInThemes(page, '.print-sheet app-symbol-card');
  await page.emulateMedia({ media: 'print' });
  await expect(frame).toHaveCSS('border-top-width', '5px');
  await page.goto('/board/plain/print');
  await printed(page, 'contrast');
  await expect(frame).toHaveCSS('border-top-width', '2px');
});

const VIEWS: [string, (page: Page) => Promise<unknown>, string][] = [
  [
    'week',
    async (page) => {
      await page.goto('/templates');
      await page.locator('.template-tile').filter({ hasText: 'Шкільний тиждень' }).click();
      await page.waitForURL(/\/board\/[^/]+\/edit$/);
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.goto(new URL(page.url()).pathname.replace('/edit', '/print'));
    },
    '.week-card',
  ],
  [
    'talk board',
    async (page) => {
      await page.goto('/talk');
      await page.getByRole('button', { name: 'Базові слова' }).click();
      await page.getByRole('button', { name: 'Друк на A4' }).click();
    },
    '.paper-cell',
  ],
  ['scale', (page) => printNew(page, '/scales', /^Мій голос/), '.poster-level'],
  [
    'story',
    (page) => printNew(page, '/stories', /^Створити копію історії «Я мию руки»/),
    '.print-sheet img',
  ],
  ['passport', (page) => printNew(page, '/passports', /паспорт/i), '.print-sheet .p-title'],
  [
    'keyring cards',
    (page) => printNew(page, '/keyrings', /^Мої прохання/),
    'app-keyring-print img',
  ],
  ['card set', (page) => page.goto('/sets/emotions'), '.print-sheet img'],
  ['who is here', (page) => page.goto('/sets/who-is-here'), 'app-who-is-here-page .print-sheet'],
  [
    'check the schedule',
    (page) => page.goto('/sets/check-schedule'),
    'app-check-schedule-page .print-sheet',
  ],
  ['writing paper', (page) => page.goto('/paper'), 'app-paper-page svg.sheet'],
  ['number shapes', (page) => page.goto('/number-shapes'), 'app-number-shape-page .sheet'],
  ['syllables', (page) => page.goto('/syllables'), 'app-syllables-page'],
  [
    'days until an event',
    async (page) => {
      await page.goto('/timer');
      await page.getByRole('button', { name: 'Скільки днів до…' }).click();
    },
    'app-days-until .print-sheet',
  ],
  ['guide', (page) => page.goto('/start'), 'app-start-page'],
];
for (const [name, open, sheet] of VIEWS) {
  test(name, async ({ page }) => {
    await open(page);
    await expectSameInThemes(page, sheet);
  });
}

test('worksheets', async ({ page }) => {
  await page.goto('/activities');
  const kinds = page.getByRole('group', { name: 'Вид завдання' }).getByRole('button');
  await expect(kinds).toHaveCount(9);
  for (const kind of await kinds.all()) {
    await kind.click();
    await expectSameInThemes(page, '.print-sheet');
  }
});
