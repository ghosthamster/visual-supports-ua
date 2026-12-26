// Run with npm run test:sw, or point this at two existing production browser directories.
// Keep one origin and one tab throughout. An offline reload must render B from the worker,
// even if Cloudflare has already removed every file from A.
import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { DEFAULT_OUTPUT_DIR } from './preload-chunks.mjs';

const [buildA = 'dist/sw-before/browser', buildB = DEFAULT_OUTPUT_DIR] = process.argv.slice(2);
let current = buildA;
/** While set, one of the app's files does not arrive: a slow network during the first visit. */
let held;
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  // Workers static assets redirects /index.html to / and serves the SPA for /about.
  if (pathname === '/index.html') return res.writeHead(307, { Location: '/' }).end();
  if (held?.file === pathname) await held.released;
  const file = ['/', '/about', '/shelter'].includes(pathname) ? 'index.html' : pathname;
  try {
    const body = await readFile(join(current, file));
    res
      .writeHead(200, {
        'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      })
      .end(body);
  } catch {
    res.writeHead(404).end();
  }
});

async function checkBuild(origin, version) {
  const manifest = await (await fetch(origin + '/ngsw.json')).json();
  assert.equal(manifest.index, '/index.html');
  const html = Buffer.from(await (await fetch(origin + manifest.index)).arrayBuffer());
  const digest = hash('sha1', html);
  assert.equal(digest, manifest.hashTable[manifest.index], version + ' index hash mismatch');
  if (version === 'B') assert.ok(html.includes('data-preload-chunks'), 'missing preload script');
  console.log(version + ' served index matches ngsw.json: ' + digest);
  return digest;
}

async function checkPage(page, response, digest) {
  assert.ok(response.fromServiceWorker(), 'navigation bypassed the worker');
  assert.equal(hash('sha1', await response.body()), digest);
  await expect(page.getByRole('heading', { name: 'Про проєкт', level: 1 })).toBeVisible();
  await expect(page.locator('.boot')).toHaveCount(0);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
    'href',
    'https://visualhelp.party/about',
  );
}

/**
 * The shelter page must not promise that the app works offline while the worker still stores it.
 * One file that the page itself does not use is held back; once it arrives, the promise must be true.
 *
 * On plain localhost Angular's worker stores everything before it answers its first request. On
 * another host, a subdomain included, it answers first and stores later, as on the live site.
 */
