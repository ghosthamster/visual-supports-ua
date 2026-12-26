import type { Locator, Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { expect, test } from './fixtures';

const schedule = (count: number) => Array.from({ length: count }, (_, i) => `крок ${i + 1}`);

/** The settings of the open board, which are a dialog of their own on a small screen. */
const styleControls = (page: Page) => page.locator('app-board-style-controls').first();

test.describe('forced colours (Windows high contrast)', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  /** What the eye can tell two controls apart by. */
  const look = (control: Locator) =>
    control.evaluate((element) => {
      const { backgroundColor, color, borderColor, borderWidth } = getComputedStyle(element);
      return { backgroundColor, color, borderColor, borderWidth };
    });

  test('a chosen option looks different from the others', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await seedChildren(page, { boards: [{ id: 'one', title: 'Ранок', words: schedule(3) }] });
    const places: [string, () => Locator, () => Locator][] = [
      [
        '/board/one/edit',
        () => styleControls(page).getByRole('button', { name: 'Вертикальна' }),
        () => styleControls(page).getByRole('button', { name: 'Горизонтальна' }),
      ],
      [
        '/games',
        () => page.locator('.choice[aria-pressed="true"]').first(),
        () => page.locator('.choice[aria-pressed="false"]').first(),
      ],
      [
        '/timer',
        () => page.locator('.choice[aria-pressed="true"]').first(),
        () => page.locator('.choice[aria-pressed="false"]').first(),
      ],
      [
        '/templates',
        () => page.locator('.chip[aria-pressed="true"]').first(),
        () => page.locator('.chip[aria-pressed="false"]').first(),
      ],
      [
        '/symbols',
        () => page.locator('main button[aria-pressed="true"]').first(),
        () => page.locator('main button[aria-pressed="false"]').first(),
      ],
      [
        '/stories',
        () => page.locator('.nav-link[aria-current="page"]').first(),
        () => page.locator('.nav-link:not([aria-current])').first(),
      ],
    ];
    for (const [url, chosen, other] of places) {
      await page.goto(url);
      await expect(chosen(), url).toBeVisible();
      expect((await look(chosen())).backgroundColor, url).not.toBe(
        (await look(other())).backgroundColor,
      );
    }
  });

  test('a switch shows its state, and the colours to choose from stay colours', async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await seedChildren(page, { boards: [{ id: 'one', title: 'Ранок', words: schedule(3) }] });
    await page.goto('/board/one/edit');
    const toggle = styleControls(page).getByRole('switch', { name: /«Готово»/ });
    const off = await look(toggle);
    expect(off.borderWidth).not.toBe('0px');
    const thumb = toggle.locator('.toggle-thumb');
    expect((await look(thumb)).backgroundColor).not.toBe(off.backgroundColor);
    await toggle.click();
    await expect
      .poll(async () => (await look(toggle)).backgroundColor)
      .not.toBe(off.backgroundColor);
    expect((await look(thumb)).backgroundColor).not.toBe((await look(toggle)).backgroundColor);

    const swatches = styleControls(page).locator('.swatch-row .swatch');
    const colours = await swatches.evaluateAll((all) =>
      all.map((swatch) => getComputedStyle(swatch).backgroundColor),
    );
    expect(new Set(colours).size).toBe(colours.length);
  });
});

