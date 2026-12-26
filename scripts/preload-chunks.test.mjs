import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import {
  assertNoEagerDatabase,
  assertNoWordIndex,
  chunksFor,
  inject,
  ROUTE_ENTRIES,
  run,
  WORD_INDEX,
} from './preload-chunks.mjs';

const outputs = {
  'main-AAA.js': { imports: [{ path: 'chunk-lib.js', kind: 'dynamic-import' }] },
  'chunk-lib.js': {
    entryPoint: 'src/app/features/library/library.ts',
    imports: [
      { path: 'main-AAA.js', kind: 'import-statement' },
      { path: 'chunk-a.js', kind: 'import-statement' },
      { path: 'chunk-lazy.js', kind: 'dynamic-import' },
    ],
  },
  'chunk-a.js': {
    imports: [
      { path: 'chunk-b.js', kind: 'import-statement' },
      { path: 'chunk-vocabulary.js', kind: 'dynamic-import' },
    ],
  },
  'chunk-b.js': { imports: [{ path: 'chunk-a.js', kind: 'import-statement' }] },
  'chunk-lazy.js': { imports: [] },
  'chunk-vocabulary.js': {
    entryPoint: 'src/app/data/vocabulary-uk.ts',
    imports: [{ path: 'chunk-words.js', kind: 'import-statement' }],
  },
  'chunk-words.js': { imports: [] },
};

test('chunksFor follows static imports only, skips main and survives cycles', () => {
  assert.deepEqual(chunksFor(outputs, ['src/app/features/library/library.ts']), [
    'chunk-lib.js',
    'chunk-a.js',
    'chunk-b.js',
  ]);
});

test('chunksFor fails loudly when a route entry disappears from the build', () => {
  assert.throws(() => chunksFor(outputs, ['src/app/nope.ts']), /no chunk for entry point/);
});

test('the build fails when the first download contains the database library', () => {
  const dexie = { imports: [], inputs: { 'node_modules/dexie/dist/dexie.js': {} } };
  const build = (kind) => ({
    'main-AAA.js': { imports: [{ path: 'chunk-a.js', kind: 'import-statement' }] },
    'chunk-a.js': { imports: [{ path: 'chunk-db.js', kind }] },
    'chunk-db.js': dexie,
  });
  assertNoEagerDatabase(build('dynamic-import'));
  assert.throws(() => assertNoEagerDatabase(build('import-statement')), /database library/);
});

test('the build fails when the home page or the timer downloads the word index', () => {
  const build = {
    'chunk-a.js': { inputs: {} },
    'chunk-pins.js': { inputs: { [WORD_INDEX]: {} } },
  };
  // After a rename the check would find nothing and always pass.
  assert.ok(existsSync(WORD_INDEX), `missing source file ${WORD_INDEX}`);
  assertNoWordIndex(build, { '/': ['chunk-a.js'], '/timer': ['chunk-a.js'] });
  assert.throws(
    () => assertNoWordIndex(build, { '/': ['chunk-a.js'], '/timer': ['chunk-pins.js'] }),
    /timer downloads the word index/,
  );
});

test('every route entry exists in the source tree', () => {
  for (const entries of Object.values(ROUTE_ENTRIES)) {
    for (const file of entries) assert.ok(existsSync(file), `${file} is missing`);
  }
});

test('the snippet only preloads on the matching path', () => {
  const html = inject('<body></body>', {
    '/': ['home.js'],
    '/stories': ['stories.js', 'shared.js'],
    '/stories/ready/*': ['preview.js'],
    '/stories/ready/*/read': ['reader.js'],
    '/templates': ['gallery.js'],
    '/templates/*': ['board.js'],
    '/templates/*/show': ['show.js'],
  });
  for (const [path, expected] of [
    ['/', ['/home.js']],
    ['/stories/?page=2#top', ['/stories.js', '/shared.js']],
    ['/stories/123/edit', []],
    ['/stories/ready/haircut', ['/preview.js']],
    ['/stories/ready/haircut/read?q=1', ['/reader.js']],
    ['/templates/', ['/gallery.js']],
    ['/templates/wash-hands', ['/board.js']],
    ['/templates/wash-hands/show', ['/show.js']],
    ['/scales/ready/voice', []],
    ['/about', []],
  ]) {
    const { window } = new JSDOM(html, {
      url: `https://visualhelp.party${path}`,
      runScripts: 'outside-only',
    });
    window.eval(window.document.querySelector('script[data-preload-chunks]').textContent);
    const links = window.document.head.querySelectorAll('link[rel="modulepreload"]');
    assert.deepEqual(
      Array.from(links, (link) => link.getAttribute('href')),
      expected,
    );
    window.close();
  }
});

