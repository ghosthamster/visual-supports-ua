import { inflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import type { Board, BoardItem } from '../src/app/core/models';
import { COLOUR_PNG, expect } from './fixtures';

export interface PrintedBoard {
  id: string;
  type: Exclude<Board['type'], 'week'>;
  count: number;
  style?: Partial<Board['style']>;
  title?: string;
  header?: string;
  /** Used in turn, instead of the pictures' own words. */
  labels?: string[];
  headings?: boolean;
}

/** Stores boards with real pictures, copied from a ready schedule, so tests can print them. */
export async function storePrintedBoards(page: Page, boards: PrintedBoard[]): Promise<void> {
  // Real pictograms are bigger than a printed card. The tiny default fixture never stretches one.
  await page.route('https://static.arasaac.org/**', (route) =>
    route.fulfill({
      body: COLOUR_PNG,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.goto('/shelter');
  await page.getByRole('button', { name: 'Створити набір' }).click();
  await expect(page.getByRole('link', { name: /^Розклад / })).toBeVisible();
  await page.evaluate(
    (boards) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('boards', 'readwrite');
          const store = tx.objectStore('boards');
          const read = store.getAll();
          read.onsuccess = () => {
            const source = (read.result as Board[]).find((b) => b.type === 'schedule')!;
            const item = (spec: PrintedBoard, i: number): BoardItem => ({
              symbolId: source.items[i % source.items.length].symbolId,
              done: false,
              ...(spec.labels ? { label: spec.labels[i % spec.labels.length] } : {}),
              ...(spec.headings ? { heading: `Крок ${i + 1}` } : {}),
            });
            for (const spec of boards) {
              const token = spec.type === 'token';
              store.put({
                id: spec.id,
                type: spec.type,
                title: spec.title ?? 'Мій день',
                ...(spec.header ? { header: spec.header } : {}),
                items: Array.from({ length: spec.count }, (_, i) =>
                  token ? { symbolId: null, done: false } : item(spec, i),
                ),
                ...(token ? { reward: item(spec, 0) } : {}),
                style: {
                  symbolSize: 'M',
                  labelPosition: 'below',
                  letterCase: 'upper',
                  fontFamily: 'Nunito',
                  boardColor: '#eef5fc',
                  highContrast: false,
                  ...(token ? { tokenCount: spec.count, tokenShape: 'star' } : {}),
                  ...spec.style,
                },
                createdAt: 1,
                updatedAt: 1,
              } satisfies Board);
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    boards,
  );
}

/** Opens a board's print page and shows it as printed, at its real size. */
export async function openPrinted(page: Page, id: string): Promise<void> {
  await page.emulateMedia({ media: 'screen' });
  await page.goto(`/board/${id}/print`);
  await expect(page.locator('.print-sheet').first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
  await page.emulateMedia({ media: 'print' });
}

export interface PrintedBox {
  text: string;
  pt: number;
  widthMm: number;
  heightMm: number;
}

/** Real printed sizes: the zoom that fits a sheet onto its paper is included. */
export function printedBoxes(page: Page, selector: string): Promise<PrintedBox[]> {
  return page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => {
      const { width, height } = element.getBoundingClientRect();
      // WebKit has no `currentCSSZoom`.
      let zoom = (element as unknown as { currentCSSZoom?: number }).currentCSSZoom ?? 0;
      if (!zoom) {
        zoom = 1;
        for (let up: Element | null = element; up; up = up.parentElement) {
          zoom *= parseFloat(getComputedStyle(up).zoom) || 1;
        }
      }
      const round = (value: number) => Math.round(value * 10) / 10;
      return {
        text: element.textContent!.trim(),
        pt: round(parseFloat(getComputedStyle(element).fontSize) * zoom * 0.75),
        widthMm: round((width * 25.4) / 96),
        heightMm: round((height * 25.4) / 96),
      };
    }),
  );
}

/** Every page of a Chromium PDF, in order: its size in mm, and the scale of what is drawn on it. */
export async function pdfPages(page: Page): Promise<{ mm: number[]; scale: number }[]> {
  await page.emulateMedia({ media: 'print' });
  const file = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  const pdf = file.toString('latin1');
  const boxes = [...pdf.matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
  // A sheet too wide for its page does not add a page: the browser shrinks all of them. The drawing
  // of a page first goes to 300 dpi, then from CSS pixels (96 dpi) by a factor of 3.125.
  const scales = [...pdf.matchAll(/stream\r?\n([\s\S]*?)endstream/g)].flatMap(([, data]) => {
    const bytes = Buffer.from(data, 'latin1');
    if (bytes[0] !== 0x78) return [];
    const drawing = inflateSync(bytes).toString('latin1');
    const factor = /^\.2\d* 0 0 -\.2\d* 0 [\d.]+ cm[\s\S]*?([\d.]+) 0 0 \1 [-\d.]+ [-\d.]+ cm/.exec(
      drawing,
    );
    return factor ? [Math.round((Number(factor[1]) / 3.125) * 100) / 100] : [];
  });
  expect(scales).toHaveLength(boxes.length);
  return boxes.map(([, ...size], i) => ({
    mm: size.map((pt) => Math.round((Number(pt) / 72) * 25.4)),
    scale: scales[i],
  }));
}

/** Pages of a Chromium PDF. */
export async function pdfPageCount(page: Page): Promise<number> {
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  return pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)!.length;
}

/**
 * Turns on the print rules that only Firefox gets, so that every browser checks them.
 * Returns how many there were.
 */
export function asFirefox(page: Page): Promise<number> {
  return page.evaluate(() => {
    let found = 0;
    const visit = (rules: CSSRuleList, owner: CSSStyleSheet | CSSGroupingRule) => {
      for (let i = rules.length - 1; i >= 0; i--) {
        const rule = rules[i];
        if (rule instanceof CSSSupportsRule && rule.conditionText.includes('-moz-appearance')) {
          owner.insertRule(rule.cssText.replace(rule.conditionText, '(display: block)'), i + 1);
          found++;
        } else if (rule instanceof CSSGroupingRule) visit(rule.cssRules, rule);
      }
    };
    for (const sheet of document.styleSheets) visit(sheet.cssRules, sheet);
    return found;
  });
}
