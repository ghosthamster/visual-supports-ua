import type { Locator, Page } from '@playwright/test';
import { APP_LOCAL_STORAGE_KEYS } from '../src/app/core/app-storage';
import { DEFAULT_CONFIG, STORAGE_KEY } from '../src/app/features/games/game-config';
import {
  arasaacImageUrl,
  resolveVocabularyEntry,
} from '../src/app/features/card-sets/card-sets.data';
import { BUILTIN_SEQUENCES } from '../src/app/features/activities/sequences';
import { GAME_TOPICS } from '../src/app/features/games/game-topics';
import { COLOUR_PNG, expect, mockArasaac, test } from './fixtures';

const defaults = DEFAULT_CONFIG.groups.map(
  (group) => GAME_TOPICS.find((topic) => topic.id === group.source)!.labels,
);
const play = (page: Page) => page.getByRole('button', { name: 'Почати гру' });
const dialog = (page: Page) => page.getByRole('dialog');

async function setup(page: Page, title: string) {
  await page.goto('/games');
  await page.getByRole('button', { name: title, exact: true }).click();
}

async function binFor(card: Locator) {
  const label = await card.getAttribute('aria-label');
  const bin = defaults.findIndex((labels) => labels.includes(label!));
  expect(bin, label!).toBeGreaterThanOrEqual(0);
  return bin;
}

