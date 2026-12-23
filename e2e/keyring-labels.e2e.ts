import type { Page } from '@playwright/test';
import type { KeyringSet } from '../src/app/core/keyring';
import { brokenWords, COLOUR_PNG, expect, test } from './fixtures';
import { pdfPageCount, printedBoxes } from './print-boards';

const LABELS = [
  'Так',
  'Допоможіть',
  'Мені потрібна перерва',
  'Допоможіть/зачекайте',
  'Можна мені ще трохи часу, будь ласка',
  'Допоможіть мені застебнути куртку',
  'Хочу побути на самоті у спокійному кутку',
  'Найулюбленіший конструктор',
  'Перевдягнутися',
];

const CARD_MM = { S: [50, 50], M: [60, 80], L: [70, 100] } as const;
/** The size of a short label: long ones keep it on two lines. */
const LABEL_PT = { S: 9, M: 11, L: 13 } as const;
/** Pages of nine cards. */
const PAGES = {
  single: { S: 1, M: 1, L: 3 },
  duplex: { S: 2, M: 2, L: 6 },
  fold: { S: 2, M: 3, L: 5 },
} as const;

type Spec = Pick<KeyringSet, 'id' | 'size'> & Partial<KeyringSet>;

/** Stores sets with real pictures, copied from a ready set, so tests can print them. */
async function storeSets(page: Page, specs: Spec[]): Promise<void> {
  await page.route('https://static.arasaac.org/**', (route) =>
    route.fulfill({
      body: COLOUR_PNG,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.goto('/keyrings');
  await page.getByRole('button', { name: /^Мої прохання/ }).click();
  await page.waitForURL(/\/keyrings\/[^/]+$/);
  await expect(page.locator('.card-row')).toHaveCount(10);
  await page.evaluate(
    ({ specs, labels }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('keyringSets', 'readwrite');
          const store = tx.objectStore('keyringSets');
          const read = store.getAll();
          read.onsuccess = () => {
            const source = (read.result as KeyringSet[])[0];
            const cards = labels.map((label, i) => ({ ...source.cards[i], label }));
            for (const spec of specs) store.put({ ...source, cards, ...spec });
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    { specs, labels: LABELS },
  );
}

async function openPrinted(page: Page, id: string): Promise<void> {
  await page.emulateMedia({ media: 'screen' });
  await page.goto(`/keyrings/${id}/print`);
  await expect(page.locator('.sheet').first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode()));
  });
  await page.emulateMedia({ media: 'print' });
}

/** Labels that come closer than 2 mm to the card's edge, touch the hole or take too many lines. */
function misplacedLabels(page: Page): Promise<string[]> {
  return page.locator('.panel').evaluateAll((panels) =>
    panels.flatMap((panel) => {
      const label = panel.querySelector('.label');
      if (!label) return [];
      const mm = 96 / 25.4;
      const text = label.getBoundingClientRect();
      const card = panel.getBoundingClientRect();
      const hole = panel.querySelector('.hole')?.getBoundingClientRect();
      const lines = Math.round(text.height / parseFloat(getComputedStyle(label).lineHeight));
      const problems = [
        Math.min(
          text.left - card.left,
          card.right - text.right,
          text.top - card.top,
          card.bottom - text.bottom,
        ) <
          2 * mm && 'near the edge',
        hole &&
          text.left < hole.right &&
          text.right > hole.left &&
          text.top < hole.bottom &&
          text.bottom > hole.top &&
          'on the hole',
        !label.classList.contains('label--big') && lines > 2 && `${lines} lines`,
      ].filter(Boolean);
      return problems.length ? [`${label.textContent}: ${problems.join(', ')}`] : [];
    }),
  );
}

const FRONT = '.label:not(.label--big)';

for (const fontFamily of ['Nunito', 'Andika'] as const) {
  for (const size of ['S', 'M', 'L'] as const) {
    test(`${fontFamily} ${size}: long labels print large and whole, cards keep their size`, async ({
      page,
    }) => {
      const specs = [
        { sides: 'single', letterCase: 'asTyped', holeCorner: 'tl' },
        { sides: 'duplex', letterCase: 'upper', holeCorner: 'br' },
        { sides: 'fold', letterCase: 'lower', holeCorner: 'tr', labelPosition: 'above' },
      ] as const;
      await storeSets(
        page,
        specs.map((spec) => ({ id: spec.sides, size, fontFamily, ...spec })),
      );
      const [widthMm, heightMm] = CARD_MM[size];
      for (const { sides } of specs) {
        await openPrinted(page, sides);
        const labels = await printedBoxes(page, FRONT);
        expect(
          labels.map(({ pt }) => pt),
          sides,
        ).toEqual(LABELS.map(() => LABEL_PT[size]));
        expect(await brokenWords(page.locator('.label')), `${sides}: broken words`).toEqual([]);
        expect(await misplacedLabels(page), sides).toEqual([]);

        for (const card of await printedBoxes(page, '.card')) {
          expect(card.widthMm, sides).toBeCloseTo(widthMm, 0);
          expect(card.heightMm, sides).toBeCloseTo(heightMm * (sides === 'fold' ? 2 : 1), 0);
        }
        // The picture keeps more than half of the card's height.
        for (const picture of await printedBoxes(page, '.picture')) {
          expect(picture.heightMm / heightMm, sides).toBeGreaterThan(0.54);
        }
        expect(await pdfPageCount(page), `${sides}: pages`).toBe(PAGES[sides][size]);

        // Enlarged browser text changes nothing on paper.
        await page.addStyleTag({ content: 'html { font-size: 150% !important; }' });
        expect(await printedBoxes(page, FRONT), `${sides} 150%`).toEqual(labels);
      }
    });
  }
}

test('the preview on a phone has the same lines as the paper', async ({ page }) => {
  await storeSets(page, [{ id: 'S', size: 'S', letterCase: 'upper', sides: 'fold' }]);
  const lines = () =>
    page.locator('.label').evaluateAll((labels) =>
      labels.map((label) => {
        const range = document.createRange();
        range.selectNodeContents(label);
        const zoom = (label as unknown as { currentCSSZoom: number }).currentCSSZoom;
        const line = parseFloat(getComputedStyle(label).lineHeight) * zoom;
        return Math.round(label.getBoundingClientRect().height / line);
      }),
    );
  await openPrinted(page, 'S');
  const printed = await lines();
  expect(Math.max(...printed)).toBeGreaterThan(1);
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 390, height: 780 });
  await expect.poll(lines).toEqual(printed);
  expect(await brokenWords(page.locator('.label'))).toEqual([]);
});