async function checkSlowInstall(origin) {
  const { assetGroups } = await (await fetch(origin + '/ngsw.json')).json();
  let release;
  held = {
    file: assetGroups.flatMap(({ urls }) => urls).find((url) => /^\/icons\/.*512/.test(url)),
    released: new Promise((resolve) => (release = resolve)),
  };
  const site = 'http://site.localhost:' + new URL(origin).port;
  const context = await browser.newContext();
  try {
    await context.route(/^https:\/\/(?:api|static)\.arasaac\.org\//, (route) =>
      route.fulfill({
        path: 'public/icons/icon-192.png',
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
    const page = await context.newPage();
    await page.goto(site + '/shelter');
    await page.getByRole('button', { name: 'Створити набір' }).click();
    const readiness = page.getByTestId('readiness');
    await expect(readiness).toContainText('Ще зберігаємо сам застосунок', { timeout: 45_000 });
    // The worker is in control long before everything is stored.
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.waitForTimeout(3000);
    await expect(readiness).toContainText('Ще зберігаємо сам застосунок');
    release();
    await expect(readiness).toHaveText(/^\s*Готово до роботи без інтернету\s*$/, {
      timeout: 45_000,
    });
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('link', { name: /^Шкала / })).toBeVisible();
    await expect(readiness).toHaveText(/^\s*Готово до роботи без інтернету\s*$/);
    console.log('The shelter page waited for the app itself, then opened offline.');

    // The pictures of the calming scales come with the app, though this visitor never opened one.
    const pictograms = assetGroups
      .flatMap(({ urls }) => urls)
      .filter((url) => /pictograms/.test(url));
    assert.ok(pictograms.length > 0, 'no pictograms in ngsw.json');
    const missing = await page.evaluate(
      (urls) =>
        Promise.all(
          urls.map((url) =>
            fetch(url).then(
              (response) => (response.ok ? '' : url),
              () => url,
            ),
          ),
        ),
      pictograms,
    );
    assert.deepEqual(missing.filter(Boolean), []);
    console.log(
      pictograms.length + ' pictures of the ready scales and of the shelter opened offline.',
    );
  } finally {
    release();
    held = undefined;
    await context.close();
  }
}

/**
 * The worst day: the site was opened once, on another page, and the shelter set is made in the
 * shelter, without a network. Every picture must be there, also with a skin and hair of the
 * settings, whose own pictures were never downloaded.
 */
async function checkSetMadeOffline(origin) {
  const { assetGroups } = await (await fetch(origin + '/ngsw.json')).json();
  const files = assetGroups
    .filter(({ installMode }) => installMode === 'prefetch')
    .flatMap(({ urls }) => urls);
  const site = 'http://offline.localhost:' + new URL(origin).port;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto(site + '/about');
    await expect
      .poll(
        () =>
          page.evaluate(
            async (urls) =>
              (await Promise.all(urls.map((url) => caches.match(url)))).filter((hit) => !hit)
                .length,
            files,
          ),
        { timeout: 45_000 },
      )
      .toBe(0);
    await context.setOffline(true);

    const pictures = async (name, count) => {
      const read = () =>
        page
          .locator('dialog[open] img, .reader-stage img')
          .evaluateAll((images) => images.map((image) => image.complete && image.naturalWidth > 0));
      await expect
        .poll(async () => (await read()).filter(Boolean).length, { message: name })
        .toBeGreaterThanOrEqual(count);
      assert.ok(!(await read()).includes(false), name + ': a picture did not load');
      if (process.env.SHOTS)
        await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
    };

    await page.goto(site + '/shelter');
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'first.png') });
    await page.getByRole('button', { name: 'Створити набір' }).click();
    // Only the voice files are missing: the pictures ship with the app.
    await expect(page.getByTestId('readiness')).toContainText('Картинки є. Бракує записів голосу');
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'hub.png') });
    for (const [name, count] of [
      ['Розклад', 6],
      ['Дошка спілкування', 16],
      ['Шкала', 5],
      ['Історія 1', 1],
    ]) {
      await page.getByRole('link', { name: new RegExp(`^${name} `) }).click();
      await pictures(name, count);
      await page.goto(site + '/shelter');
    }

    for (const look of ['usual', 'chosen']) {
      if (look === 'chosen') {
        await page.goto(site + '/settings');
        await page.locator('select[name=skin]').selectOption({ index: 2 });
        await page.locator('select[name=hair]').selectOption({ index: 2 });
        await page.getByRole('button', { name: 'Зберегти налаштування' }).click();
        await expect(page.getByText('Налаштування збережено.')).toBeVisible();
      }
      await page.goto(site + '/templates/shelter/show');
      await pictures(`ready-board-${look}`, 6);
      await page.goto(site + '/stories/ready/air-raid/read');
      await pictures(`ready-story-${look}`, 1);
    }
    console.log('The shelter set was made offline, with all its pictures.');
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch();
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const a = await checkBuild(origin, 'A');
  await checkSlowInstall(origin);
  await checkSetMadeOffline(origin);
  const page = await browser.newPage();
  await page.context().route(/^https:\/\/(?:api|static)\.arasaac\.org\//, (route) =>
    route.fulfill({
      path: 'public/icons/icon-192.png',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.startsWith('blob:')) {
        this.addEventListener('timeupdate', () => {
          if (this.currentTime > 0) document.documentElement.dataset.heardClip = 'true';
        });
      }
      return play.call(this);
    };
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(origin + '/about');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // A controlled navigation assigns this tab to A before checking for B.
  await checkPage(page, await page.reload(), a);

  // Prepare under A. Leave its lazy audio cache in place when checking for the update.
  const ready = 'Готово до роботи без інтернету';
  await page.goto(origin + '/shelter');
  await page.getByRole('button', { name: 'Створити набір' }).click();
  await expect(page.getByTestId('readiness')).toHaveText(ready, { timeout: 45_000 });
  const oldAudioCaches = await page.evaluate(async () => {
    // Also give A a cached manifest, as it would have after a Settings voice download.
    const manifest = await fetch('/audio/manifest.json');
    await manifest.json();
    return (await caches.keys()).filter((name) => name.endsWith(':assets:audio:cache'));
  });
  assert.ok(oldAudioCaches.length > 0, 'A did not create a lazy audio cache');
  await page.goto(origin + '/about');

  current = buildB;
  const b = await checkBuild(origin, 'B');
  assert.notEqual(a, b, 'the builds must have different HTML');
  // Exercise AppUpdateService's reconnect check after the 15 minute cooldown.
  await page.clock.setFixedTime(new Date(Date.now() + 16 * 60_000));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const update = page.getByRole('button', { name: 'Оновити', exact: true });
  await expect(update).toBeVisible({ timeout: 30_000 });
  await page.context().setOffline(true);
  const navigation = page.waitForEvent('response', (r) => r.request().isNavigationRequest());
  await update.click();
  await checkPage(page, await navigation, b);
  const data = await page.locator('script[type="application/ld+json"]').textContent();
  assert.equal(JSON.parse(data)['@type'], 'WebApplication');
  console.log('A offered the update and the worker rendered B offline.');

  // Simulate B losing any audio entries copied during the update. Leave the old cache
  // alone: the new tab's readiness and playback must be independent of both caches.
  await page.evaluate(async (oldNames) => {
    const currentNames = (await caches.keys()).filter(
      (name) => name.endsWith(':assets:audio:cache') && !oldNames.includes(name),
    );
    if (!currentNames.length) throw new Error('No audio cache for B');
    for (const name of currentNames) {
      const cache = await caches.open(name);
      await Promise.all((await cache.keys()).map((entry) => cache.delete(entry)));
    }
  }, oldAudioCaches);
  await page.goto(origin + '/shelter');
  await expect(page.getByTestId('readiness')).toHaveText(ready);
  const audioRequests = [];
  page.on('request', (request) => {
    if (/\/audio\/uk\/.+\.mp3$/.test(request.url())) audioRequests.push(request.url());
  });
  await page.getByRole('link', { name: /^Дошка спілкування / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'допоможи', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-heard-clip', 'true');
  assert.deepEqual(audioRequests, []);
  console.log('B reported ready and played a shelter clip from IndexedDB offline.');

  // Conversely, a leftover audio cache must never make missing IndexedDB clips look stored.
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('voiceClips', 'readwrite');
          tx.objectStore('voiceClips').clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error);
          };
        };
      }),
  );
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('readiness')).toHaveText(
    /^\s*Картинки є\. Бракує записів голосу \([1-9]\d*\)/,
  );
  assert.deepEqual(errors, []);
  console.log('B reported missing clips even though A had cached copies.');
} finally {
  server.close();
  await browser.close();
}