test('memory plays offline after setup, keeps matches visible and reshuffles', async ({ page }) => {
  await setup(page, 'Знайди пару');
  await page.getByLabel('Кількість пар').selectOption({ label: '2' });
  await expect(play(page)).toBeEnabled();
  // Simulate revisiting without ARASAAC, then lose connectivity completely.
  await page.route('https://static.arasaac.org/**', (route) => route.abort());
  await page.reload();
  await expect(play(page)).toBeEnabled();
  await page.context().setOffline(true);
  await play(page).click();
  const board = dialog(page);
  const cards = board.locator('.card');
  await expect(cards).toHaveCount(4);
  await expect(board.locator('img')).toHaveCount(0);
  for (let i = 1; i < 4; i++) {
    await cards.first().click();
    await cards.nth(i).click();
    await expect(cards.nth(i)).not.toHaveClass(/back/);
    if (await board.locator('.found').count()) break;
    await expect(board.getByText('Спробуй ще раз', { exact: true })).toBeVisible();
  }
  await expect(board.locator('.found')).toHaveCount(2);
  await board.locator('.back').first().click();
  await expect(board.locator('.back')).toHaveCount(1);
  await board.locator('.back').first().click();
  await expect(board.locator('.found')).toHaveCount(4);
  await expect
    .poll(() =>
      board
        .locator('img')
        .evaluateAll((images) => images.every((img) => (img as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true);
  await board.getByRole('button', { name: 'Ще раз' }).click();
  await expect(board.locator('.back')).toHaveCount(4);
  await cards.first().click();
  await board.getByRole('button', { name: /Скинути прогрес/ }).dblclick();
  await expect(board.locator('.back')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(play(page)).toBeFocused();
});

test('odd one out uses the selected outsider topic and allows another try', async ({ page }) => {
  await setup(page, 'Що зайве?');
  await page.getByLabel('Кількість малюнків').selectOption({ label: '4' });
  await page.getByLabel('Зайвий малюнок').selectOption('topic:birds');
  await page.getByLabel('Підписи під малюнками').uncheck();
  await page.getByLabel('Озвучувати після натискання').check();
  await page.reload();
  await expect(page.getByLabel('Зайвий малюнок')).toHaveValue('topic:birds');
  await expect(page.getByLabel('Озвучувати після натискання')).toBeChecked();
  await play(page).click();
  const cards = dialog(page).locator('.card');
  await expect(cards).toHaveCount(4);
  await expect(cards.locator('span')).toHaveCount(0);
  const birds = GAME_TOPICS.find((topic) => topic.id === 'topic:birds')!.labels;
  const groups = await Promise.all(
    (await cards.all()).map(async (card) => {
      const label = await card.getAttribute('aria-label');
      if (birds.includes(label!)) return 1;
      expect(defaults[0]).toContain(label);
      return 0;
    }),
  );
  expect(groups.filter(Boolean)).toHaveLength(1);
  await cards.nth(groups.indexOf(0)).click();
  await expect(dialog(page).getByText('Спробуй ще раз', { exact: true })).toBeVisible();
  await cards.nth(groups.indexOf(1)).click();
  await expect(dialog(page).getByText(/Готово!/)).toBeVisible();
});

test('sort from start to finish using only the keyboard', async ({ page }) => {
  await page.goto('/games');
  const tabTo = async (control: Locator) => {
    for (let i = 0; i < 32; i++) {
      await page.keyboard.press('Tab');
      if (await control.evaluate((el) => el === document.activeElement)) return;
    }
    throw new Error('Tab did not reach ' + control);
  };
  await tabTo(page.getByRole('button', { name: 'Розклади по групах' }));
  await page.keyboard.press('Enter');
  await expect(play(page)).toBeEnabled();
  await expect(page.getByText(/Для гри без інтернету/)).toHaveCount(0);
  await tabTo(play(page));
  await page.keyboard.press('Enter');
  const board = dialog(page);
  const card = board.locator('.movable');
  // The game starts on its card, not on the exit.
  await expect(card).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await expect(card).toBeFocused();
    const index = await binFor(card);
    await page.keyboard.press('Space');
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    if (index) await page.keyboard.press('Tab');
    await expect(board.locator('.bin').nth(index)).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(board.getByRole('button', { name: 'Ще раз' })).toBeVisible();
  await expect(board.getByRole('group', { name: 'Готово!' })).toBeFocused();
});

test('sorting supports dragging, tapping and three bins on a tablet', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await setup(page, 'Розклади по групах');
  await page.getByLabel('Кількість груп').selectOption({ label: '3' });
  await expect(page.getByText(/Для гри без інтернету/)).toHaveCount(0);
  await play(page).click();
  const board = dialog(page);
  const card = board.locator('.movable');
  const bins = board.locator('.bin');
  await expect(bins).toHaveCount(3);
  for (let i = 0; i < 6; i++) {
    const label = await card.getAttribute('aria-label');
    const bin = await binFor(card);
    if (i === 0) {
      await card.dragTo(bins.nth(bin));
      await expect(card).toHaveAttribute('aria-pressed', 'false');
    } else {
      await card.click();
      await bins.nth(bin).click();
    }
    if (i < 5) await expect(card).not.toHaveAttribute('aria-label', label!);
  }
  await expect(board.getByText(/Готово!/)).toBeVisible();
});

test('a mouse drop counts once the card covers the bin, even with the pointer outside it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await setup(page, 'Розклади по групах');
  await play(page).click();
  const board = dialog(page);
  const card = board.locator('.movable');
  const bins = board.locator('.bin');
  const label = (await card.getAttribute('aria-label'))!;
  const target = bins.nth(await binFor(card));
  const from = (await card.boundingBox())!;
  const to = (await target.boundingBox())!;
  // Grab the card just below its top edge, like a child grabbing it anywhere.
  const grab = { x: from.x + from.width / 2, y: from.y + 6 };
  // Let go when the card's top sits a little above the bin: the card covers the bin, the pointer
  // stays above it.
  const drop = { x: to.x + to.width / 2, y: to.y - 12 };
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  // One move must suffice, even if the browser coalesces intermediate events.
  await page.mouse.move(drop.x, drop.y);
  await expect(target).toHaveClass(/drop-target/);
  const hit = await page.evaluate(
    ({ x, y }) => document.elementsFromPoint(x, y).some((el) => el.hasAttribute('data-bin')),
    drop,
  );
  expect(hit).toBe(false);
  await page.mouse.up();
  await expect(card).not.toHaveAttribute('aria-label', label);
  await expect(target).not.toHaveClass(/drop-target/);
});

test('receptive prompt can be repeated and answered from six pictures', async ({ page }) => {
  await setup(page, 'Покажи…');
  await page.getByLabel('Кількість малюнків').selectOption({ label: '6' });
  await play(page).click();
  const board = dialog(page);
  const prompt = await board.getByRole('heading').innerText();
  const word = prompt.match(/^Покажи, де (.+)$/)![1];
  await board.getByRole('button', { name: 'Повторити' }).click();
  await expect(board.getByRole('heading')).toHaveText(prompt);
  await expect(board.locator('.card')).toHaveCount(6);
  await board.getByRole('button', { name: word, exact: true }).click();
  await expect(board.getByText(/Готово!/)).toBeVisible();
});

test('custom picks survive a reload and missing choices prevent play', async ({ page }) => {
  await setup(page, 'Знайди пару');
  await page.getByLabel('Джерело малюнків').selectOption('custom');
  await expect(play(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByLabel('Підпис під символом').fill('Напій');
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: 'Прибрати «Напій»' }).click();
  await expect(page.locator('.remove')).toHaveCount(0);
  await expect(play(page)).toBeDisabled();
});

test('kid tile starts the prepared game without revealing setup and exits to kid home', async ({
  page,
}) => {
  await setup(page, 'Що зайве?');
  await expect(play(page)).toBeEnabled();
  await page.goto('/kid/setup');
  // The teacher sees which game it is, and where to change it.
  await expect(page.locator('.option-title')).toHaveText('Гра «Що зайве?»');
  await expect(page.getByRole('link', { name: 'Змінити гру' })).toHaveAttribute('href', '/games');
  await page.getByRole('button', { name: 'Додати ігри' }).click();
  await expect(page.locator('.selected-item .item-meta')).toHaveText('Гра «Що зайве?»');
  // Another tab changes the game, and back.
  const other = await page.context().newPage();
  await mockArasaac(other);
  await other.goto('/games');
  await other.getByRole('button', { name: 'Покажи…', exact: true }).click();
  await expect(page.locator('.option-title')).toHaveText('Гра «Покажи…»');
  await expect(page.locator('.selected-item .item-meta')).toHaveText('Гра «Покажи…»');
  await other.getByRole('button', { name: 'Що зайве?', exact: true }).click();
  await expect(page.locator('.option-title')).toHaveText('Гра «Що зайве?»');
  await other.close();
  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  await page.getByRole('button', { name: 'Ігри', exact: true }).click();
  await expect(dialog(page).getByRole('heading')).toHaveText('Що зайве?');
  await expect(page.locator('.options, .app-header')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/kid$/);
});

test('tablet targets stay large with eight pairs and reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1024, height: 768 });
  await setup(page, 'Знайди пару');
  await page.getByLabel('Кількість пар').selectOption({ label: '8' });
  await expect(play(page)).toBeEnabled();
  await expect(play(page)).toBeInViewport({ ratio: 1 });
  await play(page).click();
  const board = dialog(page);
  await expect(board.locator('.card')).toHaveCount(16);
  await board.locator('.card').first().click();
  await expect(board.locator('img')).toHaveCount(1);
  expect(
    await board.getByRole('button').evaluateAll((buttons) =>
      buttons.every((button) => {
        const { width, height } = button.getBoundingClientRect();
        return width >= 64 && height >= 64;
      }),
    ),
  ).toBe(true);
  expect(
    await board.locator('.stage').evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeLessThanOrEqual(1);
});

for (const [width, height] of [
  [360, 640],
  [375, 667],
  [667, 375],
]) {
  test(`phone sorting keeps bins, feedback and replay visible at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await setup(page, 'Розклади по групах');
    for (const count of [2, 3]) {
      await page.getByLabel('Кількість груп').selectOption({ label: String(count) });
      await expect(page.getByText(/Для гри без інтернету/)).toHaveCount(0);
      await play(page).click();
      const board = dialog(page);
      const bins = board.locator('.bin');
      const card = board.locator('.movable');
      const feedback = board.locator('.feedback');
      await expect(bins).toHaveCount(count);
      for (const bin of await bins.all()) await expect(bin).toBeInViewport({ ratio: 1 });
      await expect(feedback).toBeInViewport({ ratio: 1 });
      for (let i = 0; i < 2 * count; i++) {
        const label = await card.getAttribute('aria-label');
        const index = await binFor(card);
        await card.click();
        await expect(card).toHaveAttribute('aria-pressed', 'true');
        await bins.nth(index).click();
        if (i < 2 * count - 1) await expect(card).not.toHaveAttribute('aria-label', label!);
      }
      await expect(board.getByRole('button', { name: 'Ще раз' })).toBeInViewport({ ratio: 1 });
      await expect(feedback).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
    }
  });
}

test('grouped games restrict sources, reject duplicates and use a fallback for blank names', async ({
  page,
}) => {
  await setup(page, 'Знайди пару');
  const source = page.getByLabel('Джерело малюнків');
  await source.selectOption('category:school');
  await page.reload();
  await expect(source).toHaveValue('category:school');
  await page.getByRole('button', { name: 'Що зайве?' }).click();
  await expect(page.getByLabel('Основна група')).toHaveValue('topic:fruit');
  const allowed = ['custom', ...GAME_TOPICS.map((topic) => topic.id)];
  for (const select of await page.locator('.pool select').all()) {
    expect(
      await select.evaluate((el: HTMLSelectElement) =>
        Array.from(el.options, (option) => option.value),
      ),
    ).toEqual(allowed);
  }
  await page.getByLabel('Зайвий малюнок').selectOption('topic:fruit');
  await expect(page.getByText('Оберіть групи з різних тем.')).toBeVisible();
  await expect(play(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Розклади по групах' }).click();
  await expect(
    page.locator('.pool option[value^="set:"], .pool option[value^="category:"]'),
  ).toHaveCount(0);
  await expect(page.getByText('Оберіть групи з різних тем.')).toBeVisible();
  await expect(play(page)).toBeDisabled();
  await page.getByRole('combobox', { name: 'Група 1', exact: true }).selectOption('custom');
  await page.getByLabel('Назва групи 1').fill('  ');
  await expect(page.locator('.message')).toContainText('Для «Група 1»');
  await expect(page.locator('.message')).toContainText('Спільні малюнки');
  await page.getByRole('button', { name: 'Знайди пару' }).click();
  await expect(page.locator('.message')).toHaveText(
    'Потрібно різних малюнків: щонайменше 4. Додайте малюнки або змініть набір.',
  );
});

test('a custom group cannot reuse the same picture as a curated topic', async ({ page }) => {
  await page.addInitScript(({ key, config }) => localStorage.setItem(key, JSON.stringify(config)), {
    key: STORAGE_KEY,
    config: {
      ...DEFAULT_CONFIG,
      game: 'sort',
      groups: [
        DEFAULT_CONFIG.groups[0],
        { source: 'custom', name: 'Мої малюнки', picks: ['word:яблуко'] },
        DEFAULT_CONFIG.groups[2],
      ],
    },
  });
  await page.goto('/games');
  await expect(page.getByRole('button', { name: 'Прибрати «яблуко»' })).toBeVisible();
  await expect(page.locator('.message')).toContainText('Для «Мої малюнки»');
  await expect(play(page)).toBeDisabled();
  await page.getByRole('combobox', { name: 'Група 1', exact: true }).selectOption('topic:birds');
  await expect(play(page)).toBeEnabled();
});

test('legacy grouped settings migrate and name and topic errors appear during downloads', async ({
  page,
}) => {
  await page.addInitScript(({ key, config }) => localStorage.setItem(key, JSON.stringify(config)), {
    key: STORAGE_KEY,
    config: {
      ...DEFAULT_CONFIG,
      game: 'sort',
      groups: ['set:school-day', 'category:routine', 'set:numbers'].map((source, i) => ({
        ...DEFAULT_CONFIG.groups[i],
        source,
      })),
    },
  });
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => (release = resolve));
  await page.route('https://static.arasaac.org/**', async (route) => {
    await delayed;
    await route.fallback();
  });
  try {
    await page.goto('/games');
    const first = page.getByRole('combobox', { name: 'Група 1', exact: true });
    const second = page.getByRole('combobox', { name: 'Група 2', exact: true });
    await expect(first).toHaveValue('topic:fruit');
    await expect(second).toHaveValue('topic:transport');
    await expect(play(page)).toHaveText('Завантажую малюнки…');
    await second.selectOption('topic:fruit');
    await expect(page.getByText('Оберіть групи з різних тем.')).toBeVisible();
    await second.selectOption('custom');
    await page.getByLabel('Назва групи 2').fill('  фрукти  ');
    await expect(page.getByText('Дайте групам різні назви.')).toBeVisible();
    await expect(play(page)).toHaveText('Почати гру');
    await expect(play(page)).toBeDisabled();
    await expect(page.getByText(/Для гри без інтернету/)).toBeVisible();
  } finally {
    release();
  }
});

test('kid mode starts at the minimum and keeps the deal as background pictures arrive', async ({
  page,
}) => {
  await page.addInitScript(
    ({ key, config }) => {
      localStorage.setItem(key, JSON.stringify(config));
      sessionStorage.setItem('vs-ua-kid-session', '1');
    },
    { key: STORAGE_KEY, config: { ...DEFAULT_CONFIG, game: 'odd' } },
  );
  const early = ['яблуко', 'груша', 'машина'].map((label) =>
    arasaacImageUrl(resolveVocabularyEntry(label)!.arasaacId!),
  );
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => (release = resolve));
  let pending = 0;
  await page.route('https://static.arasaac.org/**', async (route) => {
    if (!early.includes(route.request().url())) {
      pending++;
      await delayed;
    }
    await route.fallback();
  });
  try {
    await page.goto('/games?from=kid');
    const cards = dialog(page).locator('.card');
    await expect(cards).toHaveCount(3);
    const initial = await cards.allTextContents();
    expect(initial.map((s) => s.trim()).sort()).toEqual(['яблуко', 'груша', 'машина'].sort());
    await expect.poll(() => pending).toBe(6);
    release();
    await expect
      .poll(() =>
        page.evaluate(
          async () => (await (await caches.open('vs.games.pictograms.v1')).keys()).length,
        ),
      )
      .toBe(defaults[0].length + defaults[1].length);
    await expect(cards).toHaveText(initial);
  } finally {
    release();
  }
});

test('evicts old game pictures from a previously oversized first-visit cache', async ({ page }) => {
  await page.goto('/');
  const apple = arasaacImageUrl(resolveVocabularyEntry('яблуко')!.arasaacId!);
  await page.evaluate(
    async ({ url, png }) => {
      const cache = await caches.open('vs.games.pictograms.v1');
      for (let i = 0; i < 161; i++) {
        if (i === 0)
          await cache.put(
            url,
            new Response(Uint8Array.from(png), { headers: { 'Content-Type': 'image/png' } }),
          );
        await cache.put('/old-' + i, new Response('old'));
      }
    },
    { url: apple, png: Array.from(COLOUR_PNG) },
  );
  // The oldest entry is part of the current game and cannot be fetched again.
  await page.route(apple, (route) => route.abort());
  await setup(page, 'Знайди пару');
  await expect(play(page)).toBeEnabled();
  await expect(page.getByText(/Для гри без інтернету/)).toHaveCount(0);
  const keys = await page.evaluate(async () => {
    const cache = await caches.open('vs.games.pictograms.v1');
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(keys).toHaveLength(160);
  expect(keys).not.toContain('/old-0');
  expect(keys).toContain('/old-160');
  expect(keys).toContain(new URL(apple).pathname);
});

// «Що спочатку?»
const sequenceOf = (id: string) => BUILTIN_SEQUENCES.find((item) => item.id === id)!;

/** Saves the game settings before the page loads, as a teacher's earlier visit would have. */
async function prepareSequence(
  page: Page,
  ids: string[],
  options: { errorless?: boolean; steps?: number; kid?: boolean } = {},
) {
  const { errorless = true, steps = 0, kid = false } = options;
  const config = {
    ...DEFAULT_CONFIG,
    game: 'sequence',
    counts: { ...DEFAULT_CONFIG.counts, sequence: steps },
    sequence: { all: false, ids, errorless },
  };
  await page.addInitScript(
    ({ key, value, kid }) => {
      localStorage.setItem(key, JSON.stringify(value));
      if (kid) sessionStorage.setItem('vs-ua-kid-session', '1');
    },
    { key: STORAGE_KEY, value: config, kid },
  );
}

async function openSequence(
  page: Page,
  ids: string[],
  options?: Parameters<typeof prepareSequence>[2],
) {
  await prepareSequence(page, ids, options);
  await page.goto('/games');
  await expect(play(page)).toBeEnabled();
  await play(page).click();
  const board = dialog(page);
  await expect(board.locator('.slot')).toHaveCount(
    options?.steps || sequenceOf(ids[0]).steps.length,
  );
  return board;
}

/** The visible «Готово!»; the same words are also read out by the live region. */
const doneText = (board: Locator) =>
  board.locator('.feedback [aria-hidden="true"]').filter({ hasText: 'Готово!' });

const stepCard = (board: Locator, id: string, step: number) =>
  board.getByRole('button', { name: sequenceOf(id).steps[step].label, exact: true });

test('a sequence is played by tapping: a wrong place returns the card, then it is finished', async ({
  page,
}) => {
  const id = 'wash-hands';
  const steps = sequenceOf(id).steps;
  const board = await openSequence(page, [id]);
  const slots = board.locator('.slot');
  await expect(board.getByRole('heading')).toHaveText('Мию руки');
  await expect(board.locator('.movable')).toHaveCount(steps.length);
  // The tray never starts in the right order.
  const labels = await board
    .locator('.movable')
    .evaluateAll((cards) => cards.map((card) => card.getAttribute('aria-label')));
  expect(labels).not.toEqual(steps.map((step) => step.label));

  await stepCard(board, id, 2).click();
  await expect(stepCard(board, id, 2)).toHaveAttribute('aria-pressed', 'true');
  await slots.first().click();
  await expect(board.getByText('Спробуй ще раз', { exact: true })).toBeVisible();
  await expect(slots.first()).toHaveAttribute('aria-label', 'Місце 1, порожнє');
  await expect(stepCard(board, id, 2)).toBeVisible();
  await expect(stepCard(board, id, 2)).toHaveAttribute('aria-pressed', 'false');
  await expect(board.getByText(/спробуй інше місце/)).toBeAttached();

  for (let i = 0; i < steps.length; i++) {
    await stepCard(board, id, i).click();
    await slots.nth(i).click();
    await expect(slots.nth(i)).toHaveAttribute('aria-label', `${i + 1} ${steps[i].label}`);
    if (i < steps.length - 1) await expect(stepCard(board, id, i)).toBeHidden();
  }
  await expect(doneText(board)).toBeVisible();
  await expect(board.getByRole('button', { name: 'Наступна' })).toHaveCount(0);
  await expect(board.getByRole('button', { name: 'Ще раз' })).toBeVisible();
  await expect(board.getByRole('group', { name: 'Готово!' })).toBeFocused();
  await board.getByRole('button', { name: 'Ще раз' }).click();
  await expect(board.locator('.slot.filled')).toHaveCount(0);
  await expect(board.locator('.movable')).toHaveCount(steps.length);
  await page.keyboard.press('Escape');
  await expect(play(page)).toBeFocused();
});

test('a sequence is played from start to finish using only the keyboard', async ({ page }) => {
  const id = 'brush-teeth';
  const steps = sequenceOf(id).steps;
  const board = await openSequence(page, [id]);
  const slots = board.locator('.slot');
  const reach = async (control: Locator) => {
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 24; i++) {
        if (await control.evaluate((el) => el === document.activeElement)) return;
        await page.keyboard.press(key);
      }
    }
    throw new Error('The keyboard did not reach ' + control);
  };
  for (let i = 0; i < steps.length; i++) {
    await reach(stepCard(board, id, i));
    await page.keyboard.press('Space');
    await expect(stepCard(board, id, i)).toHaveAttribute('aria-pressed', 'true');
    // Choosing a card moves on to the first empty place.
    await expect(slots.nth(i)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(slots.nth(i)).toHaveAttribute('aria-label', `${i + 1} ${steps[i].label}`);
  }
  await expect(doneText(board)).toBeVisible();
  await expect(board.getByRole('button', { name: 'Ще раз' })).toBeVisible();
  await expect(board.getByRole('group', { name: 'Готово!' })).toBeFocused();
  await expect(board.locator('[role=status]').last()).toContainText('Готово!');
});

test('dragging places a card, and a drop in the wrong place sends it back', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const id = 'plant-flower';
  const steps = sequenceOf(id).steps;
  const board = await openSequence(page, [id]);
  const slots = board.locator('.slot');
  await stepCard(board, id, 1).dragTo(slots.nth(0));
  await expect(board.getByText('Спробуй ще раз', { exact: true })).toBeVisible();
  await expect(slots.nth(0)).toHaveAttribute('aria-label', 'Місце 1, порожнє');
  await expect(stepCard(board, id, 1)).toHaveCSS('transform', 'none');
  for (let i = 0; i < steps.length; i++) {
    if (i % 2) {
      await stepCard(board, id, i).click();
      await slots.nth(i).click();
    } else {
      await stepCard(board, id, i).dragTo(slots.nth(i));
    }
    await expect(slots.nth(i)).toHaveAttribute('aria-label', `${i + 1} ${steps[i].label}`);
  }
  await expect(doneText(board)).toBeVisible();
});

test('a sequence drag highlights only usable slots and drops with the pointer below them', async ({
  page,
}) => {
  const id = 'wash-hands';
  const board = await openSequence(page, [id]);
  const slots = board.locator('.slot');
  await stepCard(board, id, 0).click();
  await slots.first().click();
  await expect(slots.first()).toHaveAttribute('aria-disabled', 'true');

  const card = (await stepCard(board, id, 1).boundingBox())!;
  const locked = (await slots.first().boundingBox())!;
  const target = (await slots.nth(1).boundingBox())!;
  await page.mouse.move(card.x + card.width / 2, card.y + card.height - 6);
  await page.mouse.down();
  await page.mouse.move(locked.x + locked.width / 2, locked.y + locked.height / 2);
  await expect(board.locator('.dragging')).toHaveCount(1);
  await expect(slots.first()).not.toHaveClass(/drop-target/);
  await page.mouse.move(target.x + target.width / 2, target.y + target.height + 6);
  await expect(slots.nth(1)).toHaveClass(/drop-target/);
  await page.mouse.up();
  await expect(slots.nth(1)).toHaveAttribute('aria-label', '2 ' + sequenceOf(id).steps[1].label);
  await expect(board.locator('.drop-target')).toHaveCount(0);
});

test('without errorless help any place is accepted and «Перевірити» shows mistakes gently', async ({
  page,
}) => {
  const id = 'make-sandwich';
  const steps = sequenceOf(id).steps;
  const board = await openSequence(page, [id], { errorless: false });
  const slots = board.locator('.slot');
  // The last two steps swap places.
  const order = [0, 1, 2, 4, 3];
  for (const [slot, step] of order.entries()) {
    await expect(board.getByRole('button', { name: 'Перевірити' })).toHaveCount(0);
    await stepCard(board, id, step).click();
    await slots.nth(slot).click();
  }
  await expect(board.getByText('Спробуй ще раз', { exact: true })).toHaveCount(0);
  await board.getByRole('button', { name: 'Перевірити' }).click();
  await expect(board.locator('.slot.look')).toHaveCount(2);
  await expect(board.getByText('Подивись ще раз', { exact: true })).toBeVisible();
  await expect(slots.nth(3)).toHaveAttribute('aria-label', `4 ${steps[4].label}, подивись ще раз`);
  // Pick the two cards up again and put them where they belong.
  await slots.nth(3).click();
  await slots.nth(4).click();
  await expect(board.locator('.slot.look')).toHaveCount(0);
  await stepCard(board, id, 3).click();
  await slots.nth(3).click();
  await stepCard(board, id, 4).click();
  await slots.nth(4).click();
  await board.getByRole('button', { name: 'Перевірити' }).click();
  await expect(doneText(board)).toBeVisible();
  await expect(slots.locator('.badge--right')).toHaveCount(steps.length);
});

test('setup chooses sequences, step count, labels and speech, and the choice survives a reload', async ({
  page,
}) => {
  await setup(page, 'Що спочатку?');
  await expect(page.getByLabel('Усі по черзі')).toBeChecked();
  await expect(page.getByLabel('Без помилок', { exact: false })).toBeChecked();
  await page.getByLabel('Усі по черзі').uncheck();
  const list = page.getByRole('group', { name: 'Вибір послідовностей' });
  for (const { title } of BUILTIN_SEQUENCES) {
    if (title !== 'Мию руки' && title !== 'Чищу зуби') await list.getByLabel(title).uncheck();
  }
  await page.getByLabel('Кількість кроків').selectOption({ label: 'Перші 3' });
  await page.getByLabel('Підписи під малюнками').uncheck();
  await page.getByLabel('Озвучувати після натискання').check();
  await page.reload();
  await expect(page.getByLabel('Усі по черзі')).not.toBeChecked();
  await expect(list.getByLabel('Чищу зуби')).toBeChecked();
  await expect(list.getByLabel('Одягаюся взимку')).not.toBeChecked();
  await expect(page.getByLabel('Кількість кроків')).toHaveValue(/3/);
  await expect(page.getByLabel('Підписи під малюнками')).not.toBeChecked();
  await expect(play(page)).toBeEnabled();
  await play(page).click();
  const board = dialog(page);
  await expect(board.getByRole('heading')).toHaveText('Мию руки');
  await expect(board.locator('.slot')).toHaveCount(3);
  await expect(board.locator('.caption')).toHaveCount(0);
  // The first three steps, whatever the order of the cards.
  for (let i = 0; i < 3; i++) {
    await stepCard(board, 'wash-hands', i).click();
    await board.locator('.slot').nth(i).click();
  }
  await expect(doneText(board)).toBeVisible();
  await board.getByRole('button', { name: 'Наступна' }).click();
  await expect(board.getByRole('heading')).toHaveText('Чищу зуби');
  await expect(board.locator('.slot')).toHaveCount(3);
  // The new sequence has not been finished, so there is nothing to replay yet.
  await expect(board.getByRole('button', { name: 'Ще раз' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(play(page)).toBeFocused();
});

test('choosing no sequence prevents play and says why', async ({ page }) => {
  await setup(page, 'Що спочатку?');
  await page.getByLabel('Усі по черзі').uncheck();
  const list = page.getByRole('group', { name: 'Вибір послідовностей' });
  for (const { title } of BUILTIN_SEQUENCES) await list.getByLabel(title).uncheck();
  await expect(play(page)).toBeDisabled();
  await expect(page.getByText('Оберіть хоча б одну послідовність.')).toBeVisible();
  await list.getByLabel('Ранок').check();
  await expect(play(page)).toBeEnabled();
});

test('settings saved before «Що спочатку?» existed still load, and the new game uses defaults', async ({
  page,
}) => {
  const { sequence: _sequence, ...saved } = DEFAULT_CONFIG;
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), {
    key: STORAGE_KEY,
    value: {
      ...saved,
      game: 'odd',
      speech: true,
      counts: { pairs: 6, odd: 4, sort: 2, show: 3 },
    },
  });
  await page.goto('/games');
  await expect(page.getByLabel('Кількість малюнків')).toHaveValue(/4/);
  await expect(page.getByLabel('Озвучувати після натискання')).toBeChecked();
  await page.getByRole('button', { name: 'Що спочатку?', exact: true }).click();
  await expect(page.getByLabel('Усі по черзі')).toBeChecked();
  await expect(page.getByLabel('Кількість кроків')).toHaveValue(/0/);
});

test('the kid tile starts the prepared sequence game and exits to kid home', async ({ page }) => {
  await prepareSequence(page, ['morning']);
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: 'Додати ігри' }).click();
  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  await page.getByRole('button', { name: 'Ігри', exact: true }).click();
  await expect(dialog(page).getByRole('heading')).toHaveText('Ранок');
  await expect(dialog(page).locator('.slot')).toHaveCount(6);
  await expect(page.locator('.options, .app-header')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/kid$/);
});

test('with all sequences the game starts once one is ready and goes on in turn', async ({
  page,
}) => {
  const first = BUILTIN_SEQUENCES[0];
  const second = BUILTIN_SEQUENCES[1];
  await page.addInitScript(
    ({ key, config }) => {
      localStorage.setItem(key, JSON.stringify(config));
      sessionStorage.setItem('vs-ua-kid-session', '1');
    },
    {
      key: STORAGE_KEY,
      config: { ...DEFAULT_CONFIG, game: 'sequence' },
    },
  );
  await page.goto('/games?from=kid');
  const board = dialog(page);
  await expect(board.getByRole('heading')).toHaveText(first.title);
  for (let i = 0; i < first.steps.length; i++) {
    await stepCard(board, first.id, i).click();
    await board.locator('.slot').nth(i).click();
  }
  await board.getByRole('button', { name: 'Наступна' }).click();
  await expect(board.getByRole('heading')).toHaveText(second.title);
});

const phones: [number, number][] = [
  [360, 640],
  [375, 667],
  [667, 375],
  [768, 1024],
  [1024, 768],
];
for (const [width, height] of phones) {
  test(`sequence cards, places, feedback and replay stay visible at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    // Six, four and three steps cover every column layout.
    for (const id of ['dress-winter', 'wash-hands', 'dress-rain']) {
      const steps = sequenceOf(id).steps;
      const board = await openSequence(page, [id]);
      const feedback = board.locator('.feedback');
      const inView = async () => {
        // The wiggle and pop animations scale cards past the stage edge for a moment, and that
        // briefly widens its scrollable overflow. Measure the settled layout: how long the
        // animations take to finish depends on how busy the machine is.
        await board.evaluate((el) =>
          Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished)),
        );
        for (const control of await board.locator('.slot, .movable:visible').all()) {
          await expect(control).toBeInViewport({ ratio: 1 });
        }
        await expect(feedback).toBeInViewport({ ratio: 1 });
        expect(
          await board.locator('.stage').evaluate((el) => el.scrollHeight - el.clientHeight),
        ).toBeLessThanOrEqual(1);
        expect(
          await board.locator('.stage').evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
      };
      await inView();
      expect(
        await board.getByRole('button').evaluateAll(
          // Held sideways there is less height to share out: 48 px is still a big target.
          (buttons, least) =>
            buttons
              .filter((button) => button.getClientRects().length)
              .every((button) => {
                const rect = button.getBoundingClientRect();
                return rect.width >= least && rect.height >= least;
              }),
          height < 500 ? 48 : 64,
        ),
      ).toBe(true);
      // A wrong place gives visible feedback inside the screen too.
      await stepCard(board, id, steps.length - 1).click();
      await board.locator('.slot').first().click();
      await expect(board.getByText('Спробуй ще раз', { exact: true })).toBeInViewport({ ratio: 1 });
      await inView();
      for (let i = 0; i < steps.length; i++) {
        await stepCard(board, id, i).click();
        await board.locator('.slot').nth(i).click();
      }
      await expect(doneText(board)).toBeInViewport({ ratio: 1 });
      await expect(board.getByRole('button', { name: 'Ще раз' })).toBeInViewport({ ratio: 1 });
      await inView();
      await page.keyboard.press('Escape');
      // Leaving steps back over the game's own history entry; only then may the page load again.
      await expect.poll(() => page.evaluate(() => history.state?.fullScreenView)).toBeFalsy();
    }
  });
}

