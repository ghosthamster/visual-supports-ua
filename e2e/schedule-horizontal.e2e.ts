import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { Board } from '../src/app/core/models';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';
import { setStyle, storeSchedule } from './own-schedule';

// A horizontal schedule on the child's screen: every step readable on phones and tablets.

const DAY = [
  'Прокидаємося',
  'Одягаємо синю куртку',
  'Чистимо зуби',
  'Снідаємо',
  'Взуваємо чоботи',
  'Йдемо до школи',
  'Привітаємося',
  'Сідаємо за парту',
  'Малюємо',
  'Повертаємося додому',
];

async function show(
  page: Page,
  labels: string[],
  {
    recorded = false,
    done = 0,
    title = 'Мій день',
    headings = [],
    ...style
  }: Partial<Board['style']> & {
    recorded?: boolean;
    done?: number;
    title?: string;
    headings?: string[];
  } = {},
) {
  const steps = labels.map((label, i) => ({
    label,
    photo: true,
    recorded: recorded && i % 3 < 2,
    done: i < done,
    heading: headings[i],
  }));
  await storeSchedule(page, 'day', title, steps);
  await setStyle(page, 'day', { orientation: 'horizontal', ...style });
  await page.goto('/board/day/show');
  await expect(page.locator('.schedule-col .card-image')).toHaveCount(labels.length);
  await page.evaluate(() => document.fonts.ready);
}

/** Headless WebKit may draw no frame for seconds; until it does, the board cannot see its new size. */
const frames = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

async function turnTo(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await frames(page);
}

/** Everything a child would stumble over; empty when the board is fine. */
const problems = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const list = document.querySelector('.schedule-list--horizontal')!;
    const room = list.getBoundingClientRect();
    const steps = [...list.querySelectorAll('.schedule-col')];
    const boxes = steps.map((step) => step.getBoundingClientRect());
    steps.forEach((step, i) => {
      const card = step.querySelector('.symbol-card')!.getBoundingClientRect();
      const picture = step.querySelector('.card-image')!.getBoundingClientRect();
      const label = step.querySelector('.card-label')!;
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      // A finished step may be smaller.
      const enough = step.matches('.is-done-step') ? 60 : 72;
      if (Math.min(picture.width, picture.height) < enough) found.push(`${i + 1}: small picture`);
      if (parseFloat(getComputedStyle(label).fontSize) < 12.5) found.push(`${i + 1}: small label`);
      if (
        text.left < card.left ||
        text.right > card.right ||
        text.top < picture.bottom - 2 ||
        text.bottom > card.bottom
      ) {
        found.push(`${i + 1}: label outside its card`);
      }
      if (card.left < room.left || card.right > room.right) found.push(`${i + 1}: cut sideways`);
      const before = boxes[i - 1];
      const inOrder =
        !before || boxes[i].left >= before.right - 1 || boxes[i].top >= before.bottom - 1;
      if (!inOrder) found.push(`${i + 1}: not after the step before it`);
      for (const button of step.querySelectorAll('button')) {
        const { width, height } = button.getBoundingClientRect();
        if (Math.min(width, height) < 44) found.push(`${i + 1}: small button`);
      }
    });
    // In one row the padding of the list may reach under the title: the steps may not.
    const top = Math.max(room.top, Math.min(...boxes.map((box) => box.top)));
    for (const corner of document.querySelectorAll('.corner-btn, .schedule-header > *')) {
      const box = corner.getBoundingClientRect();
      if (box.bottom > top + 1 && box.right > room.left && box.left < room.right) {
        found.push('the list lies under the title or a corner button');
      }
    }
    return found;
  });

/** The whole current step, with its number and «Зараз», is in the visible part of the list. */
const currentInView = (page: Page) =>
  page.evaluate(() => {
    const list = document.querySelector('.schedule-list--horizontal')!.getBoundingClientRect();
    const step = document.querySelector('.schedule-col.is-current')!.getBoundingClientRect();
    return (
      step.top >= list.top - 1 &&
      step.bottom <= Math.min(list.bottom, innerHeight) + 1 &&
      step.left >= list.left - 1 &&
      step.right <= list.right + 1
    );
  });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
});

const SIZES = [
  [320, 640],
  [390, 844],
  [768, 1024],
  [844, 390],
  [1024, 768],
];

