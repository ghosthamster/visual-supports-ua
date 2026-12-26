// Guards the public SEO files: every public page is a real route with its own title, description and
// canonical link, robots.txt points at the sitemap, and the social preview image is the 1200×630 PNG the meta tags promise.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { escapeHtml, MAX_DESCRIPTION, publicPages, renderPage, renderSitemap } from './public-pages.mjs';

const read = (file) => readFileSync(file, 'utf8');
const html = read('src/index.html');
const routes = read('src/app/app.routes.ts');
const pages = await publicPages();
const urls = [...renderSitemap(pages).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

test('sitemap lists only real routes, once each', () => {
  assert.ok(urls.length > 50);
  assert.equal(new Set(urls).size, urls.length);
  for (const url of urls) {
    assert.ok(url.startsWith('https://visualhelp.party/'), url);
    const [section] = url.slice('https://visualhelp.party/'.length).split('/');
    if (section) assert.match(routes, new RegExp(`path: '${section}'`), `${section} is not a route`);
  }
});

test('every public page has its own title and a description that fits a search result', () => {
  assert.equal(new Set(pages.map((page) => page.title)).size, pages.length);
  assert.equal(new Set(pages.map((page) => page.description)).size, pages.length);
  for (const { path, title, description } of pages) {
    assert.ok(title.length <= 60, `${path}: long title`);
    assert.ok(description.length <= MAX_DESCRIPTION, `${path}: long description`);
  }
});

test('every ready board, scale and topic has a page with its own content', () => {
  const under = (prefix) => pages.filter((page) => page.path.startsWith(prefix));
  const ids = (file) => read(`src/app/features/${file}`).match(/^ {4}id: '/gm).length;
  const boards = read('src/app/features/library/board-templates.ts').match(
    /TEMPLATE_COUNT = (\d+)/,
  );
  assert.equal(under('/templates/').length, Number(boards[1]));
  assert.equal(under('/scales/ready/').length, ids('scales/scale-templates.ts'));
  assert.equal(under('/talk/ready/').length, ids('talk/topics.ts'));
  for (const page of pages.filter((entry) => entry.parent)) {
    const { path, title, description, text = [], items } = page;
    const all = [...text, ...items];
    assert.match(path, /^\/[a-z-]+(\/[a-z0-9-]+)+$/, path);
    assert.ok(title && description.length >= 60, `${path}: «${description}» says too little`);
    assert.ok(items.length > 1 && all.every((item) => item.trim()), path);
    assert.doesNotMatch([title, description, ...all].join(' '), /undefined|null/, path);
    const out = renderPage(html, page, []);
    for (const item of all) assert.ok(out.includes(escapeHtml(item)), path);
  }
  // Described by their own cards, not by a phrase that fits every page.
  const description = (path) => pages.find((page) => page.path === path).description;
  assert.match(description('/templates/morning'), /прокинутися, туалет/);
  assert.match(description('/templates/lesson-break'), /спочатку урок, потім перерва/);
  const items = (path) => pages.find((page) => page.path === path).items;
  assert.deepEqual(items('/templates/tokens-3-tablet'), ['Жетони: 3 зірочки', 'Нагорода: планшет']);
  assert.match(description('/scales/ready/voice'), /Тиша, Шепіт/);
  // A card set lists what its cards say, not the dictionary words of the pictures.
  assert.ok(items('/sets/classroom-labels').includes('Книги'));
  assert.match(description('/sets/class-rules'), /Слухаємо одне одного/);
  assert.match(description('/talk/ready/canteen'), /я хочу, їсти/);
});

// These addresses are public: links and search results point at them. Add new ones; never rename one.
const LIVE_IDS = {
  '/sets/': `
    requests emotions school-day hygiene food play-rewards safety clothing body-health
    classroom-instructions class-rules desk-cards school-subjects classroom-labels
    transport animals colors-shapes numbers weather-seasons sensory-needs polite-words
    holidays ukrainian-cuisine pets-farm wild-animals birds-insects sea-life nature
    body-parts professions instruments fruit-veg descriptors time-calendar sport toys
    holidays-dates professions-2 city emotions-2 food-2 chores favorite-activities
    sensory-break kitchen cooking cleaning-home bathroom school-supplies shapes-patterns
    positions quantity soups-porridge snacks drinks doctors-health family phrases
    body-feelings pe-moves birthday school-people school-places
    who-is-here check-schedule`,
  '/templates/': `
    morning lesson-break tokens snack shelter after-school school-week leisure-week
    wash-hands brush-teeth toilet shower comb-hair wash-face blow-nose dress-winter
    dress-summer dress-rain undress-school change-shoes lesson-start pack-backpack
    school-break canteen pe-lesson excursion fire-alarm end-of-school-day minute-of-silence
    evening go-to-bed tidy-toys set-table make-sandwich back-from-walk night-alarm easter
    doctor shop bus-ride playground crossing lost unknown-object choice-break choice-calm
    choice-playground choice-drinks choice-fruit choice-feelings choice-feelings-more
    choice-needs choice-needs-more choice-pain ft-task-tablet ft-lunch-walk ft-dress-walk
    ft-tidy-cartoon ft-teeth-story tokens-3-tablet tokens-10-gift`,
  '/scales/ready/': `
    voice emotions noise pain energy feeling anxiety fatigue problem-size hunger
    personal-space task-difficulty break-need`,
  '/talk/ready/': `
    canteen lesson toilet playground feelings core-words morning walk shop doctor
    celebration sensory-break hairdresser swimming-pool shelter transport
    playing-with-friends drawing music clothes bathroom sleep kitchen library travel`,
};

test('no address of a ready card set, board, scale or topic has gone', () => {
  const paths = new Set(pages.map((page) => page.path));
  for (const [prefix, ids] of Object.entries(LIVE_IDS))
    for (const id of ids.trim().split(/\s+/)) assert.ok(paths.has(prefix + id), prefix + id);
});

test('the page of the guide holds the whole guide without JavaScript', () => {
  const page = pages.find((entry) => entry.path === '/start');
  assert.ok(page.text.length >= 9);
  const out = renderPage(html, page, []);
  for (const text of page.text) assert.ok(out.includes(`<p>${escapeHtml(text)}</p>`));
});

test('a page names itself everywhere index.html names the home page', () => {
  const page = pages.find((entry) => entry.path === '/sets/emotions');
  const out = renderPage(html, page, pages.slice(0, 3));
  const url = 'https://visualhelp.party/sets/emotions';
  assert.ok(out.includes(`<title>${page.title} — Візуальні підтримки</title>`));
  assert.ok(out.includes(`<link rel="canonical" href="${url}">`));
  assert.ok(out.includes(`<meta property="og:url" content="${url}">`));
  assert.equal(out.split(`content="${page.title}"`).length - 1, 2);
  assert.equal(out.split(`content="${page.description}"`).length - 1, 3);
  assert.match(out, /<noscript><h1>[\s\S]*веселий[\s\S]*<a href="\/templates">/);
  const data = JSON.parse(out.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(
    data['@graph'][1].itemListElement.map((crumb) => crumb.item),
    ['https://visualhelp.party/', 'https://visualhelp.party/sets', url],
  );
});

test('text from the lists cannot break out of the HTML', () => {
  const nasty = '"><script>x</script>&';
  const out = renderPage(html, { path: '/x', title: nasty, description: nasty, items: [nasty] }, []);
  assert.ok(!out.includes('<script>x'));
});

test('a changed index.html fails the build', () => {
  assert.throws(() => renderPage(html.replace(/<link rel="canonical"[^>]*>/, ''), pages[0], []));
});

test('the no-JavaScript text of the home page links only to public pages', () => {
  const links = [...html.matchAll(/<li><a href="([^"]+)">([^<]+)</g)];
  assert.ok(links.length > 10);
  for (const [, path, title] of links) {
    assert.equal(pages.find((page) => page.path === path)?.title, title, path);
  }
});

test('robots.txt allows the site, hides app-only screens and names the sitemap', () => {
  const robots = read('public/robots.txt');
  assert.match(robots, /^Allow: \/$/m);
  const blocked = [...robots.matchAll(/^Disallow: (\S+)$/gm)].map((match) => match[1]);
  for (const path of ['/board/', '/kid', '/import', '/settings', '/audio/']) {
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