test('on a phone held sideways no place or card lies under the corner controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 667, height: 375 });
  // Six steps put the most cards, with the longest captions, in one row.
  const id = 'dress-winter';
  expect(sequenceOf(id).steps).toHaveLength(6);
  const board = await openSequence(page, [id]);
  const controls = await board.locator('.corner-controls').boundingBox();
  expect(controls).not.toBeNull();
  const clear = async () => {
    for (const rect of await board
      .locator('.slot, .movable:visible, h1, .feedback')
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()))) {
      const apart =
        rect.right <= controls!.x ||
        rect.left >= controls!.x + controls!.width ||
        rect.bottom <= controls!.y ||
        rect.top >= controls!.y + controls!.height;
      expect(apart).toBe(true);
    }
  };
  await clear();
  // The same once every place is filled, which puts a number and a caption on each card.
  for (let i = 0; i < 6; i++) {
    await stepCard(board, id, i).click();
    await board.locator('.slot').nth(i).click();
  }
  await expect(doneText(board)).toBeVisible();
  await clear();
  // The numbers clear the captions: no badge covers the text of its own card.
  const overlaps = await board.locator('.slot.filled').evaluateAll(
    (slots) =>
      slots.filter((slot) => {
        const badge = slot.querySelector('.number')!.getBoundingClientRect();
        const text = slot.querySelector('.caption')!.getBoundingClientRect();
        return (
          badge.bottom > text.top &&
          badge.right > text.left &&
          badge.top < text.bottom &&
          badge.left < text.right
        );
      }).length,
  );
  expect(overlaps).toBe(0);
});

