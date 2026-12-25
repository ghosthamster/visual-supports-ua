import type { Page } from '@playwright/test';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';
import { asFirefox, pdfPages } from './print-boards';

async function open(page: Page) {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Моя робота', exact: true }).click();
  await expect(page.locator('.work-card')).toHaveCount(3);
}

/** What does not fit: a sheet with too much in it, or a part outside the box that holds it. */
function misfits(page: Page) {
  return page.locator('.print-sheet').evaluateAll((sheets) =>
    sheets.flatMap((sheet) => {
      const outside = (inner: Element, outer: Element) => {
        const a = inner.getBoundingClientRect();
        const b = outer.getBoundingClientRect();
        return (
          a.left < b.left - 1 ||
          a.right > b.right + 1 ||
          a.top < b.top - 1 ||
          a.bottom > b.bottom + 1
        );
      };
      const body = sheet.querySelector('.sheet-body')!;
      const paper = sheet.querySelector('.worksheet')!;
      const strip = sheet.querySelector('.work-strip');
      return [
        ...(outside(paper, body) ? ['worksheet'] : []),
        ...[...paper.querySelectorAll('.work-strip, .work-card, .work-label, .work-notes')]
          .filter((el) => outside(el, paper))
          .map((el) => el.className),
        ...[...(strip?.querySelectorAll('h2, .work-place, .work-then, .work-then span') ?? [])]
          .filter((el) => outside(el, strip!))
          .map((el) => el.className || el.tagName),
      ];
    }),
  );
}

test('the strip, its cards and the labels are printed on two sheets at their real size', async ({
  page,
}) => {
  test.slow();
  await open(page);
  await expect(page.getByRole('button', { name: 'Перемішати ще раз' })).toHaveCount(0);
  await page.getByLabel('Назва завдання').fill('Моя самостійна робота після великої перерви');
  for (const [direction, sizes] of [
    ['down', { 2: 36, 5: 31 }],
    ['across', { 2: 36, 5: 25 }],
  ] as const) {
    await page.getByLabel('Порядок на смужці').selectOption(direction);
    for (const [count, mm] of Object.entries(sizes)) {
      await page.getByLabel('Кількість завдань').selectOption(count);
      await expect(page.locator('.work-card')).toHaveCount(Number(count));
      await expect(page.locator('.work-place')).toHaveCount(Number(count));
      await expect(page.locator('.work-label:not(.work-done)')).toHaveCount(Number(count));
      await expect(page.getByRole('button', { name: 'Друкувати' })).toBeEnabled();
      expect(await pdfPages(page)).toEqual([
        { mm: [210, 297], scale: 1 },
        { mm: [210, 297], scale: 1 },
      ]);
      await page.emulateMedia({ media: 'print' });
      expect(await misfits(page), `${direction} ${count}`).toEqual([]);
      const boxes = await page.locator('.work-card, .work-place').evaluateAll((els) =>
        els.map((el) => {
          const { width, height } = el.getBoundingClientRect();
          return [width, height].map((px) => Math.round((px * 25.4) / 96));
        }),
      );
      expect(new Set(boxes.flat())).toEqual(new Set([mm]));
      await page.emulateMedia({ media: 'screen' });
    }
  }
  await page.getByLabel('Порядок на смужці').selectOption('down');
  expect(await asFirefox(page)).toBeGreaterThan(0);
  await page.emulateMedia({ media: 'print' });
  expect(await misfits(page)).toEqual([]);
});

test('a long label leaves two thirds of a card to its picture', async ({ page }) => {
  await open(page);
  await page.evaluate(async () => {
    const key = 'vs.activities.v1';
    const draft = JSON.parse(localStorage.getItem(key)!);
    const words = [
      'не переходити на червоне світло',
      'фізіотерапевтичний кабінет',
      'чашка-непроливайка',
      'магазин побутової техніки',
      'реабілітаційний центр',
    ];
    draft.lists = [{ kind: 'work', pictures: words.map((word) => 'word:' + word) }];
    draft.options.work.count = 5;
    draft.work = { then: 'word:запускати повітряного змія', direction: 'across' };
    localStorage.setItem(key, JSON.stringify(draft));
  });
  await page.reload();
  await expect(page.locator('.work-card')).toHaveCount(5);
  await page.emulateMedia({ media: 'print' });
  expect(await misfits(page)).toEqual([]);
  expect(await brokenWords(page.locator('.work-card span, .work-then span'))).toEqual([]);
  const shares = await page
    .locator('.work-card')
    .evaluateAll((cards) =>
      cards.map(
        (card) =>
          card.querySelector('span')!.getBoundingClientRect().height /
          card.getBoundingClientRect().height,
      ),
    );
  expect(Math.max(...shares)).toBeLessThan(0.38);
});

test('signs, «Потім» and saving', async ({ page }) => {
  await open(page);
  await page.getByLabel('Замінити малюнки набором').selectOption({ label: 'Числа 1–5' });
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await expect(page.locator('.work-card span')).toHaveText(['один', 'два', 'три']);
  await expect(page.locator('.work-place')).toHaveText(['', '', '']);

  await page.getByRole('button', { name: 'Вибрати малюнок «Потім»' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('гойдалка');
  await picker.locator('[data-tile]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(page.locator('.work-then')).toContainText('гойдалка');
  await page.getByLabel('Порядок на смужці').selectOption('across');

  await page.getByRole('button', { name: 'Зберегти завдання' }).click();
  await page.waitForURL(/\/activities\/.+/);
  await page.reload();
  await expect(page.locator('.work')).toHaveAttribute('data-direction', 'across');
  await expect(page.locator('.work-then')).toContainText('гойдалка');
  await expect(page.locator('.work-card span')).toHaveText(['один', 'два', 'три']);
});

test('fits 320 px with 200 % text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
  expect(await brokenWords(page.locator('.work-card span, .work-label span'))).toEqual([]);
});
