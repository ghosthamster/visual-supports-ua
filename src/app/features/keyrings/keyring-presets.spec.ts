import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppDb } from '../../core/db';
import { MAX_KEYRING_LABEL_LENGTH, validKeyringSet } from '../../core/keyring';
import { KeyringRepository } from '../../core/services/keyring-repository';
import { setupTestDb } from '../../core/services/test-db';
import { resolveVocabularyEntry } from '../card-sets/card-sets.data';
import { buildKeyringPreset, KEYRING_PRESETS, keyringPresetPicture } from './keyring-presets';

/**
 * The picture each starter card uses, pinned: a dictionary change that swaps one of these
 * pictures must be a conscious decision.
 */
const EXPECTED_PICTURES: Record<string, Record<string, number>> = {
  requests: {
    'мені потрібна перерва': 31937,
    допоможи: 32648,
    'піти в туалет': 10177,
    пити: 2276,
    стоп: 8289,
    тихо: 5936,
    так: 31973,
    ні: 31859,
    'мені боляче': 2367,
    'я хочу додому': 2317,
  },
  feelings: {
    'мені весело': 36482,
    сумний: 2606,
    сердитий: 2374,
    наляканий: 2261,
    втомлений: 2314,
    спокійний: 37828,
    здивований: 2574,
    тривожно: 30484,
  },
  rules: {
    слухати: 2381,
    'підняти руку': 9034,
    'сидіти тихо': 39049,
    'спокійні руки': 37314,
    чекати: 39062,
    ділитися: 15361,
  },
};

describe('keyring presets', () => {
  it('are «Мої прохання» (10), «Емоції» (8) and «Правила класу» (6)', () => {
    expect(KEYRING_PRESETS.map((p) => [p.title, p.cards.length])).toEqual([
      ['Мої прохання', 10],
      ['Емоції', 8],
      ['Правила класу', 6],
    ]);
  });

  it('start with the core requests teachers expect', () => {
    const requests = KEYRING_PRESETS.find((p) => p.id === 'requests')!;
    const labels = requests.cards.map((card) => card.label);
    for (const wanted of [
      'Мені потрібна перерва',
      'Допоможіть',
      'Туалет',
      'Пити',
      'Стоп',
      'Тихіше, будь ласка',
      'Так',
      'Ні',
      'Болить',
      'Я хочу додому',
    ]) {
      expect(labels).toContain(wanted);
    }
  });

  for (const preset of KEYRING_PRESETS) {
    describe(preset.title, () => {
      it('resolves every card to a dictionary word with a pinned picture', () => {
        for (const card of preset.cards) {
          const entry = resolveVocabularyEntry(card.word);
          expect(entry, `«${card.word}» is not in the dictionary`).toBeDefined();
          expect(entry?.arasaacId, `«${card.word}» has no pinned picture`).toBeTypeOf('number');
        }
      });

      it('uses the pictures that fit each card', () => {
        const expected = EXPECTED_PICTURES[preset.id];
        expect(Object.keys(expected).sort()).toEqual(preset.cards.map((c) => c.word).sort());
        for (const card of preset.cards) {
          expect(keyringPresetPicture(card.word).sourceId).toBe(String(expected[card.word]));
        }
      });

      it('has short, unique labels and does not repeat a picture', () => {
        const labels = preset.cards.map((card) => card.label);
        expect(new Set(labels).size).toBe(labels.length);
        expect(labels.every((l) => l.trim() && l.length <= MAX_KEYRING_LABEL_LENGTH)).toBe(true);
        const ids = preset.cards.map((card) => keyringPresetPicture(card.word).id);
        expect(new Set(ids).size).toBe(ids.length);
      });

      it('shows a picture on its button', () => {
        expect(preset.cards[preset.previewIndex]).toBeDefined();
      });
    });
  }
});

describe('buildKeyringPreset', () => {
  let db: AppDb;

  beforeEach(() => {
    db = setupTestDb();
  });

  afterEach(async () => {
    await db.delete();
  });

  it.each(KEYRING_PRESETS)('makes a valid, storable set from «$title»', async (preset) => {
    const built = buildKeyringPreset(preset);
    expect(built.cards.map((card) => card.label)).toEqual(preset.cards.map((c) => c.label));
    expect(built.pictures).toHaveLength(preset.cards.length);
    const set = await TestBed.inject(KeyringRepository).create(built);
    expect(validKeyringSet(set)).toBe(true);
    expect(set.title).toBe(preset.title);
    expect(set.cards.every((card) => card.symbolId?.startsWith('arasaac:'))).toBe(true);
    // The pictures are in the library, ready for printing.
    expect(await db.symbols.count()).toBe(preset.cards.length);
  });

  it('refuses a word the dictionary does not have', () => {
    expect(() => keyringPresetPicture('немає такого слова')).toThrow('немає піктограми');
  });
});
