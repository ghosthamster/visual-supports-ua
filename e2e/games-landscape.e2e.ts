import type { Locator, Page } from '@playwright/test';
import {
  DEFAULT_CONFIG,
  type Game,
  type GameConfig,
  STORAGE_KEY,
} from '../src/app/features/games/game-config';
import { expect, test } from './fixtures';

// A phone held sideways: everything a child needs is on the screen, big enough and uncovered.
const CASES: { name: string; game: Game; count: number; cards: string }[] = [
  { name: 'show-6', game: 'show', count: 6, cards: '.grid .card' },
  { name: 'odd-4', game: 'odd', count: 4, cards: '.grid .card' },
  { name: 'pairs-3', game: 'pairs', count: 3, cards: '.grid .card' },
  { name: 'pairs-8', game: 'pairs', count: 8, cards: '.grid .card' },
  { name: 'sort-2', game: 'sort', count: 2, cards: '.bin, .movable' },
  { name: 'sort-long', game: 'sort', count: 3, cards: '.bin, .movable' },
  { name: 'sort-3', game: 'sort', count: 3, cards: '.bin, .movable' },
];

async function open(page: Page, game: Game, count: number, longNames = false): Promise<Locator> {
  const config: GameConfig = {
    ...DEFAULT_CONFIG,
    game,
    counts: { ...DEFAULT_CONFIG.counts, [game]: count },
    groups: longNames
      ? DEFAULT_CONFIG.groups.map((group, i) => ({
          ...group,
          source: 'custom',
          name: ['Найсмачніші солодощі', 'Електроінструменти', 'Приладдя для малювання'][i],
          picks: [['word:яблуко'], ['word:машина'], ['word:кіт']][i],
        }))
      : DEFAULT_CONFIG.groups,
  };
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    STORAGE_KEY,
    JSON.stringify(config),
  ] as const);
  await page.goto('/games');
  await page.getByRole('button', { name: 'Почати гру' }).click();
  return page.getByRole('dialog');
}

for (const [width, height] of [
  [740, 360],
  [844, 390],
  [768, 1024],
]) {
  for (const { name, game, count, cards } of CASES) {
    test(`${name} fits ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const board = await open(page, game, count, name === 'sort-long');
      await expect(board.locator(cards).first()).toBeVisible();
      const shots = process.env['SHOTS'];
      if (shots) await page.screenshot({ path: `${shots}/g-${name}-${width}x${height}.png` });
      const seen = await board.evaluate((el, selector) => {
        const boxes = (of: string) =>
          Array.from(el.querySelectorAll(of), (node) => {
            const { left, top, right, bottom } = node.getBoundingClientRect();
            return { left, top, right, bottom };
          });
        return {
          cards: boxes(selector),
          images: boxes(':is(.card) app-symbol-image'),
          header: boxes('h1, header button'),
          corner: boxes('.corner-btn'),
        };
      }, cards);
      for (const { left, top, right, bottom } of seen.cards) {
        expect(left).toBeGreaterThanOrEqual(0);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(width);
        expect(bottom).toBeLessThanOrEqual(height);
        expect(Math.min(right - left, bottom - top)).toBeGreaterThanOrEqual(44);
      }
      for (const { left, top, right, bottom } of seen.images) {
        expect(Math.min(right - left, bottom - top)).toBeGreaterThanOrEqual(40);
      }
      for (const a of seen.header) {
        for (const b of seen.corner) {
          const apart =
            a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
          expect(apart, 'a corner control covers the header').toBe(true);
        }
      }
      // No card is cut off by a scrolling area either.
      const area = game === 'sort' ? '.sorting' : '.grid';
      const [scroll, client] = await board
        .locator(area)
        .evaluate((el) => [el.scrollHeight, el.clientHeight]);
      expect(scroll).toBeLessThanOrEqual(client + 1);
    });
  }
}