test.describe('focus stays when the pressed control goes', () => {
  test('board editor: «+» at ten steps and the last undo', async ({ page }) => {
    await seedChildren(page, { boards: [{ id: 'one', title: 'Ранок', words: schedule(8) }] });
    await page.goto('/board/one/edit');
    const more = styleControls(page).getByRole('button', { name: 'Збільшити кількість пунктів' });
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.stepper-value').first()).toHaveText('10');
    await expect(more).toBeDisabled();
    await expect(more).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.stepper-value').first()).toHaveText('10');

    const undo = page.getByRole('button', { name: 'Скасувати останню зміну' });
    await undo.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.stepper-value').first()).toHaveText('9');
    await expect(undo).toBeDisabled();
    await expect(undo).toBeFocused();
  });

  test('board editor: Ctrl+Z on a card that goes away', async ({ page }) => {
    await seedChildren(page, { boards: [{ id: 'one', title: 'Ранок', words: schedule(4) }] });
    await page.goto('/board/one/edit');
    const cards = page.locator('.canvas .card-action');
    await styleControls(page).getByRole('button', { name: 'Збільшити кількість пунктів' }).click();
    await expect(page.locator('.stepper-value').first()).toHaveText('6');
    await cards.last().focus();
    await page.keyboard.press('Control+z');
    await expect(page.locator('.stepper-value').first()).toHaveText('5');
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.localName))
      .not.toBe('body');
  });

  test('settings: the backup button while the file is made', async ({ page }) => {
    await page.goto('/settings');
    const save = page.getByRole('button', { name: 'Зберегти резервну копію' });
    await save.focus();
    const download = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    await download;
    await expect(page.locator('#backup ~ [role="status"]').first()).toBeVisible();
    await expect(save).toBeFocused();
  });

  test('child screen: «Прибрати» goes on to the next tile, at last to the heading', async ({
    page,
  }) => {
    await page.goto('/kid/setup');
    const removes = page.locator('.selected-item .remove');
    await page.getByRole('button', { name: 'Додати ігри' }).click();
    await page.getByRole('button', { name: /^Додати таймер/ }).click();
    await expect(removes).toHaveCount(2);
    await removes.first().focus();
    await page.keyboard.press('Enter');
    await expect(removes).toHaveCount(1);
    await expect(removes.first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(removes).toHaveCount(0);
    await expect(page.locator('#selected-heading')).toBeFocused();
  });

  test('child screen: «Додати таймер» keeps the focus and adds one timer', async ({ page }) => {
    await page.goto('/kid/setup');
    await page.getByRole('button', { name: /^Додати таймер/ }).focus();
    await page.keyboard.press('Enter');
    const added = page.getByRole('button', { name: /^Таймер .* додано$/ });
    await expect(added).toBeFocused();
    await expect(added).toBeDisabled();
    await page.keyboard.press('Enter');
    await expect(page.locator('.selected-item')).toHaveCount(1);
  });

  test('worksheets: a removed picture gives the focus to the next one', async ({ page }) => {
    await page.goto('/activities');
    const thumbs = page.locator('.thumb');
    await expect(thumbs.first()).toBeVisible();
    const count = await thumbs.count();
    const next = await thumbs.nth(1).getAttribute('aria-label');
    await thumbs.first().focus();
    await page.keyboard.press('Enter');
    await expect(thumbs).toHaveCount(count - 1);
    await expect(page.getByRole('button', { name: next!, exact: true })).toBeFocused();
    await thumbs.last().focus();
    await page.keyboard.press('Enter');
    await expect(thumbs).toHaveCount(count - 2);
    await expect(thumbs.last()).toBeFocused();
  });

  test('picture picker: an example word, and what was found is said once', async ({ page }) => {
    await page.goto('/symbols');
    await page.getByRole('button', { name: 'Додати символ' }).click();
    const picker = page.locator('dialog.picker');
    await expect(picker.locator('#picker-query')).toBeVisible();
    await picker.getByRole('button', { name: 'їсти' }).focus();
    await page.keyboard.press('Enter');
    await expect(picker.locator('app-symbol-tile').first()).toBeVisible();
    await expect(picker.locator('#picker-panel')).toBeFocused();
    const said = picker.locator('.found[role="status"]');
    const tiles = await picker.locator('app-symbol-tile').count();
    await expect(said).toHaveText(`Знайдено символів: ${tiles}`);
  });
});

/** What of the focused control lies under the header or the bar at the bottom. */
const covered = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    if (!active || active === document.body) return '';
    if (active.closest('header.app-header, .main-nav, dialog, .has-undo')) return '';
    const box = active.getBoundingClientRect();
    if (box.height > innerHeight / 2) return '';
    const name = active.getAttribute('aria-label') ?? active.textContent?.trim().slice(0, 40);
    for (const bar of document.querySelectorAll('header.app-header, .main-nav')) {
      if (!['sticky', 'fixed'].includes(getComputedStyle(bar).position)) continue;
      const over = bar.getBoundingClientRect();
      if (box.top < over.bottom - 1 && box.bottom > over.top + 1)
        return `${active.localName} ${name}`;
    }
    return '';
  });

test.describe('the header and the navigation do not cover the focused control', () => {
  for (const [url, width, height, text] of [
    ['/settings', 390, 844, 100],
    ['/stories', 1180, 820, 100],
    ['/settings', 390, 844, 200],
    ['/settings', 1180, 820, 200],
  ] as const) {
    test(`${url} at ${width} px, text ${text} %`, async ({ page }) => {
      test.slow();
      await page.setViewportSize({ width, height });
      await page.goto(url);
      await page.addStyleTag({ content: `html { font-size: ${text}% !important }` });
      await page.waitForLoadState('networkidle');
      const hidden = new Set<string>();
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let i = 0; i < 45; i++) {
          await page.keyboard.press(key);
          const name = await covered(page);
          if (name) hidden.add(`${key}: ${name}`);
        }
      }
      expect([...hidden]).toEqual([]);
    });
  }

  test('the focus on a control of the header leaves the page where it is', async ({ page }) => {
    for (const [width, height] of [
      [390, 844],
      [1024, 768],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('/settings');
      await expect(page.locator('#backup')).toBeVisible();
      // What is in view must stay: a panel that loads late above moves `scrollY` itself.
      const place = () =>
        page.locator('#backup').evaluate((heading) => heading.getBoundingClientRect().top);
      await page.evaluate(() => scrollTo({ top: 500, behavior: 'instant' }));
      const before = await place();
      await page.locator('.app-header .theme-trigger').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await expect(page.locator('.app-header .theme-trigger')).toBeFocused();
      expect(Math.abs((await place()) - before)).toBeLessThan(2);
    }
  });

  test('a jump to a part of the page stops right under the header', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    for (const jump of ['/settings#backup', '/about#about-data']) {
      const id = jump.split('#')[1];
      await page.goto('/');
      await page.goto(jump);
      const target = page.locator(`#${id}`);
      await expect(target).toBeVisible();
      const gap = () =>
        target.evaluate(
          (element) =>
            element.getBoundingClientRect().top -
            document.querySelector('.app-header')!.getBoundingClientRect().bottom,
        );
      await expect.poll(gap, { message: jump }).toBeGreaterThanOrEqual(0);
      expect(await gap(), jump).toBeLessThan(64);
    }
  });
});

