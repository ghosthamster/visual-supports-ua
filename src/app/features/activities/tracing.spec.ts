import { describe, expect, it } from 'vitest';
import {
  BODY_HEIGHT,
  clampRows,
  fitRow,
  FONT_SIZE,
  layoutTracing,
  MAX_WORD_LENGTH,
  MAX_WORDS,
  maxRows,
  METRICS,
  MIN_FONT,
  parseWords,
  rowChoices,
  rowHeightFor,
  ruling,
  stripWidth,
  tracingText,
  wordWidthEm,
} from './tracing';

describe('typed words', () => {
  it('splits on lines, commas and semicolons and keeps Ukrainian letters', () => {
    expect(parseWords('мама, тато;\nґанок\r\nєнот,  їжак\nйод')).toEqual([
      'мама',
      'тато',
      'ґанок',
      'єнот',
      'їжак',
      'йод',
    ]);
  });

  it('turns every kind of apostrophe into ’ and drops other characters', () => {
    expect(parseWords("п'ять\nмʼята\nзв`язок\nб’є\nabc 123 !?*")).toEqual([
      'п’ять',
      'м’ята',
      'зв’язок',
      'б’є',
      '123',
    ]);
  });

  it('keeps phrases with hyphens and collapses spaces, skips blanks and duplicates', () => {
    expect(parseWords('  синьо-жовтий   прапор \n\n,;\nМама\nмама')).toEqual([
      'синьо-жовтий прапор',
      'Мама',
    ]);
  });

  it('limits the number and the length of the words', () => {
    const many = Array.from({ length: 30 }, (_, i) => 'а'.repeat(i + 1)).join('\n');
    expect(parseWords(many)).toHaveLength(MAX_WORDS);
    expect(parseWords('б'.repeat(100))[0]).toHaveLength(MAX_WORD_LENGTH);
  });

  it('applies the letter case chosen for the worksheet or by the app', () => {
    expect(tracingText('Їжак', 'upper', 'lower')).toBe('ЇЖАК');
    expect(tracingText('Їжак', 'lower', 'upper')).toBe('їжак');
    expect(tracingText('Їжак', 'app', 'upper')).toBe('ЇЖАК');
    expect(tracingText('Їжак', 'app', 'lower')).toBe('їжак');
    expect(tracingText('Їжак', 'app', 'asTyped')).toBe('Їжак');
  });
});

describe('word width', () => {
  it('grows with every letter and is wider in capitals', () => {
    expect(wordWidthEm('')).toBe(0);
    expect(wordWidthEm('мама')).toBeGreaterThan(wordWidthEm('ма'));
    expect(wordWidthEm('МАМА')).toBeGreaterThan(wordWidthEm('мама'));
  });

  it('knows every letter of the Ukrainian alphabet, in both cases', () => {
    const alphabet = 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя';
    for (const text of [alphabet, alphabet.toLocaleUpperCase('uk-UA')]) {
      for (const ch of text) {
        // An unknown character costs the most: no real letter should need that much.
        expect(wordWidthEm(ch)).toBeLessThan(wordWidthEm('ё'));
      }
    }
  });
});

describe('fitting a word on a ruled line', () => {
  const width = 140;

  it('lays out the model and all copies without overlap inside the line', () => {
    for (const text of ['мама', 'їжак', 'щука', 'ЩУКА', 'ґанок', 'будинок']) {
      for (const copies of [2, 3, 4]) {
        const fit = fitRow(text, 16, width, copies);
        expect(fit, text).toBeDefined();
        const { font, slots } = fit!;
        const wordWidth = wordWidthEm(text) * font;
        expect(slots).toHaveLength(fit!.copies + 1);
        expect(font).toBeLessThanOrEqual(16);
        expect(font).toBeGreaterThanOrEqual(MIN_FONT);
        expect(slots[0]).toBe(0);
        for (let i = 1; i < slots.length; i++) {
          expect(slots[i] - slots[i - 1], text).toBeGreaterThanOrEqual(wordWidth + 5.9);
        }
        expect(slots[slots.length - 1] + wordWidth, text).toBeLessThanOrEqual(width + 1e-9);
      }
    }
  });

  it('keeps the full size for a short word and shrinks a long one', () => {
    expect(fitRow('ох', 16, width, 3)).toMatchObject({ font: 16, copies: 3 });
    const long = fitRow('перевзутися', 16, width, 3)!;
    expect(long.font).toBeLessThan(16);
  });

  it('drops copies before the letters get too small, and gives up on very long words', () => {
    const fit = fitRow('прогулянка', 16, 100, 4)!;
    expect(fit.copies).toBeLessThan(4);
    expect(fit.font).toBeGreaterThanOrEqual(MIN_FONT);
    expect(fitRow('перекваліфікація', 16, 60, 2)).toBeUndefined();
    expect(fitRow('', 16, width, 3)).toBeUndefined();
  });
});

