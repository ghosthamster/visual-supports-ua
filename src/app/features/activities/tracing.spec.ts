import { describe, expect, it } from 'vitest';
import type { TracingSize } from './activity-config';
import {
  BODY_HEIGHT,
  CAP_HEIGHT,
  cleanLabel,
  clampRows,
  COMFORTABLE_CAP,
  fitLines,
  layoutTracing,
  MAX_WORD_LENGTH,
  MAX_WORDS,
  maxRows,
  METRICS,
  MIN_CAP,
  parseWords,
  rowChoices,
  rowHeightFor,
  ruling,
  stripWidth,
  textWidth,
  TRACING_ADVANCES,
  tracingText,
} from './tracing';

describe('typed words', () => {
  it('splits on lines, commas and semicolons and keeps Ukrainian letters', () => {
    expect(parseWords('мама, тато;\nґанок\r\nєнот,  їжак\nйод').words).toEqual([
      'мама',
      'тато',
      'ґанок',
      'єнот',
      'їжак',
      'йод',
    ]);
  });

  it('turns every kind of apostrophe into ’ and drops other characters', () => {
    expect(parseWords("п'ять\nмʼята\nзв`язок\nб’є\nabc 123 !?*").words).toEqual([
      'п’ять',
      'м’ята',
      'зв’язок',
      'б’є',
      '123',
    ]);
  });

  it('keeps phrases with hyphens and collapses spaces, skips blanks and duplicates', () => {
    expect(parseWords('  синьо-жовтий   прапор \n\n,;\nМама\nмама').words).toEqual([
      'синьо-жовтий прапор',
      'Мама',
    ]);
  });

  it('keeps the accents of letters typed as a base letter and a combining mark', () => {
    const decomposed = 'їжак\nйод\nЇжак'.normalize('NFD');
    expect(decomposed).not.toBe('їжак\nйод\nЇжак');
    expect(parseWords(decomposed).words).toEqual(['їжак', 'йод']);
    expect(parseWords('Україна\nп’ять'.normalize('NFD')).words).toEqual(['Україна', 'п’ять']);
    expect(cleanLabel("м'яч".normalize('NFD'))).toBe('м’яч');
    expect(cleanLabel('Й'.normalize('NFD'))).toBe('Й');
    expect(cleanLabel('  мені   потрібна\tперерва ')).toBe('мені потрібна перерва');
  });

  it('keeps at most 12 words and says how many more there were', () => {
    const many = Array.from({ length: 20 }, (_, i) => 'а'.repeat(i + 1)).join('\n');
    const parsed = parseWords(many);
    expect(parsed.words).toHaveLength(MAX_WORDS);
    expect(parsed.words[0]).toBe('а');
    expect(parsed.omitted).toBe(20 - MAX_WORDS);
    expect(parsed.tooLong).toEqual([]);
    expect(parseWords('мама\nтато')).toEqual({ words: ['мама', 'тато'], tooLong: [], omitted: 0 });
  });

  it('reports a word that is too long instead of cutting it short', () => {
    const long = 'б'.repeat(MAX_WORD_LENGTH + 1);
    const exact = 'в'.repeat(MAX_WORD_LENGTH);
    const parsed = parseWords(long + '\n' + exact + '\nмама');
    expect(parsed.tooLong).toEqual([long]);
    expect(parsed.words).toEqual([exact, 'мама']);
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
  it('knows the font width of the characters that a foreign word may hold', () => {
    // Taken with getBBox from Andika 400 (e2e/activities.e2e.ts checks the whole table).
    expect(TRACING_ADVANCES.get('-')).toBe(420);
    expect(TRACING_ADVANCES.get('’')).toBe(266);
    for (const digit of '0123456789') expect(TRACING_ADVANCES.get(digit)).toBe(586);
  });

  it('grows with every letter and is wider in capitals', () => {
    expect(textWidth('')).toBe(0);
    expect(textWidth('мама')).toBeGreaterThan(textWidth('ма'));
    expect(textWidth('МАМА')).toBeGreaterThan(textWidth('мама'));
    expect(textWidth('Anna')).toBeGreaterThan(textWidth('An'));
  });
});

describe('fitting a word on ruled lines', () => {
  const room = (size: TracingSize, width: number, copies = 3, rows = 5) => ({
    maxCap: CAP_HEIGHT[size],
    comfortable: COMFORTABLE_CAP[size],
    width,
    copies,
    rows,
  });

  it('keeps the words of a line apart, inside it and never below 9 mm', () => {
    const texts = ['а', 'мама', 'щука', 'ЩУКА', 'будинок', '01-02-2026', 'перевзуватися1', 'Anna'];
    for (const text of texts) {
      for (const size of ['large', 'medium'] as const) {
        for (const width of [stripWidth(true) - 2, stripWidth(false) - 2]) {
          for (const copies of [2, 3, 4]) {
            const lines = fitLines(text, room(size, width, copies))!;
            expect(lines, text).toBeDefined();
            expect(lines[0].fit.model).toBe(true);
            expect(lines.reduce((sum, line) => sum + line.fit.copies, 0)).toBeGreaterThan(0);
            for (const { fit } of lines) {
              const word = textWidth(text) * fit.cap;
              expect(fit.cap).toBeGreaterThanOrEqual(MIN_CAP);
              expect(fit.cap).toBeLessThanOrEqual(CAP_HEIGHT[size]);
              expect(fit.slots).toHaveLength(fit.copies + (fit.model ? 1 : 0));
              expect(fit.slots[0]).toBe(0);
              for (let i = 1; i < fit.slots.length; i++) {
                expect(fit.slots[i] - fit.slots[i - 1] - word, text).toBeGreaterThanOrEqual(5.9);
              }
              expect(fit.slots.at(-1)! + word, text).toBeLessThanOrEqual(width + 1e-9);
            }
          }
        }
      }
    }
  });

  it('gives up copies before size: large capitals stay at about 15 mm', () => {
    const [short] = fitLines('кіт', room('large', 178))!;
    expect(short.fit).toMatchObject({ cap: 16, copies: 3, model: true });
    for (const text of ['мама', 'яблуко', 'щітка', 'їжак', 'ґудзик', 'об’єкт', 'джміль']) {
      for (const { fit } of fitLines(text, room('large', 141, 4))!) {
        expect(fit.cap, text).toBeGreaterThanOrEqual(14.5);
      }
    }
  });

  it('puts the copy of a long word on a line of its own, under the model', () => {
    const lines = fitLines('перевзуватися1', room('large', 178))!;
    expect(lines.map(({ text }) => text)).toEqual(['перевзуватися1', 'перевзуватися1']);
    expect(lines.map(({ fit }) => fit.model)).toEqual([true, false]);
    expect(lines.map(({ fit }) => fit.copies)).toEqual([0, 1]);
    expect(lines[0].fit.cap).toBeGreaterThanOrEqual(14.5);
  });

  it('makes letters smaller only as a last resort, and gives up below 9 mm', () => {
    const [line] = fitLines('ш'.repeat(15), room('large', 178))!;
    expect(line.fit.cap).toBeLessThan(14.5);
    expect(line.fit.cap).toBeGreaterThanOrEqual(MIN_CAP);
    expect(fitLines('ш'.repeat(24), room('large', 178))).toBeUndefined();
    expect(fitLines('', room('large', 178))).toBeUndefined();
  });

  it('never takes more lines than a sheet has', () => {
    const phrase = 'мені потрібна велика перерва';
    for (const rows of [3, 4, 5, 8]) {
      expect(fitLines(phrase, room('large', 178, 3, rows))!.length).toBeLessThanOrEqual(rows);
    }
  });
});

describe('ruling', () => {
  it('keeps accents, ascenders and descenders inside the row', () => {
    for (const cap of [9, 10.5, 16]) {
      const pitch = rowHeightFor(cap) + 3;
      const { baseline, middle, top } = ruling(cap, pitch);
      expect(baseline - METRICS.accent * cap).toBeGreaterThanOrEqual(0);
      expect(baseline + METRICS.descender * cap).toBeLessThanOrEqual(pitch);
      expect(middle).toBeCloseTo(baseline - METRICS.x * cap);
      expect(top).toBeCloseTo(baseline - cap);
      expect(top).toBeLessThan(middle);
      expect(middle).toBeLessThan(baseline);
    }
  });

  it('offers only row counts that fit the page for the letter size', () => {
    for (const size of ['large', 'medium'] as const) {
      expect(maxRows(size) * rowHeightFor(CAP_HEIGHT[size])).toBeLessThanOrEqual(BODY_HEIGHT);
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
        expect(row.copies).toBeGreaterThanOrEqual(2);
        expect(row.baseline + METRICS.descender * row.cap).toBeLessThanOrEqual(page.pitch);
      }
    }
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
    expect(layout.pages[0].pitch).toBeGreaterThanOrEqual(rowHeightFor(CAP_HEIGHT.large));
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

  it('suggests what can really help, and never fewer copies', () => {
    const text = 'Ш'.repeat(24);
    const typed = layoutTracing([entry(text, 'p')], { ...options, source: 'text' });
    const listed = layoutTracing([entry(text, 'p')], { ...options, source: 'pictures' });
    const lower = layoutTracing([entry('ш'.repeat(40))], {
      ...options,
      showPicture: false,
      source: 'pictures',
    });
    if (!('hint' in typed) || !('hint' in listed) || !('hint' in lower)) throw new Error('fits');
    for (const { hint } of [typed, listed, lower]) expect(hint).not.toContain('зменште');
    expect(typed.hint).toContain('Показувати малюнок');
    expect(typed.hint).toContain('скоротіть слово');
    expect(typed.hint).toContain('малі літери');
    expect(listed.hint).toContain('Показувати малюнок');
    expect(listed.hint).toContain('приберіть цей малюнок зі списку');
    expect(listed.hint).toContain('малі літери');
    expect(listed.hint).toContain('«Мої слова»');
    // No picture column, and already lowercase: those two tips are not offered.
    expect(lower.hint).not.toContain('Показувати малюнок');
    expect(lower.hint).not.toContain('малі літери');
  });

  it('wraps a long phrase onto several lines and keeps them together on a sheet', () => {
    const phrase = 'мені потрібна перерва';
    const layout = layoutTracing([entry('мама'), entry(phrase, 'p'), entry('тато')], {
      ...options,
      rows: 4,
    });
    if ('hint' in layout) throw new Error(layout.hint);
    const lines = layout.pages.flatMap((page) => page.rows);
    expect(lines.map((line) => line.text).join('|')).toMatch(/^мама\|.+\|тато$/u);
    const wrapped = lines.filter((line) => !['мама', 'тато'].includes(line.text));
    expect(wrapped.length).toBeGreaterThan(1);
    const solid = wrapped.filter((line) => line.model);
    expect(solid.map((line) => line.text).join(' ')).toBe(phrase);
    // The picture stands beside the first line only.
    expect(wrapped.map((line) => line.picture)).toEqual([
      'p',
      ...wrapped.slice(1).map(() => undefined),
    ]);
    for (const line of wrapped) expect(line.cap).toBeGreaterThanOrEqual(MIN_CAP);
    // Four lines per sheet: the phrase does not start on a sheet that has no room for all of it.
    for (const page of layout.pages) {
      expect(page.rows.length).toBeLessThanOrEqual(4);
      const texts = page.rows.map((row) => row.text);
      expect(texts.includes(wrapped[0].text)).toBe(wrapped.every((w) => texts.includes(w.text)));
    }
  });

  it('suggests more lines per sheet when that is what a phrase needs', () => {
    const phrase = 'щщщщщщщщщщщщ ' + 'щщщщщщщщщщщ';
    const at = (rows: number) => layoutTracing([entry(phrase)], { ...options, rows });
    expect(at(3)).toHaveProperty('hint', expect.stringContaining('більше рядків на аркуші'));
    expect(at(4)).toHaveProperty('pages');
  });

  it('writes every word, also one with a character it has no strokes for', () => {
    const layout = layoutTracing([entry('їжак Anna')], options);
    if ('hint' in layout) throw new Error(layout.hint);
    const written = layout.pages[0].rows.map((row) => row.written);
    expect(written.flatMap((row) => row.fontWords.map((word) => word.text))).toContain('Anna');
    expect(written.some((row) => row.strokes.length > 0)).toBe(true);
  });
});
