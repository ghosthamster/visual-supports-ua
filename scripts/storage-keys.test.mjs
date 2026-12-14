// «Видалити всі дані» removes every browser-storage key listed in src/app/core/app-storage.ts.
// This keeps that list the only place where a key is spelled out.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const registryFile = 'src/app/core/app-storage.ts';
const registry = readFileSync(registryFile, 'utf8');
const keys = [...registry.matchAll(/^\s+\w+: '([^']+)',$/gm)].map((m) => m[1]);
const themeKey = registry.match(/^\s+theme: '([^']+)',$/m)?.[1];

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name) ? [path] : [];
  });
}
const files = sources('src/app').filter((file) => file !== registryFile);
const texts = new Map(files.map((file) => [file, readFileSync(file, 'utf8')]));

const STORAGE_CALL = /\.(?:getItem|setItem|removeItem)\(\s*([^,)\s][^,)]*)/g;
const REGISTRY_OBJECT = /\bAPP_(?:LOCAL|SESSION)_STORAGE_KEYS\b/;

/** Every `const NAME = <expression>;` (exported or not) in the given sources, by name. */
function definitionsOf(sourceTexts) {
  const definitions = new Map();
  for (const text of sourceTexts) {
    for (const match of text.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*([^;]+);/g)) {
      definitions.set(match[1], [...(definitions.get(match[1]) ?? []), match[2].trim()]);
    }
  }
  return definitions;
}

/**
 * Whether the name is, wherever it is defined in the sources, the registry's key (directly or
 * through other constants that are). A name that is not a constant (a parameter, a property) or
 * is spelled out as a string somewhere does not count.
 */
function comesFromRegistry(name, definitions, seen = new Set()) {
  const found = definitions.get(name);
  if (!found?.length || seen.has(name)) return false;
  seen.add(name);
  return found.every(
    (expression) =>
      REGISTRY_OBJECT.test(expression) ||
      (/^[A-Za-z_$][\w$]*$/.test(expression) && comesFromRegistry(expression, definitions, seen)),
  );
}

/**
 * The storage calls in the sources whose key is not the registry's: a literal, or a name that is
 * defined outside the registry (a constant of its own, a parameter), or any other expression.
 */
function unregisteredStorageKeys(sourceMap) {
  const definitions = definitionsOf(sourceMap.values());
  const problems = [];
  for (const [file, text] of sourceMap) {
    for (const match of text.matchAll(STORAGE_CALL)) {
      const argument = match[1].trim();
      if (REGISTRY_OBJECT.test(argument) && /\.\w+$/.test(argument)) continue;
      if (/^[A-Za-z_$][\w$]*$/.test(argument) && comesFromRegistry(argument, definitions)) continue;
      problems.push(`${file}: key ${argument}`);
    }
  }
  return problems;
}

/** The keys the page's inline scripts spell out: `var key = '…'` and literal storage calls. */
function inlineKeys(html) {
  return [
    ...html.matchAll(/\b(?:var|let|const)\s+key\s*=\s*(['"])([^'"]+)\1/g),
    ...html.matchAll(/\b(?:local|session)Storage\.\w+Item\(\s*(['"])([^'"]+)\1/g),
  ].map((match) => match[2]);
}

test('the registry lists the keys', () => {
  assert.ok(keys.length >= 10, keys.join());
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(themeKey, 'the registry has a theme key');
});

test('no other file spells out a registered key', () => {
  for (const [file, text] of texts) {
    for (const key of keys) assert.ok(!text.includes(`'${key}'`), `${file} repeats ${key}`);
  }
});

test('storage is never read or written with a literal key', () => {
  for (const [file, text] of texts) {
    assert.doesNotMatch(
      text,
      /\.(?:getItem|setItem|removeItem)\(\s*['"`]/,
      `${file} uses a literal storage key; add it to ${registryFile}`,
    );
  }
});

test('every key reaches storage through a constant that comes from the registry', () => {
  assert.deepEqual(unregisteredStorageKeys(texts), []);
});

test('the page spells out only the theme key, and it is the registered one', () => {
  // The inline script in index.html sets the theme before Angular starts, so it cannot import
  // the registry. It must still use the registered key, or «Видалити всі дані» would miss it.
  const found = inlineKeys(readFileSync('src/index.html', 'utf8'));
  assert.deepEqual(found, [themeKey]);
});

test('the checks catch a key that is spelled out or defined outside the registry', () => {
  const check = (source, extra = {}) =>
    unregisteredStorageKeys(new Map([['a.ts', source], ...Object.entries(extra)]));

  // Allowed: the registry's own constants, directly or re-exported under another name.
  assert.deepEqual(
    check(`const KEY = APP_LOCAL_STORAGE_KEYS.timer; s.getItem(KEY); s.setItem(KEY, '1');`),
    [],
  );
  assert.deepEqual(check(`s.removeItem(APP_SESSION_STORAGE_KEYS.kidSession);`), []);
  assert.deepEqual(
    check(`import { KEY } from './b'; s.getItem(KEY);`, {
      'b.ts': `export const BASE = APP_LOCAL_STORAGE_KEYS.paper;\nexport const KEY =\n  BASE;`,
    }),
    [],
  );

  // Not allowed: a constant of the file's own, a constant defined elsewhere, a parameter, a
  // property, a call, a name defined twice with only one of them from the registry.
  assert.deepEqual(check(`const KEY = 'vs-ua-new'; s.getItem(KEY);`), ['a.ts: key KEY']);
  assert.deepEqual(
    check(`import { KEY } from './b'; s.setItem(KEY, 'x');`, {
      'b.ts': `export const KEY = 'vs-ua-elsewhere';`,
    }),
    ['a.ts: key KEY'],
  );
  assert.deepEqual(check(`function read(key) { return s.getItem(key); }`), ['a.ts: key key']);
  assert.deepEqual(check(`s.getItem(this.key);`), ['a.ts: key this.key']);
  assert.equal(check(`s.getItem(keyOf('x'));`).length, 1);
  assert.deepEqual(
    check(`s.getItem(KEY);`, {
      'b.ts': `const KEY = APP_LOCAL_STORAGE_KEYS.theme;`,
      'c.ts': `const KEY = 'vs-ua-other';`,
    }),
    ['a.ts: key KEY'],
  );

  // The page script: a second key, or a key that is not the registered one, is found.
  assert.deepEqual(inlineKeys(`var key = 'vs-ua-theme'; localStorage.getItem(key);`), [
    'vs-ua-theme',
  ]);
  assert.deepEqual(
    inlineKeys(`var key = 'vs-ua-old-theme'; localStorage.setItem('vs-ua-extra', '1');`),
    ['vs-ua-old-theme', 'vs-ua-extra'],
  );
});
