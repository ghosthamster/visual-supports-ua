// Checks that spoken texts which have no dictionary entry still have a voice file.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { audioSize } from './audio-size.mjs';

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

test('every keyring preset label has a voice file', () => {
  const source = read('src/app/features/keyrings/keyring-presets.ts');
  const labels = [...source.matchAll(/label: '((?:[^'\\]|\\.)*)'/g)].map((m) =>
    m[1].replace(/\\'/g, "'"),
  );
  assert.ok(labels.length > 20, `found only ${labels.length} labels`);
  const missing = labels.filter((label) => !manifest[normalize(label)]);
  assert.deepEqual(missing, []);
});

test('every manifest entry points at an existing file', () => {
  const absent = Object.values(manifest).filter(
    (file) => !existsSync(new URL(`public/audio/uk/${file}`, root)),
  );
  assert.deepEqual(absent, []);
});

test('voice size counts each distinct clip once, including longer stories', () => {
  const clips = { a: 'word.mp3', b: 'word.mp3', c: 'story.mp3' };
  assert.deepEqual(
    audioSize(clips, (file) => (file === 'story.mp3' ? 26000 : 6400)),
    {
      count: 2,
      bytes: 32400,
    },
  );
  assert.throws(() => audioSize({ a: '../bad.mp3' }, () => 0), /Invalid voice file/);
});
