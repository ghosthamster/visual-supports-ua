import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  hashSource,
  inlineHandlers,
  inlineScripts,
  MAX_LINE_LENGTH,
  run,
  withScriptHashes,
} from './csp-headers.mjs';
import { countRules } from './immutable-headers.mjs';

const POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'";
const HEADERS = `# comment
/*
  X-Frame-Options: SAMEORIGIN
  Content-Security-Policy: ${POLICY}

/index.html
  Cache-Control: no-cache
`;

const HTML = `<!doctype html><html><head>
<script type="application/ld+json">{"@type":"WebApplication"}</script>
<script>
  (function () { document.documentElement.dataset.theme = 'día'; })();
</script>
<script src="main-ABC.js" type="module"></script>
<script>document.querySelectorAll('link[data-beasties-media]')</script>
</head><body><app-root></app-root><script data-preload-chunks>(function(){})()</script></body></html>`;

test('finds the inline executable scripts, not JSON-LD or external ones', () => {
  assert.deepEqual(inlineScripts(HTML), [
    "\n  (function () { document.documentElement.dataset.theme = 'día'; })();\n",
    "document.querySelectorAll('link[data-beasties-media]')",
    '(function(){})()',
  ]);
  assert.deepEqual(inlineScripts('<script type="module">import "x";</script>'), ['import "x";']);
  assert.deepEqual(inlineScripts('<script type="text/template">x</script>'), []);
});

test('hashes the exact UTF-8 text, as browsers do', () => {
  const text = "var s = 'тема';";
  const expected = createHash('sha256').update(Buffer.from(text, 'utf8')).digest('base64');
  assert.equal(hashSource(text), `'sha256-${expected}'`);
  // Whitespace matters.
  assert.notEqual(hashSource(' x'), hashSource('x'));
});

test('reports inline event handlers and javascript: URLs, which hashes cannot allow', () => {
  assert.deepEqual(inlineHandlers(HTML), []);
  assert.deepEqual(
    inlineHandlers(`<link rel="stylesheet" href="s.css" onload="this.media='all'">`),
    ['onload'],
  );
  assert.deepEqual(inlineHandlers('<a href="javascript:void 0">x</a>'), ['javascript: URL']);
  // Text that only looks like an attribute is not one.
  assert.deepEqual(inlineHandlers('<p>click on=here</p><script>a.onclick = f</script>'), []);
});

test('adds the hashes to script-src only, and is safe to run twice', () => {
  const once = withScriptHashes(HEADERS, ["'sha256-AAA='", "'sha256-BBB='"]);
  assert.match(
    once,
    /^ {2}Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-AAA=' 'sha256-BBB='; style-src 'self' 'unsafe-inline'; object-src 'none'$/m,
  );
  assert.equal(withScriptHashes(once, ["'sha256-CCC='"]).match(/sha256-/g).length, 1);
  assert.equal(withScriptHashes(once, ["'sha256-AAA='", "'sha256-BBB='"]), once);
  // Everything else is untouched, and no rule is added.
  assert.equal(once.replace(/ 'sha256-[^']+'/g, ''), HEADERS);
  assert.equal(countRules(once), countRules(HEADERS));
});

test('keeps a report-only policy report-only', () => {
  const reportOnly = HEADERS.replace(
    'Content-Security-Policy:',
    'Content-Security-Policy-Report-Only:',
  );
  assert.match(
    withScriptHashes(reportOnly, ["'sha256-AAA='"]),
    /Content-Security-Policy-Report-Only: default-src 'self'; script-src 'self' 'sha256-AAA='/,
  );
});

test('refuses headers it cannot fill in safely', () => {
  assert.throws(() => withScriptHashes('/*\n  X-Frame-Options: DENY\n', []), /no Content-Security/);
  assert.throws(
    () => withScriptHashes(`${HEADERS}/a\n  Content-Security-Policy: ${POLICY}\n`, []),
    /more than one/,
  );
  assert.throws(
    () => withScriptHashes(HEADERS.replace("script-src 'self'; ", ''), []),
    /no script-src/,
  );
  const many = Array.from({ length: 60 }, (_, i) => hashSource(String(i)));
  assert.throws(() => withScriptHashes(HEADERS, many), new RegExp(String(MAX_LINE_LENGTH)));
});

test('the repository policy has script-src and room for the hashes', () => {
  const source = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const filled = withScriptHashes(source, [hashSource('a'), hashSource('b'), hashSource('c')]);
  const line = /^\s+Content-Security-Policy: (.*)$/m.exec(filled)[1];
  assert.match(line, /script-src 'self'( 'sha256-[^']+'){3};/);
  assert.match(line, /object-src 'none'/);
  assert.doesNotMatch(line, /unsafe-eval|script-src[^;]*unsafe-inline/);
});

test('run() writes the hashes of the built index.html into the built _headers', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'csp-'));
  t.after(() => rmSync(dir, { recursive: true }));
  writeFileSync(join(dir, 'index.html'), HTML);
  writeFileSync(join(dir, '_headers'), HEADERS);
  const hashes = run(dir);
  assert.equal(hashes.length, 3);
  const written = readFileSync(join(dir, '_headers'), 'utf8');
  for (const hash of hashes) assert.ok(written.includes(hash));
  assert.deepEqual(hashes, inlineScripts(HTML).map(hashSource));

  writeFileSync(join(dir, 'index.html'), HTML.replace('<app-root>', '<app-root onclick="x()">'));
  assert.throws(() => run(dir), /inline handlers/);
});
