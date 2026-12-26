import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { brokenWords, damagedLabels, expect, horizontalOverflow, test } from './fixtures';
import { launchKidScreen } from './kid-helpers';
import { asFirefox } from './print-boards';

async function checkAccessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  // Monday in the browser's local time zone.
  await page.clock.setFixedTime(await page.evaluate(() => new Date(2026, 11, 14, 9).getTime()));
});

test('create, label, copy and show independent days', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Тиждень/ }).click();
  await expect(page.getByLabel('Назва дошки')).toHaveValue('Тиждень');
  await expect(page.locator('.column:visible')).toHaveCount(5);
  await page.getByRole('button', { name: 'Додати картку' }).click();
  await page.getByRole('button', { name: /^Понеділок, 1\. Обрати/ }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await page.getByRole('button', { name: /^Картка 1/ }).click();
  await page.getByLabel('Підпис на цій дошці').fill('Випити води');
  await page.getByRole('button', { name: 'Готово', exact: true }).click();
  await page.getByLabel(/Нотатка на день/).fill('Взяти пляшку');
  await page.getByRole('button', { name: 'Копіювати день' }).click();
  await page.getByRole('checkbox', { name: 'Вівторок' }).check();
  await page.getByRole('checkbox', { name: 'Четвер' }).check();
  await page.getByRole('button', { name: 'Скопіювати' }).click();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Вівторок, 1 картка' })).toBeVisible();
  await checkAccessibility(page);
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  await expect(page.locator('.day-nav')).toContainText('Понеділок');
  await expect(page.locator('.note')).toHaveText('Взяти пляшку');
  await checkAccessibility(page);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.day-nav')).toContainText('Вівторок');
  await page.getByRole('button', { name: /Випити води/ }).click();
  await expect(page.locator('.celebration-overlay')).toBeVisible();
  await page.getByRole('button', { name: 'Попередній день' }).click();
  await expect(page.locator('button.symbol-card')).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await page.getByRole('button', { name: 'Наступний день' }).click();
  await expect(page.locator('button.symbol-card')).toHaveAttribute('aria-pressed', 'true');
});

test('360×640 editor shows a single day and keyboard moves focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/board/new/week');
  await page.getByRole('button', { name: 'Пн–Нд' }).click();
  await expect(page.locator('.day-tab:visible')).toHaveCount(7);
  await expect(page.locator('.column:visible')).toHaveCount(1);
  await page.getByRole('button', { name: 'Понеділок, 0 карток' }).press('ArrowLeft');
  await expect(page.getByRole('button', { name: 'Неділя, 0 карток' })).toBeFocused();
  await page.getByRole('button', { name: 'Додати картку' }).click();
  await expect(page.getByRole('button', { name: 'Неділя, 1 картка' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await horizontalOverflow(page)).toBe(0);
  await checkAccessibility(page);
  await page.getByRole('button', { name: 'Понеділок, 0 карток' }).click();
  await expect(page.locator('button.symbol-card:visible')).toHaveCount(0);
});

test('kid screen opens the local day with the phone layout and reduced motion', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(await page.evaluate(() => new Date(2026, 11, 20, 9).getTime()));
  const title = 'Тиждень дозвілля';
  await page.goto('/templates');
  await page.locator('.template-tile').filter({ hasText: title }).click();
  await expect(page.getByRole('button', { name: 'Неділя, 2 картки' })).toHaveAttribute(
    'aria-current',
    'date',
  );
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: 'Додати дошку «' + title + '»' }).click();
  await launchKidScreen(page, 1);
  await page.getByRole('button', { name: title }).click();
  await page.waitForURL(/\/show\?from=kid$/);
  await expect(page.locator('.day-nav')).toContainText('Неділя');
  await expect(page.locator('.symbol-card.is-reduced-motion img')).toHaveCount(2);
  await expect(page.locator('.symbol-card img').first()).toBeInViewport();
  await expect(page.locator('a')).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBe(0);
});

type SharedWeek = { board: Record<string, any> };

