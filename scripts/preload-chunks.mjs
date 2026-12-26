// Flattens the request waterfall of the first screens after `ng build`.
//
// Every route is a lazy chunk that statically imports a handful of shared chunks, and those import
// more. The browser only learns about each level once the previous one has downloaded, so on a slow
// phone the home page waited three round trips after main.js before it could paint. This script
// reads the build's stats file, works out which chunks each first-screen route needs, and adds a
// tiny inline script to index.html that adds <link rel="modulepreload"> for exactly that route's
// chunks, so they all download in parallel with (and right after) main.js. Other paths only get the
// database library. It runs after `ng build` and before immutable-headers (see package.json).
//
// index.html is part of the service worker's hash table, so the new hash is written to ngsw.json
// too; otherwise the worker would treat the file as corrupted and fall back to the network.
//
// Usage: node scripts/preload-chunks.mjs [outputDir [statsFile]]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_OUTPUT_DIR = 'dist/visual-supports-ua/browser';
export const DEFAULT_STATS_FILE = 'dist/visual-supports-ua/browser-stats.json';

/**
 * Public path → source files of the lazy chunks that page needs (suffix match on the entry point).
 * `*` stands for every path that is not listed, and in `/ready/*` and `/templates/*` for the id of a
 * ready item.
 */
export const ROUTE_ENTRIES = {
  '/': ['src/app/features/library/library.ts'],
  '/templates': ['src/app/features/library/templates.routes.ts'],
  // A ready board is often the first page of a parent who comes from a search or a link.
  '/templates/*': ['src/app/features/library/templates.routes.ts'],
  '/templates/*/show': [
    'src/app/features/library/templates.routes.ts',
    'src/app/features/library/ready-board-show-page.ts',
  ],
  '/start': ['src/app/features/start/start-page.ts'],
  '/activities': ['src/app/features/activities/activities.routes.ts'],
  '/stories': [
    'src/app/features/stories/stories.routes.ts',
    'src/app/features/stories/stories-list-page.ts',
  ],
  // A ready story is often the first page of a parent who comes from a search or a link.
  '/stories/ready/*': [
    'src/app/features/stories/stories.routes.ts',
    'src/app/features/stories/story-preview-page.ts',
  ],
  '/stories/ready/*/read': [
    'src/app/features/stories/stories.routes.ts',
    'src/app/features/stories/story-reader-page.ts',
  ],
  '/sets': ['src/app/features/card-sets/card-sets.routes.ts'],
  '/games': ['src/app/features/games/games-page.ts'],
  '/kid': [
    'src/app/features/kid-home/kid-home.routes.ts',
    'src/app/features/kid-home/kid-screen-page.ts',
  ],
  '/talk': ['src/app/features/talk/talk.routes.ts'],
  '/scales': ['src/app/features/scales/scales.routes.ts'],
  '/shelter': ['src/app/features/shelter/shelter.routes.ts'],
  '/passports': ['src/app/features/passports/passports.routes.ts'],
  '/keyrings': ['src/app/features/keyrings/keyrings.routes.ts'],
  '/number-shapes': ['src/app/features/math/number-shapes.routes.ts'],
  '/paper': ['src/app/features/paper/paper-page.ts'],
  '/syllables': ['src/app/features/syllables/syllables-page.ts'],
  '/timer': ['src/app/features/timer/timer-page.ts'],
  '/vocabulary': ['src/app/features/symbols/vocabulary-page.ts'],
  '/about': ['src/app/features/about/about-page.ts'],
  // Every other path (a board, an editor, the settings): the start-up storage jobs with the
  // database library, which these pages need too and would only discover after their own code.
  '*': ['src/app/core/services/start-up-storage.ts'],
};

const MARKER = 'data-preload-chunks';

/**
 * The chunks a route needs on top of main.js: its entry chunks and everything they statically
 * import, found in an esbuild metafile's `outputs`. Dynamic imports are left alone (they load on
 * demand). Returns file names in the order they are discovered.
 */
export function chunksFor(outputs, entries) {
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name) || name.startsWith('main-') || !outputs[name]) return;
    seen.add(name);
    for (const dep of outputs[name].imports ?? []) {
      if (dep.kind === 'import-statement') visit(dep.path);
    }
  };
  for (const suffix of entries) {
    const entry = Object.entries(outputs).find(([, out]) => out.entryPoint?.endsWith(suffix));
    if (!entry) throw new Error(`no chunk for entry point ${suffix}`);
    visit(entry[0]);
  }
  return [...seen];
}

