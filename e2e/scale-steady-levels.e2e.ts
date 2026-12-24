import type { Page } from '@playwright/test';
import { SCALE_TEMPLATES } from '../src/app/features/scales/scale-templates';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';

/**
 * A child in distress must see every level at once and find it by its place: nothing scrolls on
 * usual screens, and a choice moves nothing.
 */

const VIEWPORTS = {
  'a phone': { width: 390, height: 844 },
  'a short phone': { width: 375, height: 667 },
  'a phone on its side': { width: 844, height: 390 },
  'an upright tablet': { width: 768, height: 1024 },
  'a tablet': { width: 1180, height: 820 },
};
const SMALL = { width: 320, height: 568 };

/** The longest texts the editor takes. */
const LONGEST = {
  label: 'Дуже сильне хвилювання та роздратування!',
  description:
    'Думки плутаються, серце калатає, хочеться сховатися або втекти, зосередитися на завданні зараз не виходить зовсім ніяк.',
  strategy:
    'Прошу дорослого про допомогу, переходжу в куточок спокою, надягаю навушники, повільно вдихаю й видихаю, доки тілу не стане легше, а тоді повертаюся до справ.',
};

async function createScale(page: Page, title: string): Promise<string> {
  await page.goto('/scales');
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  await expect(page.getByLabel('Назва шкали')).toHaveValue(title);
  return new URL(page.url()).pathname;
}

async function setLayout(page: Page, layout: 'vertical' | 'horizontal'): Promise<void> {
  await page
    .locator('select')
    .filter({ has: page.locator('[value="horizontal"]') })
    .selectOption(layout);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

async function openShow(page: Page, path: string) {
  await page.goto(`${path}/show`);
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  await expect(show.locator('.level-btn').first()).toBeVisible();
  await expect(show.locator('.level-pic')).toHaveCount(await show.locator('.level-btn').count());
  await page.evaluate(() => document.fonts.ready);
  return show;
}

const levels = (page: Page) => page.locator('.level-btn');

/** Everything that stands on the screen, with its place. */
const places = (page: Page) =>
  page.locator('.level-btn, .level-btn *, .chosen, h1').evaluateAll((all) =>
    all.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [element.classList[0] ?? element.localName, x, y, width, height].join(' ');
    }),
  );

/** What is wrong in the view now: text outside its box, a small target, one thing over another. */
const problems = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const inside = (child: Element, parent: Element, what: string) => {
      const a = child.getBoundingClientRect();
      const b = parent.getBoundingClientRect();
      if (!a.width) return;
      if (a.x < b.x - 1 || a.y < b.y - 1 || a.right > b.right + 1 || a.bottom > b.bottom + 1) {
        found.push(`${what}: ${child.textContent!.trim()}`);
      }
    };
    const buttons = [...document.querySelectorAll('.level-btn')];
    for (const button of buttons) {
      const { width, height } = button.getBoundingClientRect();
      if (width < 44 || height < 44) found.push(`small target ${width}×${height}`);
      for (const part of button.querySelectorAll(
        '.level-num, .level-pic, .level-label, .level-desc',
      )) {
        inside(part, button, 'outside its level');
        if (part.scrollWidth > part.clientWidth + 1) found.push(`too wide: ${part.textContent}`);
      }
      const parts = [...button.querySelectorAll('.level-num, .level-pic, .level-copy')];
      parts.slice(1).forEach((part, i) => {
        const a = parts[i].getBoundingClientRect();
        const b = part.getBoundingClientRect();
        if (b.x < a.right - 1 && b.y < a.bottom - 1) found.push('parts of a level overlap');
      });
    }
    const banner = document.querySelector('.selected-banner')!;
    const chosen = document.querySelector('.chosen')!;
    inside(banner, chosen, 'outside its place');
    for (const text of banner.querySelectorAll('strong, span, small')) {
      inside(text, chosen, 'outside its place');
    }
    const areas = [...buttons, chosen, document.querySelector('h1')!];
    areas.push(...document.querySelectorAll('.corner-btn'));
    areas.forEach((one, i) => {
      const a = one.getBoundingClientRect();
      for (const other of areas.slice(i + 1)) {
        const b = other.getBoundingClientRect();
        const apart = a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y;
        if (!apart) found.push(`${one.className || 'h1'} and ${other.className} overlap`);
      }
    });
    return found;
  });

