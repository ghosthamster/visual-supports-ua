import type { Locator, Page } from '@playwright/test';
import { DEFAULT_CONFIG, STORAGE_KEY } from '../src/app/features/games/game-config';
import {
  arasaacImageUrl,
  resolveVocabularyEntry,
} from '../src/app/features/card-sets/card-sets.data';
import { GAME_TOPICS } from '../src/app/features/games/game-topics';
import { COLOUR_PNG, expect, test } from './fixtures';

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
  await expect(card).toBeVisible();
  await page.keyboard.press('Tab');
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
  await expect(board.getByRole('button', { name: 'Ще раз' })).toBeFocused();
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
  await page.getByRole('button', { name: 'Додати ігри' }).click();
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
