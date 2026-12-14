import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  missingTexts,
  normalizeSpeechText,
  serializeManifest,
  voiceFileName,
} from './generate-voice.mjs';

const manifest = JSON.parse(
  readFileSync(new URL('../public/audio/manifest.json', import.meta.url), 'utf8'),
);

test('normalises like the app: apostrophes, spaces, case', () => {
  assert.equal(normalizeSpeechText('  З’ЇСТИ   суп '), "з'їсти суп");
});

test('names new files the way existing clips are named', () => {
  const key = 'допоможіть';
  assert.equal(manifest[key], voiceFileName('Допоможіть'));
});

test('lists only texts without a voice file, once per key', () => {
  const todo = missingTexts(
    ['Допоможіть', 'допоможіть ', 'Зовсім новий текст', 'зовсім  новий текст'],
    manifest,
    () => true,
  );
  assert.deepEqual(todo, ['Зовсім новий текст']);
  assert.deepEqual(
    missingTexts(['Допоможіть'], manifest, () => false),
    ['Допоможіть'],
  );
});

test('writes a sorted one-line manifest', () => {
  assert.equal(serializeManifest({ б: '2.mp3', а: '1.mp3' }, true), '{"а":"1.mp3","б":"2.mp3"}\n');
});
