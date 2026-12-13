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
  const file = pathname === '/' || pathname === '/about' ? 'index.html' : pathname;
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

const browser = await chromium.launch();
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const a = await checkBuild(origin, 'A');
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(origin + '/about');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // A controlled navigation assigns this tab to A before checking for B.
  await checkPage(page, await page.reload(), a);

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
  assert.deepEqual(errors, []);
  console.log('A offered the update and the worker rendered B offline.');
} finally {
  server.close();
  await browser.close();
}
