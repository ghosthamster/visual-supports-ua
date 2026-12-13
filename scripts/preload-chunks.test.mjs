import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chunksFor, inject, ROUTE_ENTRIES, run, sha1, snippet } from './preload-chunks.mjs';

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
  'chunk-a.js': { imports: [{ path: 'chunk-b.js', kind: 'import-statement' }] },
  'chunk-b.js': { imports: [{ path: 'chunk-a.js', kind: 'import-statement' }] },
  'chunk-lazy.js': { imports: [] },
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

test('every route entry exists in the source tree', async () => {
  const { existsSync } = await import('node:fs');
  for (const entries of Object.values(ROUTE_ENTRIES)) {
    for (const file of entries) assert.ok(existsSync(file), `${file} is missing`);
  }
});

test('the snippet only preloads on the matching path', () => {
  const html = '<html><body><app-root></app-root></body></html>';
  const out = inject(html, { '/': ['chunk-a.js'] });
  assert.ok(out.endsWith('</script></body></html>'));
  assert.ok(out.includes('"chunk-a.js"'));
  assert.ok(snippet({}).includes("location.pathname.replace(/\\/+$/,'')||'/'"));
});

test('inject replaces an earlier snippet instead of adding a second one', () => {
  const once = inject('<body></body>', { '/': ['chunk-a.js'] });
  const twice = inject(once, { '/': ['chunk-b.js'] });
  assert.equal(twice.match(/data-preload-chunks/g).length, 1);
  assert.ok(twice.includes('chunk-b.js') && !twice.includes('chunk-a.js'));
});

test('run rewrites index.html and keeps the service worker hash in step', () => {
  const dir = mkdtempSync(join(tmpdir(), 'preload-'));
  const stats = join(dir, 'stats.json');
  writeFileSync(stats, JSON.stringify({ outputs: allEntries() }));
  writeFileSync(join(dir, 'index.html'), '<html><body></body></html>');
  writeFileSync(
    join(dir, 'ngsw.json'),
    JSON.stringify({ hashTable: { '/index.html': 'old', '/main.js': 'keep' } }),
  );
  assert.equal(run(dir, stats), true);
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const manifest = JSON.parse(readFileSync(join(dir, 'ngsw.json'), 'utf8'));
  assert.equal(manifest.hashTable['/index.html'], sha1(html));
  assert.equal(manifest.hashTable['/main.js'], 'keep');
});

test('run skips quietly without a stats file', () => {
  assert.equal(run(tmpdir(), join(tmpdir(), 'does-not-exist.json')), false);
});

function allEntries() {
  const result = {};
  let n = 0;
  for (const entries of Object.values(ROUTE_ENTRIES)) {
    for (const entryPoint of entries) result[`chunk-${n++}.js`] = { entryPoint, imports: [] };
  }
  return result;
}
