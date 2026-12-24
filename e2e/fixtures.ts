import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

/** 48×48 blue dot on white: stands in for every ARASAAC pictogram. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAn0lEQVR4nO3YQRaAIAgEUI/TmTpdN619KRAJDb6Z59r5O4V2gqX9DbiHIC2rgLb9sJwMkJHiZr0AOSgOlhX0UWM36aApFDtLAU3XqCYJFKSRTXVAoRrB1AclaEamCqA0TdcED0rWPE0EEUQQQQQRtBoI7rVHBMH9GBFBcFNHgmlUWgoEN9sHmeS6gvuhWSZjS+Udo4PluHmVPXVcCNJyAZPQ3/GCCrUkAAAAAElFTkSuQmCC',
  'base64',
);

export function encodePng(
  size: number,
  colorType: 0 | 2,
  pixel: (x: number, y: number) => number[],
) {
  const channels = colorType === 2 ? 3 : 1;
  const stride = size * channels + 1;
  const rows = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    rows[y * stride] = 0;
    for (let x = 0; x < size; x++) {
      pixel(x, y).forEach((value, c) => (rows[y * stride + 1 + x * channels + c] = value));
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
  header[8] = 8; // bit depth
  header[9] = colorType;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 64×64 black ring on white: stands in for the line-art (`color=false`) pictograms. */
export const LINE_PNG = encodePng(64, 0, (x, y) => {
  const d = Math.hypot(x - 31.5, y - 31.5);
  return [d > 20 && d < 25 ? 0 : 255];
});

/**
 * 256×256 crisp colour picture like a real pictogram: an orange disc with a black outline and a
 * dark blue square, on white. Turned black and white it would print as black shapes.
 */
export const COLOUR_PNG = encodePng(256, 2, (x, y) => {
  const d = Math.hypot(x - 90, y - 110);
  if (d > 62 && d < 72) return [0, 0, 0];
  if (d <= 62) return [255, 140, 0];
  if (x > 150 && x < 230 && y > 140 && y < 220) return [20, 40, 160];
  return [255, 255, 255];
});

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
  // A WebKit test context is a private window, where Safari stores no pictures or recordings. Use a
  // profile on disk, as on a teacher's iPad.
  context: async (
    {
      browserName,
      context,
      playwright,
      contextOptions,
      baseURL,
      locale,
      viewport,
      userAgent,
      deviceScaleFactor,
      hasTouch,
      isMobile,
    },
    use,
  ) => {
    if (browserName !== 'webkit') return use(context);
    // Not `outputPath`: it holds the test title, and WebKit accepts only ASCII there.
    const folder = await mkdtemp(join(tmpdir(), 'webkit-profile-'));
    // As options of the test, not of the project, so that `test.use` counts too.
    const profile = await playwright.webkit.launchPersistentContext(folder, {
      ...contextOptions,
      baseURL,
      locale,
      viewport,
      userAgent,
      deviceScaleFactor,
      hasTouch,
      isMobile,
    });
    await use(profile);
    await profile.close();
    await rm(folder, { recursive: true, force: true });
  },
  arasaac: [
    async ({ page }, use) => {
      const leaked: string[] = [];
      // Registered first, so the specific mocks below take precedence over it.
      await page.route(
        // WebKit also routes local media blobs. Their hostname is empty.
        (url) =>
          url.hostname !== 'localhost' &&
          !(url.protocol === 'blob:' && url.origin === new URL(page.url()).origin),
        (route) => {
          leaked.push(route.request().url());
          return route.abort();
        },
      );
      await mockArasaac(page);
      // Without the voice manifest every word is read by the (mocked) Web Speech voice. The audio
      // tests register their own route, which takes precedence over this one.
      await page.route('**/audio/manifest.json', (route) => route.fulfill({ status: 404 }));
      await use();
      expect(leaked, 'unmocked external requests').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The settings of an open communication board: on a small screen they are folded. */
export async function openTalkSettings(page: Page): Promise<void> {
  const title = page.getByLabel('Назва дошки');
  await expect(title).toBeAttached();
  if (await title.isHidden()) await page.locator('.settings summary').click();
  await expect(title).toBeVisible();
}

/** True when the page scrolls sideways. */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/**
 * Printed labels that lost something: a word broken over two lines, or a line outside its box.
 * Returns each with what is wrong, so a failure names them.
 */
export async function damagedLabels(page: Page, selector: string): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready);
  return page.locator(selector).evaluateAll((labels) =>
    labels.flatMap((label) => {
      const node = label.firstChild as Text;
      const range = document.createRange();
      const broken = [...node.data.matchAll(/\S+/g)].some((word) => {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
        return new Set(rects.map((rect) => Math.round(rect.top))).size !== 1;
      });
      // An inline label has no box of its own: measure the cell it stands in.
      const box = getComputedStyle(label).display === 'inline' ? label.parentElement! : label;
      // Tight line heights let the font's own box stick out a little; a cut line is far more.
      const spare = parseFloat(getComputedStyle(label).fontSize) / 3;
      const problems = [
        broken && 'broken word',
        box.scrollHeight > box.clientHeight + spare &&
          `height ${box.scrollHeight} > ${box.clientHeight}`,
        box.scrollWidth > box.clientWidth + 1 && `width ${box.scrollWidth} > ${box.clientWidth}`,
      ].filter(Boolean);
      return problems.length ? [`${node.data}: ${problems.join(', ')}`] : [];
    }),
  );
}

/** The words under `target` that are split between two lines (a hyphen or space may end a line). */
export async function brokenWords(target: Locator): Promise<string[]> {
  return target.evaluateAll((roots) => {
    const broken: string[] = [];
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const match of (node.textContent ?? '').matchAll(/[\p{L}\p{N}'’ʼ]+/gu)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
          if (lines.size > 1) broken.push(match[0]);
        }
      }
    }
    return broken;
  });
}

/** Checks that all of `target` is inside the viewport. */
export async function expectInsideViewport(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeInViewport({ ratio: 1 });
  const box = (await target.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}