describe('ruling', () => {
  it('keeps accents, ascenders and descenders inside the row', () => {
    for (const font of [6.5, 11, 16]) {
      const pitch = rowHeightFor(font) + 3;
      const { baseline, middle, top } = ruling(font, pitch);
      expect(baseline - METRICS.accent * font).toBeGreaterThanOrEqual(0);
      expect(baseline + METRICS.descender * font).toBeLessThanOrEqual(pitch);
      expect(middle).toBeCloseTo(baseline - METRICS.x * font);
      expect(top).toBeCloseTo(baseline - METRICS.top * font);
      expect(top).toBeLessThan(middle);
      expect(middle).toBeLessThan(baseline);
    }
  });

  it('offers only row counts that fit the page for the letter size', () => {
    for (const size of ['large', 'medium'] as const) {
      expect(maxRows(size) * rowHeightFor(FONT_SIZE[size])).toBeLessThanOrEqual(BODY_HEIGHT);
      expect(rowChoices(size).every((rows) => rows <= maxRows(size))).toBe(true);
    }
    expect(maxRows('medium')).toBeGreaterThan(maxRows('large'));
    expect(rowChoices('large')).toContain(5);
  });
});

describe('lines per sheet', () => {
  it('moves to the closest offered number that fits', () => {
    expect(clampRows(5, 'large')).toBe(5);
    expect(clampRows(12, 'large')).toBe(8);
    expect(clampRows(9, 'large')).toBe(8);
    expect(clampRows(12, 'medium')).toBe(12);
    expect(clampRows(11, 'medium')).toBe(10);
    expect(clampRows(1, 'large')).toBe(3);
  });
});

describe('tracing layout', () => {
  const options = { size: 'large', rows: 5, copies: 3, showPicture: true } as const;
  const entry = (text: string, picture?: string) => ({ text, picture });

  it('needs at least one word', () => {
    expect(layoutTracing([], options)).toHaveProperty('hint');
  });

  it('puts one word on every line and fills the sheets in order', () => {
    const words = ['мама', 'тато', 'баба', 'дід', 'кіт', 'сад', 'лис'].map((w) => entry(w));
    const layout = layoutTracing(words, options);
    if ('hint' in layout) throw new Error(layout.hint);
    expect(layout.pages.map((page) => page.rows.length)).toEqual([5, 2]);
    expect(layout.pages.flatMap((page) => page.rows.map((row) => row.text))).toEqual(
      words.map((word) => word.text),
    );
    for (const page of layout.pages) {
      expect(page.pitch * options.rows).toBeCloseTo(BODY_HEIGHT);
      for (const row of page.rows) {
        expect(row.slots[0]).toBeGreaterThanOrEqual(1);
        expect(row.copies).toBe(3);
        expect(row.baseline + METRICS.descender * row.font).toBeLessThanOrEqual(page.pitch);
      }
    }
    expect(layout.shortened).toBe(0);
  });

  it('keeps the picture column only when pictures are shown and some word has one', () => {
    const withPicture = [entry('мама', 'a'), entry('тато')];
    const shown = layoutTracing(withPicture, options);
    const hidden = layoutTracing(withPicture, { ...options, showPicture: false });
    const none = layoutTracing([entry('мама')], options);
    if ('hint' in shown || 'hint' in hidden || 'hint' in none) throw new Error('hint');
    expect(shown.pages[0].pictureColumn).toBe(true);
    expect(shown.pages[0].width).toBe(stripWidth(true));
    expect(shown.pages[0].rows.map((row) => row.picture)).toEqual(['a', undefined]);
    expect(hidden.pages[0].pictureColumn).toBe(false);
    expect(hidden.pages[0].width).toBe(stripWidth(false));
    expect(hidden.pages[0].rows.every((row) => row.picture === undefined)).toBe(true);
    expect(none.pages[0].pictureColumn).toBe(false);
  });

  it('never asks for more lines than the letter size allows', () => {
    const layout = layoutTracing([entry('мама')], { ...options, rows: 12 });
    if ('hint' in layout) throw new Error(layout.hint);
    expect(layout.pages[0].pitch).toBeGreaterThanOrEqual(rowHeightFor(FONT_SIZE.large));
  });

  it('counts the words that got fewer copies, and names a word that cannot fit', () => {
    const shortened = layoutTracing([entry('мама'), entry('перевзутися')], {
      ...options,
      copies: 4,
    });
    if ('hint' in shortened) throw new Error(shortened.hint);
    expect(shortened.shortened).toBeGreaterThan(0);
    const impossible = layoutTracing([entry('ш'.repeat(24))], options);
    expect(impossible).toHaveProperty('hint');
    if ('hint' in impossible) expect(impossible.hint).toContain('ш'.repeat(24));
  });
});