/** Imports a dense «Шкільний тиждень» (through the public share-file flow) and opens its print preview. */
async function openWeekPrint(page: Page, edit: (data: SharedWeek) => void) {
  await page.goto('/templates');
  await page.locator('.template-tile').filter({ hasText: 'Шкільний тиждень' }).click();
  await expect(page.getByRole('button', { name: 'Понеділок, 3 картки' })).toBeVisible();
  await page.getByRole('button', { name: 'Пн–Нд' }).click();
  const copy = async (targets: string[]) => {
    await page.getByRole('button', { name: 'Копіювати день' }).click();
    for (const name of targets) await page.getByRole('checkbox', { name }).check();
    await page.getByRole('button', { name: 'Скопіювати' }).click();
  };
  await copy(['Субота', 'Неділя']);
  await page.getByRole('button', { name: 'Поділитися', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Завантажити файл/ }).click();
  const file = await download;
  const data = JSON.parse(await readFile(await file.path(), 'utf8'));
  edit(data);
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({
    name: 'week.vsboard.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.getByRole('button', { name: /Зберегти/ }).click();
  await page.getByRole('link', { name: 'Друк', exact: true }).click();
  await expect(page.locator('.sheet--landscape')).toHaveCount(1);
}

const sheetFits = (page: Page) =>
  page
    .locator('.sheet-body')
    .evaluate(
      (el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
    );

test('gallery and A4 landscape preview keep all 56 cards on one sheet', async ({ page }) => {
  await openWeekPrint(page, (data) => {
    data.board['days'] = data.board['days'].map(() => ({ count: 8, note: 'я'.repeat(60) }));
    data.board['items'] = Array.from({ length: 56 }, () => ({
      ...data.board['items'][0],
      label: 'Довгий підпис '.repeat(12),
    }));
    data.board['title'] = 'Тиждень '.repeat(20);
  });
  await expect(page.locator('.print-day')).toHaveCount(7);
  await expect(page.locator('.week-card img')).toHaveCount(56);
  await expect(page.locator('.print-attribution')).toContainText('ARASAAC');
  await checkAccessibility(page);
  await page.emulateMedia({ media: 'print' });
  expect(await sheetFits(page)).toBe(true);
  expect(
    await page
      .locator('.week-card img')
      .evaluateAll((images) => images.every((img) => img.getBoundingClientRect().height >= 38)),
  ).toBe(true);
  // A 60-character note wraps onto at most the three lines it has room for, never an ellipsis.
  expect(
    await page.locator('.print-day p').evaluateAll((notes) =>
      notes.map((note) => {
        const range = document.createRange();
        range.selectNodeContents(note);
        const rows = new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)));
        return { rows: rows.size, fits: note.scrollHeight <= note.clientHeight };
      }),
    ),
  ).toEqual(Array(7).fill({ rows: 3, fits: true }));
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  expect(pdf).toMatch(/\/MediaBox\s*\[0 0 84\d[^ ]* 59\d/);
  // The lower sheet of Firefox holds the same cards.
  expect(await asFirefox(page)).toBeGreaterThan(0);
  expect(await sheetFits(page)).toBe(true);
});

test('print wraps labels and drops the note row when there are no notes', async ({ page }) => {
  const labels = ['Кімната відпочинку', 'ПОВІТРЯНА ТРИВОГА'];
  await openWeekPrint(page, (data) => {
    data.board['days'] = data.board['days'].map(() => ({ count: 8 }));
    data.board['items'] = Array.from({ length: 56 }, (_, i) => ({
      ...data.board['items'][0],
      label: labels[i % 2],
    }));
  });
  await page.emulateMedia({ media: 'print' });
  expect(await sheetFits(page)).toBe(true);
  // With no notes the note track collapses; the room goes to the cards.
  expect(
    await page.locator('.print-day p').evaluateAll((notes) => notes.map((n) => n.clientHeight)),
  ).toEqual(Array(7).fill(0));
  const lines = await page.locator('.week-card span').evaluateAll((spans) =>
    spans.map((span) => {
      const range = document.createRange();
      range.selectNodeContents(span);
      const rows = new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)));
      return { fits: span.scrollWidth <= span.clientWidth, rows: rows.size };
    }),
  );
  expect(lines).toHaveLength(56);
  // Nothing needs more than the two allowed lines, so no caption is cut with an ellipsis…
  expect(lines.every((label) => label.fits && label.rows <= 2)).toBe(true);
  // …and the longer ones really use the second line instead of an ellipsis on the first.
  expect(lines.some((label) => label.rows === 2)).toBe(true);
});

