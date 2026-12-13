import { describe, expect, it } from 'vitest';
import {
  clearPassportSymbol,
  emptyPassportSections,
  MAX_PASSPORT_ITEMS_PER_SECTION,
  passportItemText,
  passportLabel,
  passportSymbolIds,
  passportUsesSymbol,
  PASSPORT_SECTIONS,
  type Passport,
  validPassport,
} from './passport';

function passport(overrides: Partial<Passport> = {}): Passport {
  return {
    id: 'p1',
    name: 'Марійка',
    age: '7 років',
    photoId: 'photo:1',
    sections: {
      ...emptyPassportSections(),
      likes: [
        { text: 'Музика', symbolId: 'arasaac:1' },
        { text: '', symbolId: 'arasaac:2' },
      ],
      important: [{ text: 'Алергія на арахіс', symbolId: null }],
    },
    createdAt: 1,
    updatedAt: 10,
    ...overrides,
  };
}

describe('passport model', () => {
  it('has the seven agreed headings, each with a readable colour band', () => {
    expect(PASSPORT_SECTIONS.map((section) => section.title)).toEqual([
      'Я спілкуюся так',
      'Мені подобається',
      'Мені не подобається / мене засмучує',
      'Що мені допомагає заспокоїтися',
      'Як зрозуміти, що мені погано',
      'Важливо знати',
    ]);
    expect(new Set(PASSPORT_SECTIONS.map((section) => section.color)).size).toBe(6);
  });

  it('validates passports and rejects malformed ones', () => {
    expect(validPassport(passport())).toBe(true);
    expect(validPassport(passport({ name: '' }))).toBe(true);
    for (const patch of [
      { name: 'я'.repeat(61) },
      { age: 'a'.repeat(21) },
      { photoId: '  ' },
      { updatedAt: Number.NaN },
      { sections: undefined as never },
      { sections: { ...emptyPassportSections(), likes: 'x' as never } },
      {
        sections: {
          ...emptyPassportSections(),
          likes: Array.from({ length: MAX_PASSPORT_ITEMS_PER_SECTION + 1 }, () => ({
            text: 'a',
            symbolId: null,
          })),
        },
      },
      { sections: { ...emptyPassportSections(), likes: [{ text: 5 as never, symbolId: null }] } },
      { sections: { ...emptyPassportSections(), likes: [{ text: 'a', symbolId: '' }] } },
    ]) {
      expect(validPassport(passport(patch))).toBe(false);
    }
  });

  it('names a passport without a name and falls back to the picture label for an item', () => {
    expect(passportLabel(passport({ name: '  ' }))).toBe('Без імені');
    const item = { text: '  ', symbolId: 'arasaac:2' };
    expect(passportItemText(item, new Map([['arasaac:2', 'гойдалка']]))).toBe('гойдалка');
    expect(passportItemText(item)).toBe('');
    expect(passportItemText({ text: ' Музика ', symbolId: null })).toBe('Музика');
  });

  it('finds, and clears, every use of a symbol without touching the text', () => {
    const original = passport();
    expect(passportSymbolIds(original)).toEqual(['photo:1', 'arasaac:1', 'arasaac:2']);
    expect(passportUsesSymbol(original, 'photo:1')).toBe(true);
    expect(passportUsesSymbol(original, 'arasaac:9')).toBe(false);

    const cleared = clearPassportSymbol(clearPassportSymbol(original, 'photo:1', 5), 'arasaac:1', 5);
    expect(cleared.photoId).toBeNull();
    expect(cleared.sections.likes).toEqual([
      { text: 'Музика', symbolId: null },
      { text: '', symbolId: 'arasaac:2' },
    ]);
    expect(clearPassportSymbol(original, 'arasaac:1', 5).updatedAt).toBe(original.updatedAt + 1);
    expect(clearPassportSymbol(original, 'arasaac:1', 500).updatedAt).toBe(500);
    expect(original.photoId).toBe('photo:1');
  });
});
