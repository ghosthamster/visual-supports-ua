// Guards the public SEO files: every URL in the sitemap is a real route, robots.txt points at the
// sitemap, and the social preview image is the 1200×630 PNG the meta tags promise.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file) => readFileSync(file, 'utf8');
const html = read('src/index.html');
const routes = read('src/app/app.routes.ts');
const urls = [...read('public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

test('sitemap lists only real top-level routes, once each', () => {
  assert.ok(urls.length > 5);
  assert.equal(new Set(urls).size, urls.length);
  for (const url of urls) {
    assert.ok(url.startsWith('https://visualhelp.party/'), url);
    const section = url.slice('https://visualhelp.party/'.length);
    if (section) assert.match(routes, new RegExp(`path: '${section}'`), `${section} is not a route`);
  }
});

test('every sitemap URL is its own canonical page, and every canonical section is in the sitemap', () => {
  const strategy = read('src/app/core/app-title-strategy.ts');
  const list = strategy.match(/CANONICAL_SECTIONS = \[([\s\S]*?)\];/);
  assert.ok(list, 'CANONICAL_SECTIONS not found');
  const sections = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  const listed = urls
    .map((url) => url.slice('https://visualhelp.party/'.length))
    .filter(Boolean)
    .sort();
  assert.deepEqual(sections, listed);
});

test('robots.txt allows the site, hides app-only screens and names the sitemap', () => {
  const robots = read('public/robots.txt');
  assert.match(robots, /^Allow: \/$/m);
  const blocked = [...robots.matchAll(/^Disallow: (\S+)$/gm)].map((match) => match[1]);
  for (const path of ['/board/', '/kid', '/import', '/settings', '/demo', '/audio/']) {
    assert.ok(blocked.includes(path), path);
  }
  for (const url of urls) {
    assert.ok(!blocked.some((prefix) => new URL(url).pathname.startsWith(prefix)), url);
  }
  assert.match(robots, /^Sitemap: https:\/\/visualhelp\.party\/sitemap\.xml$/m);
});

test('the Open Graph image is a 1200×630 PNG and the tags point at it', () => {
  const png = readFileSync('public/og-image.png');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.match(html, /<meta property="og:image" content="https:\/\/visualhelp\.party\/og-image\.png">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(html, /<meta name="twitter:image" content="https:\/\/visualhelp\.party\/og-image\.png">/);
  assert.match(html, /<meta property="og:image:width" content="1200">/);
});

test('structured data is valid JSON describing a free Ukrainian web app', () => {
  const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(block, 'no JSON-LD block');
  const data = JSON.parse(block[1]);
  assert.equal(data['@type'], 'WebApplication');
  assert.equal(data.inLanguage, 'uk');
  assert.equal(data.isAccessibleForFree, true);
  assert.equal(data.offers.price, '0');
  assert.equal(data.url, 'https://visualhelp.party/');
});
