import type { BoardItem } from '../../../core/models';
import { layOutObservation, observationSteps, type ObservationStep } from './observation-layout';

const LONG_WORD = 'сільськогосподарський';
const card = (symbolId: string | null, more: Partial<BoardItem> = {}): BoardItem => ({
  symbolId,
  done: false,
  ...more,
});
const steps = (count: number, text = 'мити руки'): ObservationStep[] =>
  Array.from({ length: count }, (_, i) => ({ number: i + 1, symbolId: 'a', text }));
const lay = (list: ObservationStep[], days: 5 | 10 = 5, title = 'Ранок', attribution = 'ARASAAC') =>
  layOutObservation({ title }, list, days, attribution);

describe('observationSteps', () => {
  it('keeps the order, uses the card’s own words first and leaves out empty places', () => {
    const items = [card('a', { label: ' Мию руки ' }), card(null, { label: 'слово' }), card('b')];
    expect(observationSteps(items, { a: 'мити', b: 'снідати' })).toEqual([
      { number: 1, symbolId: 'a', text: 'Мию руки' },
      { number: 2, symbolId: 'b', text: 'снідати' },
    ]);
  });

  it('keeps the heading the child sees over a step', () => {
    const items = [
      card('a', { heading: ' 8:30 ', label: 'снідати' }),
      card('b', { heading: 'Потім' }),
    ];
    expect(observationSteps(items, {}).map(({ text }) => text)).toEqual([
      '8:30 · снідати',
      'Потім',
    ]);
  });

  it('takes the usual plan: a cancelled step is a step, its replacement is not', () => {
    const items = [card('a', { cancelled: true }), card('b', { replaces: true }), card('c')];
    expect(observationSteps(items, {}).map(({ symbolId }) => symbolId)).toEqual(['a', 'c']);
  });
});

describe('layOutObservation', () => {
  it('puts a short routine on one sheet with a limited number of note lines', () => {
    const { pages } = lay(steps(3));
    expect(pages).toHaveLength(1);
    expect(pages[0].noteLines).toBe(8);
  });

  it('puts the longest schedule of the editor on one sheet, with at least three note lines', () => {
    for (const days of [5, 10] as const) {
      const { pages } = lay(steps(10), days);
      expect(pages).toHaveLength(1);
      expect(pages[0].noteLines).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps every step once and in order, with notes only at the end and never alone', () => {
    for (let count = 1; count <= 45; count++) {
      const { pages } = lay(steps(count));
      expect(pages.flatMap(({ rows }) => rows.map(({ number }) => number))).toEqual(
        steps(count).map(({ number }) => number),
      );
      expect(pages.every(({ rows }) => rows.length > 0)).toBe(true);
      expect(pages.at(-1)!.noteLines).toBeGreaterThanOrEqual(3);
      expect(pages.slice(0, -1).every(({ noteLines }) => noteLines === 0)).toBe(true);
    }
  });

  it('fills the width of the sheet with the columns', () => {
    for (const days of [5, 10] as const) {
      const { stepMm, dayMm } = lay(steps(3), days);
      expect(stepMm + days * dayMm).toBe(186);
    }
  });

  it('makes a long word smaller, and a row higher only for a text that needs it', () => {
    const [word] = lay(steps(1, LONG_WORD), 10).pages[0].rows;
    expect(word.pt).toBeLessThan(12);
    expect(word.pt).toBeGreaterThanOrEqual(7);
    expect(word.heightMm).toBe(16);
    const [text] = lay(steps(1, 'одягнути теплу куртку '.repeat(8)), 10).pages[0].rows;
    expect(text.pt).toBe(9);
    expect(text.heightMm).toBeGreaterThan(16);
    const [endless] = lay(steps(1, 'а'.repeat(120)), 10).pages[0].rows;
    expect(endless.heightMm).toBeGreaterThan(16);
    expect(Number.isFinite(endless.heightMm)).toBe(true);
  });

  it('leaves less room for rows under a long title or a long attribution', () => {
    const lines = (title: string, attribution: string) =>
      lay(steps(9), 5, title, attribution).pages[0].noteLines;
    expect(lines('Ранок', 'довгий підпис '.repeat(60))).toBeLessThan(lines('Ранок', 'ARASAAC'));
    expect(lines('Дуже довга назва '.repeat(60), 'ARASAAC')).toBeLessThan(
      lines('Ранок', 'ARASAAC'),
    );
  });
});