test('with reduced motion nothing wiggles or pops, and the retry is still visible', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = 'wash-hands';
  const board = await openSequence(page, [id]);
  await stepCard(board, id, 1).click();
  await board.locator('.slot').first().click();
  await expect(board.getByText('Спробуй ще раз', { exact: true })).toBeVisible();
  await expect(board.locator('.slot').first()).toHaveCSS('animation-name', 'none');
  await expect(board.locator('.movable.retry')).toHaveCSS('animation-name', 'none');
  await expect(board.locator('.movable.retry')).toHaveCSS('border-top-style', 'dashed');
  await expect(board.locator('.movable.retry')).not.toHaveCSS('box-shadow', 'none');
  // The retry mark never replaces the focus ring of the card that has the keyboard focus.
  await board.locator('.movable.retry').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(board.locator('.movable.retry')).toBeFocused();
  await expect(board.locator('.movable.retry')).not.toHaveCSS('outline-style', 'none');
  for (let i = 0; i < 4; i++) {
    await stepCard(board, id, i).click();
    await board.locator('.slot').nth(i).click();
  }
  await expect(board.locator('.slot').first()).toHaveCSS('animation-name', 'none');
  await expect(board.locator('.star')).toHaveCSS('animation-name', 'none');
});

// Feedback: what was tapped, whether it was right, and a short sound.
const FEEDBACK_SOUND_KEY = APP_LOCAL_STORAGE_KEYS.feedbackSound;

