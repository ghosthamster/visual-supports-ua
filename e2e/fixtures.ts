import { expect, test as base, type Page } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';

/** 48×48 blue dot on white: stands in for every ARASAAC pictogram. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAn0lEQVR4nO3YQRaAIAgEUI/TmTpdN619KRAJDb6Z59r5O4V2gqX9DbiHIC2rgLb9sJwMkJHiZr0AOSgOlhX0UWM36aApFDtLAU3XqCYJFKSRTXVAoRrB1AclaEamCqA0TdcED0rWPE0EEUQQQQQRtBoI7rVHBMH9GBFBcFNHgmlUWgoEN9sHmeS6gvuhWSZjS+Udo4PluHmVPXVcCNJyAZPQ3/GCCrUkAAAAAElFTkSuQmCC',
  'base64',
);

/** 64×64 black ring on white: stands in for the line-art (`color=false`) pictograms. */
export const LINE_PNG = (() => {
  const size = 64;
  const rows = Buffer.alloc(size * (size + 1), 255);
  for (let y = 0; y < size; y++) {
    rows[y * (size + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - 31.5, y - 31.5);
      if (d > 20 && d < 25) rows[y * (size + 1) + 1 + x] = 0;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth; colour type 0 (greyscale) stays 0
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
})();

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
    // Outline pictograms for colouring pages: /v1/pictograms/{id}?color=false&download=false
    if (url.searchParams.get('color') === 'false') {
      return route.fulfill({ body: LINE_PNG, contentType: 'image/png', headers: cors });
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
