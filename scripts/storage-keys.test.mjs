// «Видалити всі дані» removes every browser-storage key listed in src/app/core/app-storage.ts.
// This keeps that list the only place where a key is spelled out.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const registryFile = 'src/app/core/app-storage.ts';
const registry = readFileSync(registryFile, 'utf8');
const keys = [...registry.matchAll(/^\s+\w+: '([^']+)',$/gm)].map((m) => m[1]);

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name) ? [path] : [];
  });
}
const files = sources('src/app').filter((file) => file !== registryFile);

test('the registry lists the keys', () => {
  assert.ok(keys.length >= 10, keys.join());
  assert.equal(new Set(keys).size, keys.length);
});

test('no other file spells out a registered key', () => {
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const key of keys) assert.ok(!text.includes(`'${key}'`), `${file} repeats ${key}`);
  }
});

test('storage is never read or written with a literal key', () => {
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      text,
      /\.(?:getItem|setItem|removeItem)\(\s*['"`]/,
      `${file} uses a literal storage key; add it to ${registryFile}`,
    );
  }
});