for (const [days, counts] of [
  [5, [1, 2, 3, 4]],
  [5, [5, 6, 7, 8]],
  [7, [1, 2, 3, 4]],
  [7, [5, 6, 7, 8]],
] as const) {
  test(`print keeps every word whole: ${days} days, ${counts.join('/')} lessons`, async ({
    page,
  }) => {
    const labels = [
      'мені потрібна перерва',
      'образотворче мистецтво',
      'Кімната відпочинку',
      'Я досліджую світ',
      'фізкультхвилинка',
      'ПОВІТРЯНА ТРИВОГА',
      'ПРИРОДОЗНАВСТВО',
      'РІЗНОКОЛЬОРОВИЙ',
      'вода',
    ];
    await openWeekPrint(page, () => undefined);
    for (const count of counts) {
      await page.evaluate(
        ({ days, count, labels }) =>
          new Promise<void>((resolve, reject) => {
            const open = indexedDB.open('visual-supports-ua');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const tx = open.result.transaction('boards', 'readwrite');
              const boards = tx.objectStore('boards');
              const id = location.pathname.split('/')[2];
              const read = boards.get(id);
              read.onsuccess = () => {
                const board = read.result;
                board.days = Array.from({ length: days }, () => ({ count, note: 'Взяти воду' }));
                board.items = Array.from({ length: days * count }, (_, i) => ({
                  ...board.items[0],
                  label: labels[(i + Math.floor(i / count)) % labels.length],
                }));
                boards.put(board);
              };
              tx.oncomplete = () => {
                open.result.close();
                resolve();
              };
              tx.onerror = () => reject(tx.error);
            };
          }),
        { days, count, labels },
      );
      await page.reload();
      await expect(page.locator('.week-card span')).toHaveCount(days * count);
      await page.emulateMedia({ media: 'print' });
      expect(await damagedLabels(page, '.week-card span'), `${count} lessons`).toEqual([]);
      expect(await sheetFits(page)).toBe(true);
      await page.emulateMedia({ media: 'screen' });
    }
  });
}

test('a dense week prints a too long label without a sliver of its hidden line, and long words whole', async ({
  page,
}) => {
  const labels = ['ЙДЕМО ЇСТИ ЙОГУРТ '.repeat(6).trim(), 'висококваліфікований спеціаліст', 'вода'];
  await openWeekPrint(page, (data) => {
    data.board['days'] = data.board['days'].map(() => ({ count: 8 }));
    data.board['items'] = Array.from({ length: 56 }, (_, i) => ({
      ...data.board['items'][0],
      label: labels[i % 3],
    }));
  });
  await page.emulateMedia({ media: 'print' });
  expect(await sheetFits(page)).toBe(true);
  const spans = page.locator('.week-card span');
  expect(await brokenWords(spans.filter({ hasText: 'спеціаліст' }))).toEqual([]);
  // The marks over «Й» and «Ї» rise 0.95 em over the baseline (Nunito): the hidden line must be lower.
  const room = await spans
    .filter({ hasText: 'ЙОГУРТ' })
    .first()
    .evaluate((span) => {
      const { fontSize, fontFamily, fontWeight, lineHeight } = getComputedStyle(span);
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = `${fontWeight} ${fontSize} ${fontFamily}`;
      const ink = context.measureText('ЙЇ');
      const line = parseFloat(lineHeight);
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ink;
      return (line - up - down) / 2 + up - ink.actualBoundingBoxAscent;
    });
  expect(room).toBeGreaterThanOrEqual(0);
});

test('high-contrast week prints thick solid black borders', async ({ page }) => {
  await openWeekPrint(page, (data) => {
    data.board['style'].highContrast = true;
  });
  await page.emulateMedia({ media: 'print' });
  const borders = await page
    .locator('.print-day')
    .first()
    .evaluate((el) => {
      const style = getComputedStyle(el);
      return [
        style.borderTopStyle,
        style.borderTopColor,
        parseFloat(style.borderTopWidth),
      ] as const;
    });
  expect(borders[0]).toBe('solid');
  expect(borders[1]).toBe('rgb(0, 0, 0)');
  expect(borders[2]).toBeGreaterThanOrEqual(4); // 1.3 mm ≈ 4.9 px
  expect(await sheetFits(page)).toBe(true);
});

test('667×375 landscape phone keeps a whole card on screen under a long note', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto('/templates');
  await page.locator('.template-tile').filter({ hasText: 'Шкільний тиждень' }).click();
  // The sticky «Налаштування дошки» bar would cover the week on a short screen.
  await expect(page.locator('.week-editor .open-sheet')).toHaveCSS('position', 'static');
  await page.getByLabel(/Нотатка на день/).fill('ж'.repeat(60));
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  await expect(page.locator('.day-nav')).toContainText('Понеділок');
  await expect(page.locator('.note')).toBeVisible();
  const whole = await page.evaluate(() => {
    const view = document.querySelector('.vertical-layout')!.getBoundingClientRect();
    return Array.from(document.querySelectorAll('button.symbol-card')).map((card) => {
      const box = card.getBoundingClientRect();
      return {
        height: box.height,
        inside:
          box.top >= Math.max(view.top, 0) - 1 &&
          box.bottom <= Math.min(view.bottom, innerHeight) + 1 &&
          box.left >= 0 &&
          box.right <= innerWidth + 1,
      };
    });
  });
  expect(whole.some((card) => card.inside && card.height >= 76)).toBe(true);
  expect(await horizontalOverflow(page)).toBe(0);
});