/** Stands in for WebAudio and records the pitch of every note a game starts. */
async function recordNotes(page: Page) {
  await page.addInitScript(() => {
    const notes: number[] = [];
    (window as unknown as { __notes: number[] }).__notes = notes;
    class FakeContext {
      currentTime = 0;
      state = 'running';
      destination = {};
      resume = () => Promise.resolve();
      close = () => Promise.resolve();
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: (hz: number) => notes.push(Math.round(hz * 100) / 100) },
          connect() {},
          disconnect() {},
          start() {},
          stop() {},
          addEventListener() {},
        };
      }
      createGain() {
        const param = {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        };
        return { gain: param, connect() {}, disconnect() {} };
      }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
  });
}

/** The notes played since the last call. */
const takeNotes = (page: Page) =>
  page.evaluate(() => (window as unknown as { __notes: number[] }).__notes.splice(0));

const RIGHT_NOTES = [523.25, 783.99];
const AGAIN_NOTES = [440, 440];

async function openShow(page: Page) {
  await setup(page, 'Покажи…');
  await play(page).click();
  const board = dialog(page);
  const word = (await board.getByRole('heading').innerText()).replace('Покажи, де ', '');
  const labels = await board
    .locator('.card')
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')!));
  const answer = labels.indexOf(word);
  expect(answer, word).toBeGreaterThanOrEqual(0);
  const cards = board.locator('.card');
  return { board, right: cards.nth(answer), wrong: cards.nth(answer === 0 ? 1 : 0) };
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`show: a wrong card stays marked until the next tap, and the right one shows ✓ (${motion} motion)`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    const { board, right, wrong } = await openShow(page);
    await wrong.click();
    await expect(wrong).toHaveClass(/missed/);
    await expect(wrong.locator('.badge--try')).toHaveText('↻');
    await expect(wrong).not.toHaveCSS('box-shadow', 'none');
    await expect(wrong).toHaveAttribute('aria-label', /, спробуй ще раз$/);
    await expect(board.getByText('Спробуй ще раз', { exact: true })).toBeVisible();
    // The mark survives the end of the wiggle.
    await expect(wrong).toHaveCSS('animation-name', 'none');
    await expect(wrong).toHaveClass(/missed/);
    await expect(wrong.locator('.badge--try')).toBeVisible();
    await right.click();
    await expect(wrong).not.toHaveClass(/missed/);
    await expect(right).toHaveClass(/found/);
    await expect(right.locator('.badge--right')).toHaveText('✓');
    await expect(right).toHaveAttribute('aria-label', /, правильно$/);
    await expect(doneText(board)).toBeVisible();
    // Stars only fly when motion is allowed.
    await expect(board.locator('app-feedback-burst').first()).toHaveCSS(
      'display',
      motion === 'reduce' ? 'none' : 'block',
    );
  });
}

