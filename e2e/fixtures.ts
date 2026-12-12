import { expect, test as base, type Page } from '@playwright/test';

/** 48×48 blue dot on white: stands in for every ARASAAC pictogram. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAn0lEQVR4nO3YQRaAIAgEUI/TmTpdN619KRAJDb6Z59r5O4V2gqX9DbiHIC2rgLb9sJwMkJHiZr0AOSgOlhX0UWM36aApFDtLAU3XqCYJFKSRTXVAoRrB1AclaEamCqA0TdcED0rWPE0EEUQQQQQRtBoI7rVHBMH9GBFBcFNHgmlUWgoEN9sHmeS6gvuhWSZjS+Udo4PluHmVPXVcCNJyAZPQ3/GCCrUkAAAAAElFTkSuQmCC',
  'base64',
);

const cors = { 'access-control-allow-origin': '*' };

/** Fixture search hits: the words the tests type, plus one generic fallback. */
const SEARCH_HITS = [
  { _id: 6061, keywords: [{ keyword: 'пити' }, { keyword: 'drink' }] },
  { _id: 2277, keywords: [{ keyword: 'їсти' }, { keyword: 'eat' }] },
];

/**
 * Replaces ARASAAC (search API, pictogram images) with fixtures, so e2e runs offline and
 * never depends on the real service. Any other external request fails the test.
 */
export async function mockArasaac(page: Page): Promise<void> {
  await page.route('https://api.arasaac.org/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/search/')) {
      return route.fulfill({ json: SEARCH_HITS, headers: cors });
    }
    return route.fulfill({ body: PNG, contentType: 'image/png', headers: cors });
  });
  await page.route('https://static.arasaac.org/**', (route) =>
    route.fulfill({ body: PNG, contentType: 'image/png', headers: cors }),
  );
}

export const test = base.extend<{ arasaac: void }>({
  arasaac: [
    async ({ page }, use) => {
      const leaked: string[] = [];
      // Registered first, so the specific mocks below take precedence over it.
      await page.route(
        (url) => url.hostname !== 'localhost',
        (route) => {
          leaked.push(route.request().url());
          return route.abort();
        },
      );
      await mockArasaac(page);
      await use();
      expect(leaked, 'unmocked external requests').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** True when the page scrolls sideways. */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}
