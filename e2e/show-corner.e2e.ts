// The buttons in the corner of show mode lie inside the frame of the board, and nothing lies under them.
import type { Page } from '@playwright/test';
import type { Board } from '../src/app/core/models';
import { expect, test } from './fixtures';
import { setStyle, storeSchedule, type ScheduleStep } from './own-schedule';

const SIZES = [
  [1024, 768],
  [768, 1024],
  [800, 1280],
  [700, 900],
  [1280, 800],
  [844, 390],
  [390, 844],
];

/** What is wrong with the corner at this size: the frame or a text and picture under a button. */
function cornerProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const board = document.querySelector('section.mode-show')!;
    const frame = board.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(board).borderTopWidth);
    const buttons = [...document.querySelectorAll('.corner-controls button')].map((button) =>
      button.getBoundingClientRect(),
    );
    // The letters without the empty top of their line.
    const ink = ({ x, y, width, height }: DOMRect) =>
      new DOMRect(x, y + height * 0.2, width, height * 0.7);
    const beside = (box: DOMRect) =>
      box.bottom <= frame.top || box.top >= frame.bottom || box.left >= frame.right;
    const inside = (box: DOMRect) =>
      box.top >= frame.top + line &&
      box.right <= frame.right - line &&
      box.bottom <= frame.bottom - line;
    if (buttons.length < 3) problems.push(`only ${buttons.length} buttons`);
    if (!buttons.every((box) => beside(box) || inside(box))) problems.push('the frame');
    for (const element of board.querySelectorAll('*')) {
      const text = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
      const range = document.createRange();
      const boxes = element.matches('.symbol-card')
        ? [element.getBoundingClientRect()]
        : text.flatMap((node) => (range.selectNode(node), [...range.getClientRects()].map(ink)));
      const hit = boxes.some((box) =>
        buttons.some(
          (button) =>
            box.right > button.left &&
            box.left < button.right &&
            box.top < button.bottom &&
            box.bottom > button.top,
        ),
      );
      if (hit) problems.push(element.getAttribute('class') ?? element.tagName);
    }
    // A card over the last line of the heading.
    const heading = board.querySelector('.board-header')?.firstChild;
    if (heading) {
      const range = document.createRange();
      range.selectNode(heading);
      const bottom = Math.max(...[...range.getClientRects()].map((line) => ink(line).bottom));
      const cards = [...board.querySelectorAll('.symbol-card')];
      if (cards.some((card) => card.getBoundingClientRect().top < bottom))
        problems.push('a card covers the heading');
    }
    return problems;
  });
}

const steps = (count: number): ScheduleStep[] =>
  Array.from({ length: count }, (_, i) => ({ label: `крок ${i + 1}`, photo: true, done: !i }));
const HEADER = 'Спочатку робота, потім гра на вулиці';

const BOARDS: [string, Board['type'], number, Partial<Board['style']>?, string?][] = [
  ['first-then', 'firstThen', 2],
  ['first-then with a long heading', 'firstThen', 2, {}, HEADER],
  ['first-then of three', 'firstThen', 3, { highContrast: true }],
  ['choice', 'choice', 2],
  ['choice with a long heading', 'choice', 6, {}, HEADER],
  ['schedule', 'schedule', 6, { highContrast: true }, HEADER],
  ['schedule in a row', 'schedule', 5, { orientation: 'horizontal' }],
  ['schedule: now and next', 'schedule', 5, { showMode: 'nowNext' }],
  ['schedule: step by step', 'schedule', 5, { showMode: 'step' }],
  ['tokens', 'token', 10, { tokenCount: 10, tokenShape: 'star' }],
];

for (const [name, type, count, style = {}, header] of BOARDS) {
  test(`${name}: the corner buttons are clear of the frame and the cards`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('heading', { name: 'Мої дошки' }).waitFor();
    await storeSchedule(page, 'board', header ?? 'Мій день', steps(count), type);
    await setStyle(page, 'board', style);
    if (header) await setHeader(page, header);
    await page.goto('/board/board/show');
    await expect(page.locator('.corner-btn--reset')).toBeVisible();
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => cornerProblems(page), `${width}x${height}`).toEqual([]);
    }
  });
}

function setHeader(page: Page, header: string): Promise<void> {
  return page.evaluate(
    (header) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('boards', 'readwrite');
          const get = tx.objectStore('boards').get('board');
          get.onsuccess = () => tx.objectStore('boards').put({ ...get.result, header });
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    header,
  );
}