/** How much of the view has to be scrolled to. */
const hidden = (page: Page) =>
  page.locator('.level-btn').evaluateAll((buttons) => {
    let area = buttons[0].parentElement;
    let scroll = 0;
    for (; area; area = area.parentElement) {
      scroll = Math.max(scroll, area.scrollHeight - area.clientHeight);
      if (area.matches('dialog')) break;
    }
    const below = Math.max(...buttons.map((b) => b.getBoundingClientRect().bottom)) - innerHeight;
    return Math.max(scroll, Math.round(below), 0);
  });

const words = (page: Page) =>
  brokenWords(
    page.locator('.level-label, .level-desc, .selected-banner strong, .selected-banner span'),
  );

for (const layout of ['vertical', 'horizontal'] as const) {
  for (const { title } of SCALE_TEMPLATES) {
    test(`${title}, ${layout}: all levels in view, and no choice moves them`, async ({ page }) => {
      const path = await createScale(page, title);
      await setLayout(page, layout);
      await openShow(page, path);
      const count = await levels(page).count();
      for (const [name, viewport] of Object.entries(VIEWPORTS)) {
        await page.setViewportSize(viewport);
        expect.soft(await hidden(page), `${name}: hidden px`).toBe(0);
        const start = await places(page);
        for (let i = 0; i < count; i++) {
          await levels(page).nth(i).press('Enter');
          await expect(levels(page).nth(i)).toHaveAttribute('aria-pressed', 'true');
          expect(await places(page), `${name}: level ${i + 1} chosen`).toEqual(start);
          expect.soft(await problems(page), `${name}: level ${i + 1} chosen`).toEqual([]);
          expect.soft(await words(page), name).toEqual([]);
        }
      }
    });
  }

  test(`the longest texts, ${layout}: nothing is cut, on a small phone and with large text too`, async ({
    page,
  }) => {
    test.slow();
    const path = await createScale(page, 'Мій голос');
    await setLayout(page, layout);
    for (const n of [1, 2, 3, 4, 5]) {
      await page.getByLabel(`Підпис рівня ${n}`, { exact: true }).fill(LONGEST.label);
      await page.getByLabel(new RegExp(`^Що можна зробити на рівні ${n} `)).fill(LONGEST.strategy);
      await page.getByLabel(new RegExp(`^Опис рівня ${n} `)).fill(LONGEST.description);
    }
    await page
      .getByLabel('Назва шкали')
      .fill('Наскільки сильне моє хвилювання перед уроком чи виступом зараз');
    await page.getByLabel('Назва шкали').blur();
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await openShow(page, path);
    for (const text of ['100%', '200%']) {
      await page.addStyleTag({ content: `html { font-size: ${text} !important }` });
      for (const viewport of [...Object.values(VIEWPORTS), SMALL]) {
        await page.setViewportSize(viewport);
        const where = `${viewport.width}×${viewport.height}, ${text}`;
        const start = await places(page);
        for (const n of [4, 0]) {
          await levels(page)
            .nth(n)
            .evaluate((button: HTMLElement) => button.click());
          await expect(levels(page).nth(n)).toHaveAttribute('aria-pressed', 'true');
          expect(await places(page), where).toEqual(start);
          expect.soft(await problems(page), where).toEqual([]);
          expect.soft(await words(page), where).toEqual([]);
        }
        // Whatever does not fit can be scrolled to.
        await page.locator('.body').evaluate((body) => body.scrollTo(0, body.scrollHeight));
        const end = await levels(page)
          .last()
          .evaluate((level) => level.getBoundingClientRect().bottom - innerHeight);
        expect.soft(end, where).toBeLessThanOrEqual(0);
        await page.locator('.body').evaluate((body) => body.scrollTo(0, 0));
        const wide = await page
          .locator('.show-stage')
          .evaluate((el) => el.scrollWidth - innerWidth);
        expect.soft(wide, where).toBeLessThanOrEqual(0);
      }
    }
  });
}

const LEVEL_TEXTS = ['label', 'description', 'strategy'] as const;

