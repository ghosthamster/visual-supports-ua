import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';

const THEME_STORAGE_KEY = 'vs-ua-theme';
const MM = 96 / 25.4;

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const blocking = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
  expect(
    blocking.map(({ id, impact, help, nodes }) => ({
      id,
      impact,
      help,
      targets: nodes.map(({ target }) => target.join(' ')).slice(0, 5),
    })),
  ).toEqual([]);
}

async function createFromPreset(page: Page, title = 'Мої прохання'): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Більше' }).click();
  await page.locator('#more-nav-popover').getByRole('link', { name: 'Картки на брелок' }).click();
  await page.waitForURL(/\/keyrings$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Картки на брелок' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await page.waitForURL(/\/keyrings\/[^/]+$/);
  await expect(page.getByLabel('Назва набору')).toHaveValue(title);
}

async function choose(page: Page, label: string, value: string): Promise<void> {
  await page.getByLabel(label).selectOption(value);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

/** A4 in PDF points (1/72 in); the browser rounds the page size by a fraction of a point. */
function expectA4(mediaBox: number[]): void {
  expect(mediaBox).toHaveLength(4);
  expect(mediaBox[0]).toBe(0);
  expect(mediaBox[1]).toBe(0);
  expect(mediaBox[2]).toBeCloseTo(595.28, 0);
  expect(mediaBox[3]).toBeCloseTo(841.89, 0);
}

/** The number of pages in the PDF the browser makes for the print layout. */
async function printedPages(page: Page): Promise<{ pages: number; mediaBox: number[] }> {
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString(
    'latin1',
  );
  const counts = [...pdf.matchAll(/\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)/g)].map((m) => +m[1]);
  const box = /\/MediaBox\s*\[\s*([\d.\s-]+)\]/.exec(pdf)?.[1].trim().split(/\s+/).map(Number);
  return { pages: Math.max(...counts), mediaBox: box ?? [] };
}