for (const count of [3, 4, 5, 6, 7, 8, 9, 10]) {
  test(`${count} steps are readable on phones and tablets`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium' && ![3, 5, 10].includes(count), 'slow there');
    test.slow();
    for (const style of [
      {},
      { done: count - 1 },
      { done: count >> 1, showDoneColumn: true, recorded: true },
    ]) {
      await show(page, DAY.slice(0, count), style);
      for (const [width, height] of SIZES) {
        await turnTo(page, width, height);
        const at = `${width}×${height} ${JSON.stringify(style)}`;
        await expect.poll(() => problems(page), { message: at }).toEqual([]);
        await expect.poll(() => currentInView(page), { message: at }).toBe(true);
        expect(await brokenWords(page.locator('.schedule-col .card-label')), at).toEqual([]);
        expect(await horizontalOverflow(page), at).toBe(0);
      }
    }
  });
}

test('a heading is whole on every card, on a small ticked one too', async ({ page }) => {
  test.slow();
  const headings = ['Спочатку', 'Потім', 'Після обіду', 'Наприкінці', 'Увечері'];
  for (const count of [2, 3, 5]) {
    for (const letterCase of ['asTyped', 'upper'] as const) {
      const words = { headings, letterCase, done: count - 1 };
      await show(page, ['Їмо', 'Гра', 'Сон', 'Дім', 'Чай'].slice(0, count), words);
      for (const [width, height] of [...SIZES, [1920, 1080]]) {
        await turnTo(page, width, height);
        const at = `${count}, ${letterCase}, ${width}×${height}`;
        const cut = () =>
          page.locator('.schedule-col .card-heading').evaluateAll((all) =>
            all
              .filter((heading) => {
                const range = document.createRange();
                range.selectNodeContents(heading);
                const text = range.getBoundingClientRect();
                const card = heading.closest('.symbol-card')!.getBoundingClientRect();
                const small = parseFloat(getComputedStyle(heading).fontSize) < 12.5;
                return small || text.left < card.left || text.right > card.right;
              })
              .map((heading) => heading.textContent),
          );
        await expect.poll(cut, { message: at }).toEqual([]);
        expect(await brokenWords(page.locator('.schedule-col .card-heading')), at).toEqual([]);
        await expect.poll(() => problems(page), { message: at }).toEqual([]);
        expect(await horizontalOverflow(page), at).toBe(0);
      }
    }
  }
});

test('long words make the cards of «Зараз і далі» and of one step higher, never cut', async ({
  page,
}) => {
  const label = 'Одягаємо синю куртку, шапку та рукавички, бо на вулиці сьогодні дуже холодно';
  const steps = [0, 1, 2].map(() => ({ label, photo: true, heading: 'Потім' }));
  await storeSchedule(page, 'day', 'Мій день', steps);
  for (const [showMode, cards] of [
    ['nowNext', 2],
    ['step', 1],
  ] as const) {
    await setStyle(page, 'day', { showMode });
    await page.goto('/board/day/show');
    await expect(page.locator('.symbol-card .card-image')).toHaveCount(cards);
    for (const [width, height] of [
      [390, 844],
      [844, 390],
    ]) {
      await turnTo(page, width, height);
      const cut = () =>
        page.locator('.symbol-card').evaluateAll((all) =>
          all.map((card) => {
            const words = card.querySelector('.card-label')!.getBoundingClientRect();
            return words.bottom > card.getBoundingClientRect().bottom;
          }),
        );
      const at = `${showMode}, ${width}×${height}`;
      await expect.poll(cut, { message: at }).toEqual(Array(cards).fill(false));
    }
  }
});

test('without a title the rows keep clear of the corner buttons', async ({ page }) => {
  await show(page, DAY, { title: '' });
  for (const [width, height] of SIZES) {
    await turnTo(page, width, height);
    await expect.poll(() => problems(page), { message: `${width}×${height}` }).toEqual([]);
  }
});