/** Writes a teacher's own texts into the levels: what a level does not name is left empty. */
async function writeLevels(
  page: Page,
  levels: readonly Partial<Record<(typeof LEVEL_TEXTS)[number], string>>[],
): Promise<void> {
  for (const [i, level] of levels.entries()) {
    const fields = {
      label: page.getByLabel(`Підпис рівня ${i + 1}`, { exact: true }),
      description: page.getByLabel(new RegExp(`^Опис рівня ${i + 1} `)),
      strategy: page.getByLabel(new RegExp(`^Що можна зробити на рівні ${i + 1} `)),
    };
    for (const text of LEVEL_TEXTS) await fields[text].fill(level[text] ?? '');
  }
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

/** A device that cannot say any word without a voice file. */
const withoutVoice = (page: Page) =>
  page.addInitScript(() =>
    Object.defineProperty(window, 'speechSynthesis', {
      value: Object.assign(new EventTarget(), {
        getVoices: () => [],
        cancel: () => undefined,
        speak: () => undefined,
      }),
    }),
  );

/** One long name among short ones, and one level with a lot to say. */
const UNEVEN = [
  { label: 'Добре' },
  {
    label: LONGEST.label,
    description: 'Думки плутаються, серце калатає',
    strategy: 'Прошу допомоги.',
  },
  { label: 'Погано', strategy: 'Дихаю' },
  { label: 'Так собі' },
  { label: 'Криза', description: 'Важко' },
];

test('one long name does not push the last level out of view', async ({ page }) => {
  const path = await createScale(page, 'Мій голос');
  await writeLevels(page, UNEVEN);
  await openShow(page, path);
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    await page.setViewportSize(viewport);
    expect.soft(await hidden(page), `${name}: hidden px`).toBe(0);
    expect.soft(await problems(page), name).toEqual([]);
  }
  // Too low for all five: the targets stay large.
  await page.setViewportSize({ width: 667, height: 330 });
  expect.soft(await problems(page), 'a low phone').toEqual([]);
});

test('on a low phone the text of the last level stays beside it', async ({ page }) => {
  const path = await createScale(page, 'Мій голос');
  await writeLevels(
    page,
    [1, 2, 3, 4, 5].map(() => ({ label: LONGEST.label })),
  );
  await page.setViewportSize({ width: 667, height: 330 });
  await openShow(page, path);
  expect(await hidden(page)).toBeGreaterThan(100);
  await levels(page).last().click();
  await expect(levels(page).last()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.selected-banner strong')).toBeInViewport({ ratio: 1 });
});

test('a note about silent words in capitals leaves the levels in place', async ({ page }) => {
  await withoutVoice(page);
  const path = await createScale(page, 'Як я себе почуваю');
  await writeLevels(page, [
    { label: 'ШУМ ЩЕ ШЕПОЧУ МОЖУ' },
    { label: 'ЖУЮ ШУМЛЮ ЮШКУ' },
    { label: 'ЩОЙНО ШВИДКО' },
  ]);
  await openShow(page, path);
  await expect(page.locator('.selected-banner').getByText(/^Без звуку: «ШУМ/)).toBeVisible();
  const start = new Map<string, string[]>();
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    await page.setViewportSize(viewport);
    start.set(name, await places(page));
  }
  await levels(page).first().press('Enter');
  await expect(page.locator('.selected-banner').getByText(/^Без звуку/)).toHaveCount(0);
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    await page.setViewportSize(viewport);
    expect(await places(page), name).toEqual(start.get(name));
  }
});

test.describe('touch', () => {
  test.use({ viewport: VIEWPORTS['a phone'], hasTouch: true });

  test('a tap at the place seen at the start chooses the level seen there', async ({ page }) => {
    await openShow(page, await createScale(page, 'Мій біль'));
    const boxes = await levels(page).evaluateAll((all) =>
      all.map((level) => level.getBoundingClientRect().toJSON()),
    );
    for (const i of [2, 3, 0, 4, 1]) {
      // Near the upper edge: a small shift would already give the neighbour.
      await page.touchscreen.tap(boxes[i].x + 30, boxes[i].y + 5);
      await expect(levels(page).nth(i)).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(
      page.getByRole('dialog').getByRole('status').filter({ hasText: 'Ледь відчутно' }),
    ).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
  });

  test('the note about silent words comes and goes without moving the levels', async ({ page }) => {
    await withoutVoice(page);
    const show = await openShow(page, await createScale(page, 'Мій голос'));
    const note = show.locator('.selected-banner').getByText(/^Без звуку/);
    await expect(note).toBeVisible();
    const start = await places(page);
    await show.getByRole('button', { name: 'Вимкнути озвучення' }).tap();
    await expect(note).toHaveCount(0);
    await expect(show.getByText('Вибери свій рівень').last()).toBeVisible();
    expect(await places(page)).toEqual(start);
  });

  test('the levels stay when the bars of the browser hide', async ({ page }) => {
    // Large enough for the levels to fill the height, and to grow with it.
    await page.setViewportSize(VIEWPORTS['an upright tablet']);
    await openShow(page, await createScale(page, 'Мій голос'));
    const start = await places(page);
    // Playwright has no such bars: when they hide, only the dialog (100dvh) becomes taller.
    await page.addStyleTag({ content: '.show-dialog { height: calc(100svh + 90px) !important }' });
    expect(await places(page)).toEqual(start);
  });
});