test('create a set from a preset, edit it, print it to PDF and restore it from a backup', async ({
  page,
}) => {
  await createFromPreset(page);
  await expect(page.locator('.card-row')).toHaveCount(10);

  // Rename a card, reorder and remove cards.
  const label = page.getByLabel('Підпис картки 2');
  await expect(label).toHaveValue('Допоможіть');
  await label.fill('Допоможіть мені');
  await label.blur();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.getByRole('button', { name: 'Перемістити картку 2 пізніше' }).click();
  await expect(page.getByLabel('Підпис картки 3')).toHaveValue('Допоможіть мені');
  await expect(page.getByRole('button', { name: 'Перемістити картку 3 пізніше' })).toBeFocused();
  await page.getByRole('button', { name: 'Видалити картку 1: Мені потрібна перерва' }).click();
  await expect(page.locator('.card-row')).toHaveCount(9);
  await expect(page.getByLabel('Підпис картки 1')).toHaveValue('Туалет');
  await expect(page.getByLabel('Підпис картки 1')).toBeFocused();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  await page.reload();
  await expect(page.locator('.card-row')).toHaveCount(9);
  await expect(page.getByLabel('Підпис картки 2')).toHaveValue('Допоможіть мені');

  // 9 cards of size M: one A4 sheet.
  await choose(page, 'Розмір картки', 'M');
  await page.getByRole('link', { name: 'Друк на A4' }).click();
  await page.waitForURL(/\/keyrings\/[^/]+\/print$/);
  await expect(page.locator('.sheet')).toHaveCount(1);
  await expect(page.locator('.card')).toHaveCount(9);
  await page.emulateMedia({ media: 'print' });
  const printed = await printedPages(page);
  expect(printed.pages).toBe(1);
  expectA4(printed.mediaBox);
  await page.emulateMedia({ media: 'screen' });

  // Back up, wipe everything and bring the set back.
  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  const backupPath = (await download.path())!;
  await page.getByRole('button', { name: 'Видалити всі дані' }).click();
  const eraseDialog = page.getByRole('dialog', { name: 'Видалити всі дані?' });
  await eraseDialog.getByLabel('Введіть ВИДАЛИТИ для підтвердження').fill('ВИДАЛИТИ');
  await eraseDialog.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();
  await page.goto('/keyrings');
  await expect(page.getByRole('link', { name: 'Мої прохання' })).toHaveCount(0);

  await page.goto('/settings');
  await page
    .locator('input[type="file"][aria-label="Файл резервної копії"]')
    .setInputFiles(backupPath);
  const restore = page.getByRole('dialog', { name: 'Відновити дані' });
  await expect(restore).toContainText('наборів на брелок — 1');
  await restore.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(page.getByText('Дані об’єднано.')).toBeVisible();
  await page.goto('/keyrings');
  await expect(page.getByRole('link', { name: 'Друк набору «Мої прохання»' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Показати набір «Мої прохання»' })).toBeVisible();
  await page.getByRole('link', { name: 'Мої прохання', exact: true }).click();
  await expect(page.locator('.card-row')).toHaveCount(9);
});

test('card actions use the shared quiet button and are at least 56 px tall', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await createFromPreset(page);
    const actions = page.getByRole('group', { name: 'Дії з карткою 1' });
    const buttons = actions.getByRole('button');
    expect(await buttons.count()).toBeGreaterThanOrEqual(3);
    for (const button of await buttons.all()) {
      await expect(button).toHaveClass(/vs-btn--quiet/);
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(56);
    }
    expect(await horizontalOverflow(page)).toBe(0);
  }
});

test('focus follows the card through the picker, reordering and removal', async ({ page }) => {
  await page.goto('/keyrings');
  await page.getByRole('button', { name: 'Порожній набір' }).click();
  const add = page.getByRole('button', { name: 'Додати картку' });
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  for (const [index, word] of ['пити', 'їсти'].entries()) {
    await add.click();
    await picker.getByRole('searchbox').fill(word);
    await picker.locator('[data-tile^="search:"]').first().click();
    await picker.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(page.getByLabel(`Підпис картки ${index + 1}`)).toBeFocused();
  }

  await page.getByRole('button', { name: 'Без малюнка: картка 2' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Обрати малюнок картки 2' })).toBeFocused();
  await page.getByRole('button', { name: 'Перемістити картку 2 раніше' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Перемістити картку 1 пізніше' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Перемістити картку 2 раніше' })).toBeFocused();
  await page.getByRole('button', { name: /^Видалити картку 2:/ }).press('Enter');
  await expect(page.getByLabel('Підпис картки 1')).toBeFocused();
  await page.getByRole('button', { name: /^Видалити картку 1:/ }).press('Enter');
  await expect(add).toBeFocused();
});

test('symbol deletion warns about the set and preserves the edited card label', async ({
  page,
}) => {
  await createFromPreset(page);
  const editorUrl = page.url();
  const label = page.getByLabel('Підпис картки 1', { exact: true });
  await label.fill('Час відпочити');
  await label.blur();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  await page.goto('/symbols');
  const remove = page.getByRole('button', { name: 'Видалити: мені потрібна перерва' });
  await remove.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('в 1 наборі карток на брелок');
  await dialog.getByRole('button', { name: 'Скасувати' }).click();
  await remove.click();
  await dialog
    .getByRole('button', { name: 'Видалити й прибрати з наборів карток на брелок' })
    .click();
  await expect(remove).toHaveCount(0);

  await page.goto(editorUrl);
  await expect(label).toHaveValue('Час відпочити');
  await expect(page.locator('.card-row').first().locator('img')).toHaveCount(0);
});

test('picture-only cards have accessible names and fall back to text offline', async ({ page }) => {
  await createFromPreset(page);
  await page.getByRole('combobox', { name: 'Підпис', exact: true }).selectOption('none');
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.getByRole('link', { name: 'Друк на A4' }).click();
  const first = page.locator('.card').first();
  await expect(first.getByRole('img', { name: 'Мені потрібна перерва' })).toBeVisible();
  await expect(first.locator('.label')).toHaveCount(0);
  await page.route('https://static.arasaac.org/**', (route) => route.abort());
  // Nor do the pictures that ship with the app.
  await page.route('**/pictograms/*.png', (route) => route.abort());
  await page.reload();
  await expect(first.locator('.label--big')).toHaveText('Мені потрібна перерва');
  const notice = page.getByText(/Не всі малюнки завантажилися/);
  await expect(notice).toBeVisible();
  await expect(page.locator('.card img')).toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  await expect(notice).toBeHidden();
  await expect(page.locator('.label--big')).toHaveCount(10);
  await expect(first.locator('.label--big')).toBeVisible();
});

test.describe('print to PDF', () => {
  test.beforeEach(async ({ page }) => {
    await createFromPreset(page);
  });

  const cases: { name: string; size: string; sides: string; pages: number; sheets: number }[] = [
    // 10 requests: S fits 15 per sheet, M 9, L 4.
    { name: 'S single', size: 'S', sides: 'single', pages: 1, sheets: 1 },
    { name: 'M single', size: 'M', sides: 'single', pages: 2, sheets: 2 },
    { name: 'L single', size: 'L', sides: 'single', pages: 3, sheets: 3 },
    // Double-sided: a back page for every front page.
    { name: 'S duplex', size: 'S', sides: 'duplex', pages: 2, sheets: 2 },
    { name: 'M duplex', size: 'M', sides: 'duplex', pages: 4, sheets: 4 },
    { name: 'L duplex', size: 'L', sides: 'duplex', pages: 6, sheets: 6 },
    // Folded cards are twice as tall: S 6 per sheet, M 3, L 2.
    { name: 'S fold', size: 'S', sides: 'fold', pages: 2, sheets: 2 },
    { name: 'M fold', size: 'M', sides: 'fold', pages: 4, sheets: 4 },
    { name: 'L fold', size: 'L', sides: 'fold', pages: 5, sheets: 5 },
  ];

  for (const { name, size, sides, pages, sheets } of cases) {
    test(`${name}: ${pages} page(s) on A4`, async ({ page }) => {
      await choose(page, 'Розмір картки', size);
      await choose(page, 'Двобічний друк / складання', sides);
      await page.getByRole('link', { name: 'Друк на A4' }).click();
      await page.waitForURL(/\/keyrings\/[^/]+\/print$/);
      await expect(page.locator('.sheet')).toHaveCount(sheets);
      await page.emulateMedia({ media: 'print' });
      // Nothing but the sheets prints: no app chrome, no blank trailing page.
      await expect(page.locator('.app-header')).toBeHidden();
      await expect(page.locator('.print-tools')).toBeHidden();
      const printed = await printedPages(page);
      expect(printed.pages).toBe(pages);
      expectA4(printed.mediaBox);
    });
  }
});

test('cards print at their exact size, and the back page is mirrored over the front', async ({
  page,
}) => {
  await createFromPreset(page);
  await choose(page, 'Двобічний друк / складання', 'duplex');
  for (const [size, widthMm, heightMm] of [
    ['S', 50, 50],
    ['M', 60, 80],
    ['L', 70, 100],
  ] as const) {
    await choose(page, 'Розмір картки', size);
    await page.getByRole('link', { name: 'Друк на A4' }).click();
    await page.waitForURL(/\/keyrings\/[^/]+\/print$/);
    await page.emulateMedia({ media: 'print' });
    const front = page.locator('.sheet').first();
    const back = page.locator('.sheet').nth(1);
    const card = front.locator('.card').first();
    const box = (await card.boundingBox())!;
    expect(box.width, `${size} width`).toBeCloseTo(widthMm * MM, 0);
    expect(box.height, `${size} height`).toBeCloseTo(heightMm * MM, 0);

    // The same card on the back page sits at the mirrored x and the same y.
    const frontSheet = (await front.boundingBox())!;
    const backSheet = (await back.boundingBox())!;
    const behind = (await back.locator('.card').first().boundingBox())!;
    const frontLeft = box.x - frontSheet.x;
    const backLeft = behind.x - backSheet.x;
    expect(backLeft + behind.width + frontLeft, `${size} mirrored`).toBeCloseTo(210 * MM, 0);
    expect(behind.y - backSheet.y, `${size} same row`).toBeCloseTo(box.y - frontSheet.y, 0);

    // Measure the rendered marks including the rounded border, not just their CSS offsets.
    const hole = (await card.locator('.hole').first().boundingBox())!;
    const backHole = (await back.locator('.hole').first().boundingBox())!;
    expect(hole.width).toBeCloseTo(6 * MM, 0);
    expect(hole.x - box.x).toBeCloseTo(3 * MM, 0);
    expect(hole.y - box.y).toBeCloseTo(3 * MM, 0);
    expect(hole.x - frontSheet.x + backHole.x - backSheet.x + backHole.width).toBeCloseTo(
      210 * MM,
      0,
    );
    expect(hole.y - frontSheet.y).toBeCloseTo(backHole.y - backSheet.y, 0);
    await page.emulateMedia({ media: 'screen' });
    await page.goBack();
    await expect(page.getByLabel('Назва набору')).toBeVisible();
  }
});

test('rounded folded cards have matching punch marks across the fold', async ({ page }) => {
  await createFromPreset(page);
  await choose(page, 'Двобічний друк / складання', 'fold');
  await choose(page, 'Отвір для кільця', 'br');
  await page.getByRole('link', { name: 'Друк на A4' }).click();
  await page.emulateMedia({ media: 'print' });
  const card = page.locator('.card').first();
  const box = (await card.boundingBox())!;
  const fold = (await page.locator('.fold').first().boundingBox())!;
  const upper = (await card.locator('.hole').first().boundingBox())!;
  const lower = (await card.locator('.hole').last().boundingBox())!;
  expect(fold.y - box.y).toBeCloseTo(80 * MM, 0);
  expect(lower.x).toBeCloseTo(upper.x, 0);
  expect(lower.y + lower.height - fold.y).toBeCloseTo(fold.y - upper.y, 0);
  expect(box.y + box.height - lower.y - lower.height).toBeCloseTo(3 * MM, 0);
});

test('the hole mark follows the chosen corner and rounded corners can be switched off', async ({
  page,
}) => {
  await createFromPreset(page);
  await page.getByLabel('Заокруглені кути').uncheck();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  for (const [value, right, bottom] of [
    ['tl', false, false],
    ['tr', true, false],
    ['bl', false, true],
    ['br', true, true],
  ] as const) {
    await choose(page, 'Отвір для кільця', value);
    await page.getByRole('link', { name: 'Друк на A4' }).click();
    await page.waitForURL(/\/keyrings\/[^/]+\/print$/);
    const card = page.locator('.card').first();
    await expect(card).not.toHaveClass(/is-rounded/);
    const cardBox = (await card.boundingBox())!;
    const hole = (await card.locator('.hole').boundingBox())!;
    const dx = hole.x + hole.width / 2 - cardBox.x;
    const dy = hole.y + hole.height / 2 - cardBox.y;
    expect(dx > cardBox.width / 2, `${value} right`).toBe(right);
    expect(dy > cardBox.height / 2, `${value} bottom`).toBe(bottom);
    await page.goBack();
    await expect(page.getByLabel('Назва набору')).toBeVisible();
  }
  await choose(page, 'Отвір для кільця', 'none');
  await page.getByRole('link', { name: 'Друк на A4' }).click();
  await expect(page.locator('.hole')).toHaveCount(0);
});

test('show mode reads a card aloud', async ({ page }) => {
  const spoken: string[] = [];
  await page.exposeFunction('recordKeyringSpeech', (message: string) => spoken.push(message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: Object.assign(new EventTarget(), {
        getVoices: () => [{ lang: 'uk-UA' }],
        cancel: () => undefined,
        speak: (u: SpeechSynthesisUtterance) =>
          Reflect.get(window, 'recordKeyringSpeech')([u.text, u.lang].join('/')),
      }),
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
  });
  await createFromPreset(page);
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  await page.waitForURL(/\/keyrings\/[^/]+\/show$/);
  await page.getByRole('button', { name: 'Мені потрібна перерва' }).click();
  await expect.poll(() => spoken).toEqual(['Мені потрібна перерва/uk-UA']);
  await expectNoSeriousViolations(page);
});

for (const theme of ['day', 'night', 'contrast'] as const) {
  test(`axe and responsive layout across keyring pages in ${theme} theme`, async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await page.goto('/keyrings');
    await expect(page.getByRole('heading', { level: 1, name: 'Картки на брелок' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectNoSeriousViolations(page);
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await horizontalOverflow(page), `list @ ${width}px`).toBe(0);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: /^Емоції/ }).click();
    await page.waitForURL(/\/keyrings\/[^/]+$/);
    await expect(page.getByLabel('Назва набору')).toHaveValue('Емоції');
    await expectNoSeriousViolations(page);
    for (const width of [320, 768, 1400]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await horizontalOverflow(page), `editor @ ${width}px`).toBe(0);
    }

    await page.setViewportSize({ width: 1024, height: 768 });
    await choose(page, 'Двобічний друк / складання', 'duplex');
    await page.getByRole('link', { name: 'Друк на A4' }).click();
    await page.waitForURL(/\/keyrings\/[^/]+\/print$/);
    await expect(page.locator('.sheet')).toHaveCount(2);
    await expectNoSeriousViolations(page);
    await page.setViewportSize({ width: 320, height: 760 });
    // The preview follows the screen with the next frame.
    await expect.poll(() => horizontalOverflow(page), { message: 'print @ 320px' }).toBe(0);
  });
}

