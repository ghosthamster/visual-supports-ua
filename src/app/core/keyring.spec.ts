import { describe, expect, it } from 'vitest';
import {
  clearKeyringSymbol,
  KEYRING_SET_DEFAULTS,
  type KeyringSet,
  keyringSetUsesSymbol,
  MAX_KEYRING_CARDS,
  MAX_KEYRING_LABEL_LENGTH,
  validKeyringSet,
} from './keyring';

function makeSet(overrides: Partial<KeyringSet> = {}): KeyringSet {
  return {
    ...KEYRING_SET_DEFAULTS,
    id: 'set-1',
    title: 'Мої прохання',
    cards: [
      { id: 'a', symbolId: 'arasaac:1', label: 'Пити' },
      { id: 'b', symbolId: null, label: 'Стоп' },
    ],
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

describe('keyring set model', () => {
  it('accepts a normal set, an empty set and every option', () => {
    expect(validKeyringSet(makeSet())).toBe(true);
    expect(validKeyringSet(makeSet({ cards: [] }))).toBe(true);
    for (const size of ['S', 'M', 'L'] as const) {
      for (const sides of ['single', 'duplex', 'fold'] as const) {
        for (const holeCorner of ['tl', 'tr', 'bl', 'br', 'none'] as const) {
          expect(validKeyringSet(makeSet({ size, sides, holeCorner }))).toBe(true);
        }
      }
    }
  });

  it.each<[string, Partial<KeyringSet>]>([
    ['an empty title', { title: '  ' }],
    ['a long title', { title: 'я'.repeat(61) }],
    ['an unknown size', { size: 'XL' as never }],
    ['an unknown label position', { labelPosition: 'left' as never }],
    ['an unknown letter case', { letterCase: 'title' as never }],
    ['an unknown font', { fontFamily: 'Comic' as never }],
    ['an unknown hole corner', { holeCorner: 'center' as never }],
    ['an unknown sides mode', { sides: 'triple' as never }],
    ['a non-boolean rounded flag', { rounded: 'yes' as never }],
    ['a missing revision', { updatedAt: undefined as never }],
    ['an empty label', { cards: [{ id: 'a', symbolId: null, label: ' ' }] }],
    [
      'a long label',
      { cards: [{ id: 'a', symbolId: null, label: 'я'.repeat(MAX_KEYRING_LABEL_LENGTH + 1) }] },
    ],
    ['an empty symbol id', { cards: [{ id: 'a', symbolId: ' ', label: 'Так' }] }],
    ['a card without an id', { cards: [{ id: '', symbolId: null, label: 'Так' }] }],
    [
      'duplicate card ids',
      {
        cards: [
          { id: 'a', symbolId: null, label: 'Так' },
          { id: 'a', symbolId: null, label: 'Ні' },
        ],
      },
    ],
    [
      'too many cards',
      {
        cards: Array.from({ length: MAX_KEYRING_CARDS + 1 }, (_, i) => ({
          id: `c${i}`,
          symbolId: null,
          label: 'Так',
        })),
      },
    ],
  ])('rejects %s', (_name, overrides) => {
    expect(validKeyringSet(makeSet(overrides))).toBe(false);
  });

  it('finds a symbol and clears it while keeping the card and its label', () => {
    const set = makeSet();
    expect(keyringSetUsesSymbol(set, 'arasaac:1')).toBe(true);
    expect(keyringSetUsesSymbol(set, 'arasaac:2')).toBe(false);
    const cleared = clearKeyringSymbol(set, 'arasaac:1', 1);
    expect(cleared.cards).toEqual([
      { id: 'a', symbolId: null, label: 'Пити' },
      { id: 'b', symbolId: null, label: 'Стоп' },
    ]);
    // The revision always moves forward, even with a clock that is behind.
    expect(cleared.updatedAt).toBe(3);
    expect(validKeyringSet(cleared)).toBe(true);
  });
});