test('board and story cards: each link says what it opens', async ({ page }) => {
  await seedChildren(page, {
    boards: [
      { id: 'one', title: 'Ранок', words: schedule(3) },
      { id: 'two', title: 'Вечір', words: schedule(3) },
    ],
  });
  for (const name of ['Відкрити дошку «Ранок»', 'Показати дошку «Ранок»', 'Друк дошки «Ранок»']) {
    const link = page.getByRole('link', { name, exact: true });
    await expect(link).toHaveCount(1);
    // Voice control: what is seen starts the name.
    expect(name.startsWith((await link.innerText()).trim())).toBe(true);
  }
  await page.goto('/stories');
  await page.getByRole('button', { name: '+ Нова історія' }).click();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto('/stories');
  const title = await page.locator('app-story-card h3').first().innerText();
  for (const start of ['Редагувати історію', 'Читати історію', 'Друк історії']) {
    await expect(page.getByRole('link', { name: `${start} «${title}»`, exact: true })).toHaveCount(
      1,
    );
  }
});

test('a schedule with the «Готово» column has one stop for each step', async ({ page }) => {
  await seedChildren(page, {
    pictures: { a: 'снідати', b: 'вмитися' },
    boards: [{ id: 'one', title: 'Ранок', symbols: ['a', 'b'] }],
  });
  await page.goto('/board/one/edit');
  await styleControls(page)
    .getByRole('switch', { name: /«Готово»/ })
    .click();
  // The link waits for the edit to be stored. «✓ Збережено» may still be the one from before the click.
  await page.getByRole('link', { name: /Показати дитині/ }).click();
  await page.waitForURL(/\/board\/one\/show/);
  const step = page.getByRole('button', { name: /снідати/ });
  await expect(step).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Готово/ })).toHaveCount(0);
  const slot = page.locator('.done-slot-btn').first();
  await expect(slot).toBeVisible();
  // A finger may still tick there.
  await expect(step).toHaveAttribute('aria-pressed', 'true');
  await slot.click();
  await expect(step).toHaveAttribute('aria-pressed', 'false');
  await step.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /вмитися/ })).toBeFocused();
});

test('the settings name the heading field of each step, and the print page has a heading', async ({
  page,
}) => {
  await seedChildren(page, { boards: [{ id: 'one', title: 'Ранок', words: schedule(3) }] });
  await page.goto('/board/one/edit');
  await expect(
    styleControls(page).getByRole('textbox', { name: /^Заголовок кроку 1\.?$/ }),
  ).toBeVisible();
  await page.goto('/board/one/print');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Друк дошки «Ранок»');
});

test('an address of nothing has a heading on the page of every kind of item', async ({ page }) => {
  for (const [path, heading] of [
    ['/board/none/edit', 'Не вдалося відкрити дошку'],
    ['/board/none/show', 'Не вдалося відкрити дошку'],
    ['/board/none/print', 'Не вдалося відкрити дошку'],
    ['/stories/none/edit', 'Не вдалося відкрити історію'],
    ['/stories/none/read', 'Не вдалося відкрити історію'],
    ['/stories/none/print', 'Не вдалося відкрити історію'],
    ['/stories/ready/none/read', 'Не вдалося відкрити історію'],
    ['/scales/none', 'Не вдалося відкрити шкалу'],
    ['/scales/none/show', 'Не вдалося відкрити шкалу'],
    ['/scales/none/print', 'Не вдалося відкрити шкалу'],
    ['/talk/none', 'Не вдалося відкрити дошку спілкування'],
    ['/talk/none/show', 'Не вдалося відкрити дошку спілкування'],
    ['/keyrings/none', 'Не вдалося відкрити набір'],
    ['/keyrings/none/show', 'Не вдалося відкрити набір'],
    ['/keyrings/none/print', 'Не вдалося відкрити набір'],
    ['/passports/none', 'Не вдалося відкрити паспорт'],
    ['/passports/none/view', 'Не вдалося відкрити паспорт'],
    ['/passports/none/print', 'Не вдалося відкрити паспорт'],
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }), path).toHaveText(heading);
  }
});
