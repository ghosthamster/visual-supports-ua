import { describe, expect, it } from 'vitest';
import { findPin, VOCABULARY_PINS } from './vocabulary-pins';
import { VOCABULARY_UK } from './vocabulary-uk';

describe('vocabulary pins (the slim dictionary index)', () => {
  it('has exactly the words, pictures and categories of the full dictionary', () => {
    const byCategory = (entries: readonly { uk: string; arasaacId?: number; category: string }[]) =>
      [...entries]
        .map(({ uk, arasaacId, category }) => `${category}|${uk}|${arasaacId ?? ''}`)
        .sort();
    expect(byCategory(VOCABULARY_PINS)).toEqual(byCategory(VOCABULARY_UK));
  });

  it('keeps the dictionary order within each category', () => {
    for (const category of new Set(VOCABULARY_UK.map((entry) => entry.category))) {
      const pins = VOCABULARY_PINS.filter((pin) => pin.category === category).map((p) => p.uk);
      const entries = VOCABULARY_UK.filter((e) => e.category === category).map((e) => e.uk);
      expect(pins).toEqual(entries);
    }
  });

  it('resolves exact labels only, and never carries aliases or search terms', () => {
    const wash = VOCABULARY_UK.find((entry) => entry.aliases?.length && entry.arasaacId)!;
    expect(findPin(wash.uk)).toEqual({
      uk: wash.uk,
      arasaacId: wash.arasaacId,
      category: wash.category,
    });
    expect(findPin(wash.aliases![0])).toBeUndefined();
    expect(Object.keys(findPin(wash.uk)!)).not.toContain('en');
  });
});