test('sorting: the bin that was tapped is marked, wrong or right, until the next card', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setup(page, 'Розклади по групах');
  await play(page).click();
  const board = dialog(page);
  const card = board.locator('.movable');
  const bins = board.locator('.bin');
  const bin = await binFor(card);
  await card.click();
  await bins.nth(bin === 0 ? 1 : 0).click();
  await expect(bins.nth(bin === 0 ? 1 : 0)).toHaveClass(/missed/);
  await expect(bins.nth(bin === 0 ? 1 : 0).locator('.badge--try')).toBeVisible();
  await expect(bins.nth(bin)).not.toHaveClass(/missed|right/);
  await bins.nth(bin).click();
  await expect(bins.nth(bin)).toHaveClass(/right/);
  await expect(bins.nth(bin).locator('.badge--right')).toHaveText('✓');
  await expect(bins.nth(bin === 0 ? 1 : 0)).not.toHaveClass(/missed/);
  await board.locator('.movable').click();
  await expect(board.locator('.bin.right')).toHaveCount(0);
});

test('a sequence keeps the wrong try marked on the card and the place, and ticks the right place', async ({
  page,
}) => {
  const id = 'wash-hands';
  const board = await openSequence(page, [id]);
  await stepCard(board, id, 1).click();
  await board.locator('.slot').first().click();
  await expect(board.locator('.slot.missed')).toHaveCount(1);
  await expect(board.locator('.movable.missed .badge--try')).toBeVisible();
  await expect(board.locator('.slot.retry')).toHaveCount(0);
  await expect(board.locator('.slot.missed .badge--try')).toBeVisible();
  await stepCard(board, id, 0).click();
  await expect(board.locator('.missed')).toHaveCount(0);
  await board.locator('.slot').first().click();
  await expect(board.locator('.slot.right .badge--right')).toHaveText('✓');
});

