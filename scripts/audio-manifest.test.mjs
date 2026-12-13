// Checks that spoken texts which have no dictionary entry still have a voice file.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const manifest = JSON.parse(read('public/audio/manifest.json'));

// Mirrors normalizeSpeechText in src/app/core/services/dictionary-audio.service.ts.
const normalize = (text) =>
  text
    .normalize('NFC')
    .replace(/[’ʼ‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('uk-UA');

test('every built-in sequence caption has a voice file', () => {
  const source = read('src/app/features/activities/sequences.ts');
  const labels = [...source.matchAll(/label: '((?:[^'\\]|\\.)*)'/g)].map((m) =>
    m[1].replace(/\\'/g, "'"),
  );
  assert.ok(labels.length > 40, `found only ${labels.length} captions`);
  const missing = labels.filter((label) => !manifest[normalize(label)]);
  assert.deepEqual(missing, []);
});

test('every built-in story page has a voice file', () => {
  const source = read('src/app/features/stories/story-templates.ts');
  const texts = [...source.matchAll(/text: '((?:[^'\\]|\\.)*)'/g)].map((m) =>
    m[1].replace(/\\'/g, "'"),
  );
  assert.ok(texts.length > 200, `found only ${texts.length} pages`);
  const missing = texts.filter((text) => !manifest[normalize(text)]);
  assert.deepEqual(missing, []);
});

test('every manifest entry points at an existing file', () => {
  const absent = Object.values(manifest).filter(
    (file) => !existsSync(new URL(`public/audio/uk/${file}`, root)),
  );
  assert.deepEqual(absent, []);
});
