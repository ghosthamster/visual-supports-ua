import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  buildPins,
  buildSpeechAliases,
  loadDictionary,
  PINS_FILE,
  renderPins,
  renderSpeechAliases,
  SPEECH_ALIASES_FILE,
} from './build-vocabulary-pins.mjs';

test('the generated pins file matches the dictionary (run node scripts/build-vocabulary-pins.mjs)', () => {
  assert.equal(readFileSync(PINS_FILE, 'utf8'), renderPins(loadDictionary()));
});

test('the generated speech aliases match the dictionary (run node scripts/build-vocabulary-pins.mjs)', () => {
  assert.equal(readFileSync(SPEECH_ALIASES_FILE, 'utf8'), renderSpeechAliases(loadDictionary()));
});

test('only spelling variants borrow a label voice', () => {
  const aliases = buildSpeechAliases([
    { uk: 'крісло-гойдалка', aliases: ['крісло гойдалка', 'гойдалка'] },
    { uk: 'йти до школи', aliases: ['іти до школи', 'прийшов до школи'] },
    { uk: 'вода', aliases: ['вода'] },
  ]);
  assert.deepEqual(
    [...aliases],
    [
      ['крісло гойдалка', 'крісло-гойдалка'],
      ['іти до школи', 'йти до школи'],
    ],
  );
});

test('every dictionary word appears exactly once, with its picture', () => {
  const entries = loadDictionary();
  assert.ok(entries.length > 3000);
  const pinned = new Map();
  for (const [category, lines] of buildPins(entries)) {
    for (const line of lines) {
      const bar = line.lastIndexOf('|');
      const uk = bar === -1 ? line : line.slice(0, bar);
      assert.ok(!pinned.has(uk), `duplicate ${uk}`);
      pinned.set(uk, { category, id: bar === -1 ? undefined : Number(line.slice(bar + 1)) });
    }
  }
  assert.equal(pinned.size, entries.length);
  for (const entry of entries) {
    assert.deepEqual(pinned.get(entry.uk), { category: entry.category, id: entry.arasaacId });
  }
});

test('refuses a label that would break the line format', () => {
  assert.throws(() => buildPins([{ uk: 'a|b', category: 'food' }]), /not allowed/);
});

test('words without a picture are written without an id, and apostrophes are escaped', () => {
  const output = renderPins([
    { uk: "м'яч", category: 'toys', arasaacId: 5, en: [] },
    { uk: 'без картинки', category: 'toys', en: [] },
  ]);
  assert.match(output, /'м\\'яч\|5',/);
  assert.match(output, /'без картинки',/);
});