test('sounds: a soft cue for right, for «try again» and for done; one switch for every game', async ({
  page,
}) => {
  await recordNotes(page);
  const { board, right, wrong } = await openShow(page);
  const sound = board.getByRole('button', { name: 'Звукові сигнали' });
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await takeNotes(page);
  await wrong.click();
  expect(await takeNotes(page)).toEqual(AGAIN_NOTES);
  await right.click();
  // The only card in a «show» round: the round is done, so the finish arpeggio plays.
  expect(await takeNotes(page)).toHaveLength(4);
  // Off: silence, and the choice survives a reload.
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  expect(await takeNotes(page)).toEqual([]);
  expect(await page.evaluate((key) => localStorage.getItem(key), FEEDBACK_SOUND_KEY)).toBe('off');
  await page.getByRole('button', { name: 'Ще раз' }).click();
  // Whether the tapped card is right or not, nothing sounds.
  await board.locator('.card').first().click();
  expect(await takeNotes(page)).toEqual([]);
  await page.reload();
  await play(page).click();
  await expect(dialog(page).getByRole('button', { name: 'Звукові сигнали' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.goto('/number-shapes');
  await page.getByRole('button', { name: 'Грати на екрані' }).click();
  await expect(page.getByRole('button', { name: 'Звукові сигнали' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('sounds: a right place in a sequence plays the rising pair', async ({ page }) => {
  await recordNotes(page);
  const id = 'wash-hands';
  const board = await openSequence(page, [id]);
  await takeNotes(page);
  await stepCard(board, id, 1).click();
  await board.locator('.slot').first().click();
  expect(await takeNotes(page)).toEqual(AGAIN_NOTES);
  await stepCard(board, id, 0).click();
  await board.locator('.slot').first().click();
  expect(await takeNotes(page)).toEqual(RIGHT_NOTES);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('the marks stay inside the cards and add no scrolling', async ({ page }) => {
    const { board, right, wrong } = await openShow(page);
    await wrong.click();
    const inside = async (card: Locator, badge: string) => {
      const [outer, inner] = [await card.boundingBox(), await card.locator(badge).boundingBox()];
      expect(inner!.x).toBeGreaterThanOrEqual(outer!.x);
      expect(inner!.y).toBeGreaterThanOrEqual(outer!.y);
      expect(inner!.x + inner!.width).toBeLessThanOrEqual(outer!.x + outer!.width + 0.5);
      expect(inner!.y + inner!.height).toBeLessThanOrEqual(outer!.y + outer!.height + 0.5);
    };
    await inside(wrong, '.badge--try');
    await right.click();
    await inside(right, '.badge--right');
    for (const selector of ['.grid', '.stage']) {
      const [client, scroll] = await board
        .locator(selector)
        .first()
        .evaluate((el) => [el.clientWidth, el.scrollWidth]);
      expect(scroll, selector).toBeLessThanOrEqual(client);
    }
    await expect(board.getByRole('button', { name: 'Звукові сигнали' })).toBeInViewport();
  });
});
