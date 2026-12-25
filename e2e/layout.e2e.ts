import { expect, horizontalOverflow, test } from './fixtures';

const ROUTES = [
  '/',
  '/activities',
  '/talk',
  '/templates',
  '/games',
  '/sets',
  '/keyrings',
  '/sets/requests',
  '/stories',
  '/symbols',
  '/vocabulary',
  '/themes',
  '/timer',
  '/kid/setup',
  '/settings',
  '/about',
  '/start',
  '/templates/wash-hands',
  '/scales/ready/emotions',
  '/talk/ready/canteen',
  '/import',
];

const NAV_SWEEP_WIDTHS = [
  320, 330, 360, 375, 390, 639, 640, 779, 780, 781, 899, 900, 1023, 1024, 1180, 1280, 1400,
] as const;

// 320 is the narrowest phone width WCAG 1.4.10 (reflow) cares about.
for (const width of [320, 330, 360]) {
  test.describe(`${width}px wide`, () => {
    test.use({ viewport: { width, height: 700 } });

    for (const url of ROUTES) {
      test(`${url} does not scroll sideways`, async ({ page }) => {
        await page.goto(url);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await page.evaluate(() => window.innerWidth)).toBe(width);
        expect(await horizontalOverflow(page)).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      });
    }

    test('header: theme button and bottom nav stay inside the viewport', async ({ page }) => {
      await page.goto('/');
      const nav = await page.getByRole('navigation', { name: 'Основна навігація' }).boundingBox();
      const theme = await page.getByRole('button', { name: /^Тема/ }).boundingBox();
      for (const box of [nav, theme]) {
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      }
      // Every primary nav tab (links + «Більше» button) is fully visible and not clipped.
      const items = page.locator('.main-nav > a.nav-link, .main-nav > button.nav-more-trigger');
      await expect(items).toHaveCount(5);
      for (const item of await items.all()) {
        const clipped = await item.evaluate((el) =>
          [...el.querySelectorAll('span')].some(
            (span) => span.offsetParent !== null && span.scrollWidth > span.clientWidth + 1,
          ),
        );
        expect(clipped, await item.innerText()).toBe(false);
      }
    });
  });
}