/**
 * Fails when code that every page starts with imports the database library: it is about a quarter
 * of the first download, and one careless import in the shell would bring it back.
 */
export function assertNoEagerDatabase(outputs) {
  const main = Object.keys(outputs).find((name) => /^main-.+\.js$/.test(name));
  if (!main) throw new Error('no main chunk in the build stats');
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name) || !outputs[name]) return;
    seen.add(name);
    if (
      Object.keys(outputs[name].inputs ?? {}).some((file) => file.includes('node_modules/dexie/'))
    )
      throw new Error(
        `the first download contains the database library (${name}): eager code must not import ` +
          'db.ts, app-db.ts or a repository (see CLAUDE.md, «Bundle budgets»)',
      );
    for (const dep of outputs[name].imports ?? []) {
      if (dep.kind === 'import-statement') visit(dep.path);
    }
  };
  visit(main);
}

/** Pages that need no word index of the dictionary, the largest thing they could download (33 kB). */
const NO_WORD_INDEX = ['/', '/timer'];
export const WORD_INDEX = 'src/app/data/vocabulary-pins.generated.ts';

/** Fails when an import brings the word index back to a page that shows only a few fixed words. */
export function assertNoWordIndex(outputs, plan) {
  for (const path of NO_WORD_INDEX) {
    const chunk = plan[path].find((name) =>
      Object.keys(outputs[name].inputs ?? {}).some((file) => file.endsWith(WORD_INDEX)),
    );
    if (chunk)
      throw new Error(
        `${path} downloads the word index (${chunk}): it must not import vocabulary-pins.ts, ` +
          'also not through another section (see CLAUDE.md, «Bundle budgets»)',
      );
  }
}

/** The inline script for a `{ path: [chunk, ...] }` plan. Runs before main.js executes. */
export function snippet(plan) {
  return (
    `<script ${MARKER}>(function(){var m=${JSON.stringify(plan)};` +
    `var p=location.pathname.replace(/\\/+$/,'')||'/';var l=m[p]||m[p.replace(/\\/(ready|templates)\\/[^/]+/,'/$1/*')]||m['*'];if(!l)return;` +
    `for(var i=0;i<l.length;i++){var e=document.createElement('link');e.rel='modulepreload';` +
    `e.href='/'+l[i];document.head.appendChild(e)}})()</script>`
  );
}

/** index.html with the snippet just before </body>, replacing an earlier one (safe to run twice). */
export function inject(html, plan) {
  const cleaned = html.replace(new RegExp(`<script ${MARKER}>[\\s\\S]*?</script>`), '');
  if (!cleaned.includes('</body>')) throw new Error('index.html has no </body>');
  return cleaned.replace('</body>', `${snippet(plan)}</body>`);
}

export function sha1(text) {
  return createHash('sha1').update(text).digest('hex');
}

export function run(dir = DEFAULT_OUTPUT_DIR, statsFile = DEFAULT_STATS_FILE) {
  if (!existsSync(statsFile)) {
    console.warn(`preload-chunks: ${statsFile} not found (build with --stats-json); skipped.`);
    return false;
  }
  const { outputs } = JSON.parse(readFileSync(statsFile, 'utf8'));
  assertNoEagerDatabase(outputs);
  const plan = Object.fromEntries(
    Object.entries(ROUTE_ENTRIES).map(([path, entries]) => [path, chunksFor(outputs, entries)]),
  );
  assertNoWordIndex(outputs, plan);
  const indexFile = join(dir, 'index.html');
  const html = inject(readFileSync(indexFile, 'utf8'), plan);
  const ngsw = join(dir, 'ngsw.json');
  if (existsSync(ngsw)) {
    const manifest = JSON.parse(readFileSync(ngsw, 'utf8'));
    if (manifest.index !== '/index.html' || !manifest.hashTable?.[manifest.index]) {
      throw new Error('ngsw.json must reference /index.html and include its hash');
    }
    manifest.hashTable[manifest.index] = sha1(html);
    writeFileSync(ngsw, JSON.stringify(manifest, null, 2));
  }
  writeFileSync(indexFile, html);
  const counts = Object.entries(plan).map(([path, list]) => `${path}: ${list.length}`);
  console.log(`preload-chunks: modulepreload plan ${counts.join(', ')}.`);
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run(process.argv[2], process.argv[3]);