test('a removed card can be put back in its place, and a double click only removes', async ({
  page,
}) => {
  await createFromPreset(page);
  const labels = () =>
    page
      .locator('.card-row input')
      .evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value));
  await expect(page.locator('.card-row')).toHaveCount(10);
  const before = await labels();
  const restore = page.getByRole('button', { name: /^Повернути картку/ });

  await page.getByRole('button', { name: /^Видалити картку 3:/ }).dblclick();
  await expect(page.locator('.card-row')).toHaveCount(9);
  await expect(restore).toHaveText(`Повернути картку «${before[2]}»`);
  await page.waitForTimeout(400); // The rest of the double click is over.
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await restore.click();
  await expect(page.getByLabel('Підпис картки 3')).toBeFocused();
  expect(await labels()).toEqual(before);
  await expect(restore).toHaveCount(0);

  // The last card, and by keyboard.
  await page.getByRole('button', { name: /^Видалити картку 10:/ }).press('Enter');
  await expect(page.locator('.card-row')).toHaveCount(9);
  await restore.press('Enter');
  await expect(page.getByLabel('Підпис картки 10')).toBeFocused();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await expect(page.locator('.card-row')).toHaveCount(10);
  expect(await labels()).toEqual(before);
});

test('an empty label holds back only itself, and a lost tab keeps the other edits', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await createFromPreset(page);
  const label = (n: number) => page.getByLabel(`Підпис картки ${n}`, { exact: true });
  await label(10).click();
  await page.evaluate(() => {
    // The worst place for a message that sticks to the bottom: the field is right there.
    const field = document.activeElement!;
    scrollBy(0, field.getBoundingClientRect().bottom - (innerHeight - 100));
  });
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  await expect(page.locator('app-save-problem')).toBeVisible();
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  await expect
    .poll(async () => {
      const [field, bar] = [await box('#card-label-9'), await box('app-save-problem')];
      return field.y + field.height <= bar.y;
    })
    .toBe(true);
  const [input, note] = [await box('#card-label-9'), await box('#card-label-error-9')];
  expect(note.y - (input.y + input.height)).toBeLessThan(20);
  for (let n = 1; n <= 9; n++) await label(n).fill(`Нове ${n}`);

  // Far from the top of the page, the teacher still sees that something is not saved.
  const problem = page.locator('app-save-problem');
  await expect(problem.getByRole('alert')).toContainText('підпис для картки 10');
  await expect(problem).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.save-status')).toHaveText('Збережено не все');
  await expect(label(10)).toHaveAttribute('aria-invalid', 'true');
  await expect(label(10)).toHaveAccessibleDescription(/Порожній підпис не збережено/);
  expect(await horizontalOverflow(page)).toBe(0);
  await problem.getByRole('button', { name: 'До поля' }).click();
  await expect(label(10)).toBeFocused();
  await expect(label(10)).toBeInViewport({ ratio: 1 });

  // The phone throws the tab away: nothing can be asked or saved at that moment.
  const url = page.url();
  const context = page.context();
  await page.close();
  const again = await context.newPage();
  await again.goto(url);
  const kept = again.getByLabel(/^Підпис картки/);
  await expect(kept).toHaveCount(10);
  for (let n = 1; n <= 9; n++) await expect(kept.nth(n - 1)).toHaveValue(`Нове ${n}`);
  await expect(kept.nth(9)).not.toHaveValue('');
});