for (const theme of ['day', 'contrast'] as const) {
  test(`navigation sweep 320–1400px stays single-row with no overflow or clipping (${theme} theme)`, async ({
    page,
  }) => {
    await page.addInitScript((t) => {
      localStorage.setItem('vs-ua-theme', t);
    }, theme);
    await page.goto('/stories');
    await expect(page.getByRole('heading', { level: 1, name: 'Соціальні історії' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.evaluate(() => document.fonts.ready);

    await expect(page.locator('.main-nav > :is(a, button) .nav-label')).toHaveText([
      'Дошки',
      'Історії',
      'Завдання',
      'Спілкування',
      'Більше',
    ]);
    const headerHeights: number[] = [];

    for (const width of NAV_SWEEP_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => horizontalOverflow(page), { message: `${theme}@${width}` }).toBe(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `scrollWidth at ${width}px`,
      ).toBe(width);

      const headerBox = await page.locator('header.app-header').boundingBox();
      expect(headerBox, `header box at ${width}px`).not.toBeNull();
      // Single-row header: 56px touch target + vertical padding + border (<= 84px).
      expect(headerBox!.height, `header height at ${width}px`).toBeLessThanOrEqual(84);
      headerHeights.push(Math.round(headerBox!.height));

      const brand = await page.locator('.brand').boundingBox();
      const nav = await page.getByRole('navigation', { name: 'Основна навігація' }).boundingBox();
      const themeBtn = await page.getByRole('button', { name: /^Тема/ }).boundingBox();
      for (const box of [brand, nav, themeBtn]) {
        expect(box, `header element at ${width}px`).not.toBeNull();
        expect(box!.x, `x>=0 at ${width}px`).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, `right<=width at ${width}px`).toBeLessThanOrEqual(width + 0.5);
      }

      // Check that no visible nav item or brand text wraps onto multiple lines or clips horizontally.
      const navReport = await page.evaluate(() => {
        const items = Array.from(
          document.querySelectorAll<HTMLElement>(
            '.main-nav > a.nav-link, .main-nav > button.nav-more-trigger',
          ),
        );
        const clippedItems = items
          .filter((el) => {
            const label = el.querySelector<HTMLElement>('.nav-label');
            if (!label) return true;
            const text = label.getBoundingClientRect();
            const tab = el.getBoundingClientRect();
            return (
              parseFloat(getComputedStyle(label).fontSize) < 12 ||
              tab.left < 0 ||
              tab.right > innerWidth ||
              tab.width < 44 ||
              tab.height < 44 ||
              text.width === 0 ||
              text.left < tab.left ||
              text.right > tab.right ||
              label.scrollWidth > label.clientWidth + 1 ||
              el.scrollWidth > el.clientWidth + 1
            );
          })
          .map((el) => el.textContent?.trim());
        const wrappedItems = items
          .filter((el) => {
            const label = el.querySelector<HTMLElement>('.nav-label');
            if (!label) return false;
            const range = document.createRange();
            range.selectNodeContents(label);
            return range.getClientRects().length > 1;
          })
          .map((el) => el.textContent?.trim());
        const brandText = document.querySelector<HTMLElement>('.brand-text');
        const brandStyle = brandText ? getComputedStyle(brandText) : null;
        const brandVisible =
          !!brandText &&
          !!brandStyle &&
          brandStyle.position !== 'absolute' &&
          brandText.getBoundingClientRect().width > 2;
        const brandClipped = brandVisible && brandText.scrollWidth > brandText.clientWidth + 1;
        return { clippedItems, wrappedItems, brandClipped };
      });

      expect(navReport.clippedItems, `clipped nav items at ${width}px`).toEqual([]);
      expect(navReport.wrappedItems, `wrapped nav items at ${width}px`).toEqual([]);
      expect(navReport.brandClipped, `brand clipped at ${width}px`).toBe(false);
    }

    // Header height stays stable (within 2px) across the entire 320–1400px range.
    expect(Math.max(...headerHeights) - Math.min(...headerHeights)).toBeLessThanOrEqual(2);
  });
}

test('«Більше» menu opens, stays in viewport on desktop and phone, manages focus, and marks active routes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/');

  const moreBtn = page.getByRole('button', { name: 'Більше' });
  await expect(moreBtn).toHaveAttribute('aria-expanded', 'false');
  await moreBtn.click();
  await expect(moreBtn).toHaveAttribute('aria-expanded', 'true');

  const popover = page.locator('#more-nav-popover');
  await expect(popover).toBeVisible();
  for (const label of [
    'Дитячий екран',
    'Ігри на екрані',
    'Таймер',
    'Шкали емоцій',
    'Картки на брелок',
    'Паспорт дитини',
    'Числові фігури',
    'Читання по складах',
    'Папір для письма',
    'Набори карток',
    'Символи',
    'Налаштування',
    'Про проєкт',
  ]) {
    await expect(popover.getByRole('link', { name: label })).toBeVisible();
  }

  // Escape closes and returns focus to the «Більше» button.
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(moreBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(moreBtn).toBeFocused();

  // Clicking a link inside «Більше» navigates, closes the menu, and marks «Більше» active.
  await moreBtn.click();
  await popover.getByRole('link', { name: 'Набори карток' }).click();
  await page.waitForURL('**/sets');
  await expect(popover).toBeHidden();
  await expect(moreBtn).toHaveClass(/\bactive\b/);

  // On phone (<640px), «Більше» opens a sheet above the bottom bar without horizontal overflow.
  await page.setViewportSize({ width: 360, height: 700 });
  await moreBtn.click();
  await expect(popover).toBeVisible();
  const sheetBox = await popover.boundingBox();
  const navBox = await page.getByRole('navigation', { name: 'Основна навігація' }).boundingBox();
  expect(sheetBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  expect(sheetBox!.x).toBeGreaterThanOrEqual(0);
  expect(sheetBox!.x + sheetBox!.width).toBeLessThanOrEqual(360);
  expect(sheetBox!.y + sheetBox!.height).toBeLessThanOrEqual(navBox!.y);
  expect(await horizontalOverflow(page)).toBe(0);

  // Clicking outside closes the sheet. With ten links it covers most of a short phone screen,
  // so click the empty corner of the top bar.
  await page.mouse.click(4, 4);
  await expect(popover).toBeHidden();
});

for (const width of [320, 390]) {
  test(`«Більше» sheet at ${width}px keeps 56 px touch targets and scrolls inside the screen`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Більше' }).click();
    const popover = page.locator('#more-nav-popover');
    await expect(popover).toBeVisible();

    const links = popover.getByRole('link');
    const count = await links.count();
    expect(count).toBeGreaterThanOrEqual(10);
    for (let i = 0; i < count; i++) {
      const box = (await links.nth(i).boundingBox())!;
      expect(box.height, `link ${i}`).toBeGreaterThanOrEqual(56);
    }

    // The sheet stays between the top of the screen and the bottom bar, and scrolls when it must.
    const nav = (await page.getByRole('navigation', { name: 'Основна навігація' }).boundingBox())!;
    const sheet = (await popover.boundingBox())!;
    expect(sheet.y).toBeGreaterThanOrEqual(0);
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(nav.y);
    expect(sheet.x).toBeGreaterThanOrEqual(0);
    expect(sheet.x + sheet.width).toBeLessThanOrEqual(width);
    expect(await horizontalOverflow(page)).toBe(0);
    const scrolls = await popover.evaluate((el) => el.scrollHeight > el.clientHeight);
    if (scrolls)
      expect(await popover.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');

    // The last link is reachable and ends up fully inside the sheet.
    const last = links.last();
    await last.scrollIntoViewIfNeeded();
    const lastBox = (await last.boundingBox())!;
    const sheetNow = (await popover.boundingBox())!;
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(sheetNow.y + sheetNow.height);
  });
}

test('text at 200 %: the header keeps its links apart and inside the page', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/');
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  const items = page.locator(
    '.app-header :is(.brand, .nav-link, .nav-more-trigger, .theme-trigger)',
  );
  for (const width of [320, 390, 640, 768, 900, 1023, 1024, 1180, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const at = `${width}px`;
    await expect.poll(() => horizontalOverflow(page), { message: at }).toBe(0);
    const boxes = await items.evaluateAll((all) =>
      all.map((item) => {
        const { left, right, top, bottom, height } = item.getBoundingClientRect();
        return { left, right, top, bottom, height, cut: item.scrollWidth > item.clientWidth + 1 };
      }),
    );
    expect(boxes).toHaveLength(7);
    boxes.forEach((box, i) => {
      expect(box.left, at).toBeGreaterThanOrEqual(0);
      expect(box.right, at).toBeLessThanOrEqual(width);
      expect(box.height, at).toBeGreaterThanOrEqual(44);
      expect(box.cut && width >= 640, `${at}: item ${i + 1} is cut`).toBe(false);
      for (const other of boxes.slice(0, i)) {
        const apart =
          box.left >= other.right - 1 ||
          box.right <= other.left + 1 ||
          box.top >= other.bottom - 1 ||
          box.bottom <= other.top + 1;
        expect(apart, `${at}: item ${i + 1} covers another`).toBe(true);
      }
    });
    if (width < 640) continue;
    // «Більше» opens inside the page, wherever its button stands.
    await page.getByRole('button', { name: 'Більше' }).click();
    const menu = (await page.locator('#more-nav-popover').boundingBox())!;
    expect(menu.x, at).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width, at).toBeLessThanOrEqual(width);
    expect(menu.y + menu.height, at).toBeLessThanOrEqual(800);
    await page.keyboard.press('Escape');
    // A header of more than one row must not follow the page: it would cover half of it.
    await page.evaluate(() => scrollTo(0, 600));
    const covered = await page.locator('.app-header').evaluate((el) => {
      const { bottom } = el.getBoundingClientRect();
      return Math.max(0, bottom);
    });
    expect(covered, at).toBeLessThan(200);
    await page.evaluate(() => scrollTo(0, 0));
  }
});

test('text at 200 %: «Більше» ends inside the page from its first moment at a new width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/');
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  const more = page.getByRole('button', { name: 'Більше' });
  await more.click();
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  // The header has one row now, but the menu opens with its last place until the next render.
  await page.setViewportSize({ width: 1180, height: 800 });
  const bottom = await more.evaluate((button: HTMLElement) => {
    button.click();
    return document.querySelector('#more-nav-popover')!.getBoundingClientRect().bottom;
  });
  expect(bottom).toBeGreaterThan(400);
  expect(bottom).toBeLessThanOrEqual(800);
});
