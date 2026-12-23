import type { Page } from '@playwright/test';
import { BUILTIN_SEQUENCES } from '../src/app/features/activities/sequences';
import {
  DEFAULT_CONFIG,
  type GameConfig,
  STORAGE_KEY,
} from '../src/app/features/games/game-config';
import { expect, test } from './fixtures';

// The games must never call a right answer wrong, nor make sounds over one another.

async function openGame(page: Page, changes: Partial<GameConfig>) {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_CONFIG, ...changes }),
  ] as const);
  await page.goto('/games');
  return {
    start: page.getByRole('button', { name: 'Почати гру' }),
    board: page.getByRole('dialog'),
  };
}

const show = (words: string[], count: number): Partial<GameConfig> => ({
  game: 'show',
  counts: { ...DEFAULT_CONFIG.counts, show: count },
  groups: DEFAULT_CONFIG.groups.map((group, i) =>
    i ? group : { ...group, source: 'custom', picks: words.map((word) => 'word:' + word) },
  ),
});

test('«Що спочатку?» accepts any order of the steps that have none', async ({ page }) => {
  const { steps } = BUILTIN_SEQUENCES.find(({ id }) => id === 'morning')!;
  const { start, board } = await openGame(page, {
    game: 'sequence',
    sequence: { ...DEFAULT_CONFIG.sequence, all: false, ids: ['morning'] },
  });
  await start.click();
  // Waking up comes first; the bed, washing, dressing and breakfast here go backwards.
  const order = ['прокинутися', 'поснідати', 'одягнутися', 'умитися', 'застелити ліжко'];
  expect(steps.map(({ label }) => label)).toEqual(expect.arrayContaining(order));
  for (const [i, label] of order.entries()) {
    await board.getByRole('button', { name: label, exact: true }).click();
    await board.locator('.slot').nth(i).click();
    await expect(board.locator('.slot').nth(i)).toHaveAttribute('aria-label', `${i + 1} ${label}`);
  }
});

test('the printed answer key says which steps may change places', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Послідовність', exact: true }).click();
  const choose = async (title: string) => {
    const option = page.locator('option', { hasText: title });
    const select = page.locator('select', { has: option });
    await select.selectOption({ label: (await option.innerText()).trim() });
  };
  await choose('Ранок');
  await page.getByLabel('Аркуш із відповідями').check();
  const note = page.locator('.sequence-note');
  await expect(note).toHaveText(/^Кроки .+ можна робити в будь-якому порядку\.$/);
  await choose('Мию руки');
  await expect(note).toHaveCount(0);
});

test('«Покажи…» never deals a word together with its own example', async ({ page }) => {
  const { start, board } = await openGame(page, show(['сік', 'яблучний сік', 'хліб'], 2));
  await start.click();
  for (let round = 0; round < 12; round++) {
    const names = await board
      .locator('.card')
      .evaluateAll((cards) => cards.map((card) => card.getAttribute('aria-label')));
    expect(names).toHaveLength(2);
    expect(names).toContain('хліб');
    await board.getByRole('button', { name: /Скинути прогрес/ }).dblclick();
  }
});

test('«Покажи…» says why a set of look-alikes cannot be played', async ({ page }) => {
  const { start } = await openGame(page, show(['сік', 'яблучний сік'], 2));
  await expect(page.getByText(/до одного слова підходить кілька малюнків/)).toBeVisible();
  await expect(start).toBeDisabled();
});

test('«Покажи…» asks for actions without «де»', async ({ page }) => {
  const { start, board } = await openGame(page, show(['читати', 'малювати'], 2));
  await start.click();
  await expect(board.getByRole('heading')).toHaveText(/^Покажи: (читати|малювати)$/);
});

test('a cue waits for the end of the spoken word', async ({ page }) => {
  // The real voice files, not the stand-in without them.
  await page.route('**/audio/manifest.json', (route) => route.continue());
  await page.addInitScript(() => {
    const log: string[] = [];
    (window as unknown as { __log: string[] }).__log = log;
    HTMLMediaElement.prototype.play = function () {
      if (this.onended) {
        log.push('word');
        setTimeout(() => {
          log.push('word ends');
          this.onended?.(new Event('ended'));
        }, 400);
      }
      return Promise.resolve();
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      log.push('note');
      start.apply(this, args);
    };
  });
  const { start, board } = await openGame(page, { ...show(['яблуко', 'машина'], 2), speech: true });
  await start.click();
  const log = () => page.evaluate(() => (window as unknown as { __log: string[] }).__log);
  // The task itself: «Покажи, де» and the word.
  await expect
    .poll(async () => (await log()).filter((entry) => entry === 'word ends'))
    .toHaveLength(2);
  await page.evaluate(() => (window as unknown as { __log: string[] }).__log.splice(0));
  const word = (await board.getByRole('heading').innerText()).replace('Покажи, де ', '');
  await board.getByRole('button', { name: word, exact: true }).click();
  // Both have been heard, whichever came first.
  await expect.poll(log).toEqual(expect.arrayContaining(['word ends', 'note']));
  const heard = await log();
  expect(heard.indexOf('note')).toBeGreaterThan(heard.indexOf('word ends'));
});