test('a path without its own plan gets the `*` chunks', () => {
  const html = inject('<body></body>', { '/': ['home.js'], '*': ['db.js'] });
  for (const [path, expected] of [
    ['/', ['/home.js']],
    ['/board/123/edit', ['/db.js']],
  ]) {
    const { window } = new JSDOM(html, {
      url: `https://visualhelp.party${path}`,
      runScripts: 'outside-only',
    });
    window.eval(window.document.querySelector('script[data-preload-chunks]').textContent);
    const links = window.document.head.querySelectorAll('link[rel="modulepreload"]');
    assert.deepEqual(
      Array.from(links, (link) => link.getAttribute('href')),
      expected,
    );
    window.close();
  }
});

test('every section page has a preload plan', () => {
  const titles = JSON.parse(readFileSync('src/app/core/section-titles.json', 'utf8'));
  // The teacher's own symbols and the theme preview are not first pages.
  const without = Object.keys(titles).filter((name) => !ROUTE_ENTRIES[`/${name}`]);
  assert.deepEqual(without, ['symbols', 'themes']);
});

test('inject replaces an earlier snippet instead of adding a second one', () => {
  const once = inject('<body></body>', { '/': ['chunk-a.js'] });
  const twice = inject(once, { '/': ['chunk-b.js'] });
  assert.equal(twice.match(/data-preload-chunks/g).length, 1);
  assert.ok(twice.includes('chunk-b.js') && !twice.includes('chunk-a.js'));
});

test('run keeps the service worker hash in step and produces identical files on a second run', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'preload-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const stats = join(dir, 'stats.json');
  writeFileSync(stats, JSON.stringify({ outputs: allEntries() }));
  writeFileSync(join(dir, 'index.html'), '<html><body>Завантажуємо…</body></html>');
  writeFileSync(
    join(dir, 'ngsw.json'),
    JSON.stringify({
      index: '/index.html',
      hashTable: { '/index.html': 'old', '/main.js': 'keep' },
    }),
  );
  assert.equal(run(dir, stats), true);
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const json = readFileSync(join(dir, 'ngsw.json'), 'utf8');
  const manifest = JSON.parse(json);
  assert.equal(manifest.hashTable['/index.html'], hash('sha1', html));
  assert.equal(manifest.hashTable['/main.js'], 'keep');
  assert.equal(run(dir, stats), true);
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), html);
  assert.equal(readFileSync(join(dir, 'ngsw.json'), 'utf8'), json);
});

test('run rejects an incompatible worker manifest before rewriting either file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'preload-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const stats = join(dir, 'stats.json');
  const index = join(dir, 'index.html');
  const ngsw = join(dir, 'ngsw.json');
  writeFileSync(stats, JSON.stringify({ outputs: allEntries() }));
  writeFileSync(index, '<body></body>');
  for (const manifest of [
    { index: '/index.html', hashTable: {} },
    { index: '/other.html', hashTable: { '/index.html': 'old' } },
  ]) {
    writeFileSync(ngsw, JSON.stringify(manifest));
    assert.throws(() => run(dir, stats), /ngsw.json/);
    assert.equal(readFileSync(index, 'utf8'), '<body></body>');
    assert.deepEqual(JSON.parse(readFileSync(ngsw, 'utf8')), manifest);
  }
});

test('run skips quietly without a stats file', () => {
  assert.equal(run(tmpdir(), join(tmpdir(), 'does-not-exist.json')), false);
});

function allEntries() {
  const result = { 'main-AAA.js': { imports: [] } };
  let n = 0;
  for (const entries of Object.values(ROUTE_ENTRIES)) {
    for (const entryPoint of entries) result[`chunk-${n++}.js`] = { entryPoint, imports: [] };
  }
  return result;
}
