import { expect, horizontalOverflow, test } from './fixtures';

const ROUTES = [
  '/',
  '/activities',
  '/sets',
  '/sets/requests',
  '/stories',
  '/symbols',
  '/vocabulary',
  '/themes',
  '/timer',
  '/settings',
  '/import',
];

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
      // Every nav label is fully visible (not clipped by its tab).
      const links = page.getByRole('navigation', { name: 'Основна навігація' }).getByRole('link');
      for (const link of await links.all()) {
        const clipped = await link.evaluate((el) =>
          [...el.querySelectorAll('span')].some(
            (span) => span.offsetParent !== null && span.scrollWidth > span.clientWidth,
          ),
        );
        expect(clipped, await link.innerText()).toBe(false);
      }
    });
  });
}