test('capitals and long words are never broken on a phone', async ({ page }) => {
  test.slow();
  const long = ['Фізкультхвилинка', 'Гра', 'Прокидаємося', 'Музично-ритмічне заняття'];
  for (const labels of [DAY, long]) {
    for (const fontFamily of ['Nunito', 'Andika']) {
      await show(page, labels, { letterCase: 'upper', fontFamily, recorded: true });
      for (const [width, height] of SIZES) {
        await turnTo(page, width, height);
        const at = `${width}×${height} ${fontFamily}`;
        await expect.poll(() => problems(page), { message: at }).toEqual([]);
        const broken = () => brokenWords(page.locator('.schedule-col .card-label'));
        await expect.poll(broken, { message: at }).toEqual([]);
        await expect.poll(() => currentInView(page), { message: at }).toBe(true);
      }
    }
  }
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`the list follows the current step, motion: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 320, height: 640 });
    await show(page, DAY);
    const cards = page.locator('.schedule-col button.symbol-card');
    for (let step = 0; step < 9; step++) {
      await expect(page.locator('.schedule-col').nth(step)).toHaveClass(/is-current/);
      await expect.poll(() => currentInView(page), { message: `step ${step + 1}` }).toBe(true);
      // By keyboard too: Tab leads from the finished step to the next one.
      if (step === 0) await cards.first().focus();
      else await page.keyboard.press('Tab');
      await expect(cards.nth(step)).toBeFocused();
      await page.keyboard.press('Enter');
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);

    // Opened again, or turned, it starts at the current step.
    await expect(page.getByText('Готово: 9 / 10')).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => currentInView(page)).toBe(true);
    await page.reload();
    await expect(page.locator('.schedule-col.is-current')).toBeVisible();
    await expect.poll(() => currentInView(page)).toBe(true);
  });
}

test('ticking a later step leaves the list where the child scrolled it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await show(page, DAY);
  const list = page.locator('.schedule-list--horizontal');
  await page.locator('.schedule-col button.symbol-card').last().click();
  await expect(page.getByText('Готово: 1 / 10')).toBeVisible();
  // Long enough for a smooth scroll to begin.
  await frames(page);
  await page.waitForTimeout(400);
  expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(100);
});

test('a long day is readable on large screens too', async ({ page }) => {
  test.slow();
  const long = [
    'Прокидаємося вранці',
    'Одягаємо синю куртку',
    'Фізкультхвилинка',
    'Снідаємо в їдальні',
    'Взуваємо чоботи',
    'Музично-ритмічне заняття',
    'Привітаємося',
    'Самообслуговування',
    'Малюємо фарбами',
    'Повертаємося додому',
  ];
  for (const style of [{ done: 5 }, { done: 5, recorded: true, showDoneColumn: true }]) {
    await show(page, long, style);
    for (const [width, height] of [
      [1367, 768],
      [1440, 900],
      [1920, 1080],
      [2560, 1440],
    ]) {
      await turnTo(page, width, height);
      const at = `${width}×${height} ${JSON.stringify(style)}`;
      await expect.poll(() => problems(page), { message: at }).toEqual([]);
      expect(await brokenWords(page.locator('.schedule-col .card-label')), at).toEqual([]);
      if ('showDoneColumn' in style) continue; // It takes some of the width.
      // The whole day at once, with larger pictures than one row could give.
      const list = page.locator('.schedule-list--horizontal');
      expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight), at).toBe(0);
      const picture = (await page.locator('.schedule-col .card-image').last().boundingBox())!;
      expect(Math.min(picture.width, picture.height), at).toBeGreaterThan(125);
    }
  }
});

test('a board that fits stays in one row, on a large screen too', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await show(page, ['Їмо', 'Гра', 'Сон', 'Дім']);
  const list = page.locator('.schedule-list--horizontal');
  await expect(list).toHaveClass(/fits-words/);
  await expect(list).not.toHaveClass(/is-grid/);
  await show(page, DAY);
  await expect(list).toHaveClass(/is-grid/);
  await show(page, ['Їмо', 'Гра', 'Сон', 'Дім', 'Чай', 'Ліс']);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(list).not.toHaveClass(/is-grid/);
});

test('the rows have no serious axe problems, by day and in contrast', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const highContrast of [false, true]) {
    await show(page, DAY, { highContrast, recorded: true, showDoneColumn: true });
    const { violations } = await new AxeBuilder({ page }).include('.schedule-board').analyze();
    expect(violations.filter(({ impact }) => /serious|critical/.test(impact ?? ''))).toEqual([]);
  }
});
