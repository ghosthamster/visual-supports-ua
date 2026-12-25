import type { BoardItem } from '../../../core/models';
import {
  CARD_INSET_MM,
  GAP_MM,
  layOutMyDay,
  myDaySteps,
  type MyDayLayout,
  type MyDayStep,
} from './my-day-layout';

const card = (symbolId: string | null, more: Partial<BoardItem> = {}): BoardItem => ({
  symbolId,
  done: false,
  ...more,
});
const steps = (count: number, text = 'мити руки'): MyDayStep[] =>
  Array.from({ length: count }, (_, i) => ({ number: i + 1, symbolId: 'a', text }));
const perSheet = ({ pages }: MyDayLayout) => pages.map(({ cards }) => cards.length);

describe('myDaySteps', () => {
  it('leaves out empty places and uses the words, headings and letters of the board', () => {
    const items = [card('a', { heading: ' 8:30 ', label: ' снідати ' }), card(null), card('b')];
    expect(myDaySteps(items, { b: 'гуляти' }, 'upper')).toEqual([
      { number: 1, symbolId: 'a', text: '8:30 · СНІДАТИ' },
      { number: 2, symbolId: 'b', text: 'ГУЛЯТИ' },
    ]);
  });

  it('tells of this day: a cancelled step has no number, its replacement has one', () => {
    const items = [card('a', { cancelled: true }), card('b', { replaces: true }), card('c')];
    expect(myDaySteps(items, {}, 'asTyped').map(({ number }) => number)).toEqual([null, 1, 2]);
  });
});

describe('layOutMyDay', () => {
  it('puts the longest schedule of the editor on one sheet, more steps on a second', () => {
    expect(perSheet(layOutMyDay(steps(3), 'ARASAAC'))).toEqual([3]);
    expect(perSheet(layOutMyDay(steps(8), 'ARASAAC'))).toEqual([8]);
    expect(perSheet(layOutMyDay(steps(10), 'ARASAAC'))).toEqual([10]);
    expect(perSheet(layOutMyDay(steps(14), 'ARASAAC'))).toEqual([8, 6]);
  });

  it('keeps every step once and in order, with large pictures and the end on the last sheet', () => {
    for (let count = 1; count <= 45; count++) {
      const { pages, pictureMm, cardMm, columns } = layOutMyDay(steps(count), 'ARASAAC');
      expect(pages.flatMap(({ cards }) => cards.map(({ number }) => number))).toEqual(
        steps(count).map(({ number }) => number),
      );
      expect(pages.every(({ cards }) => cards.length > 0)).toBe(true);
      expect(pictureMm).toBeGreaterThanOrEqual(28);
      expect(pictureMm).toBeLessThanOrEqual(cardMm - CARD_INSET_MM);
      expect(pages.at(-1)!.likedMm).toBeGreaterThanOrEqual(38 - 1e-6);
      expect(pages.slice(0, -1).every(({ likedMm }) => likedMm === 0)).toBe(true);
      for (const { cards } of pages)
        expect(Math.ceil(cards.length / columns) * (cardMm + GAP_MM) - GAP_MM).toBeLessThan(239);
    }
  });

  it('makes a long word smaller, and all cards higher only for a text that needs it', () => {
    const [word] = layOutMyDay(steps(8, 'СІЛЬСЬКОГОСПОДАРСЬКИЙ'), '').pages[0].cards;
    expect(word.pt).toBeLessThan(12);
    expect(word.pt).toBeGreaterThanOrEqual(7);
    const usual = layOutMyDay(steps(10), '');
    const long = layOutMyDay([...steps(9), ...steps(1, 'одягнути теплу куртку '.repeat(8))], '');
    expect(long.cardMm).toBeGreaterThan(usual.cardMm);
    expect(long.pages.length).toBeGreaterThan(1);
  });

  it('gives a long caption the free lines of its card before it makes the letters smaller', () => {
    const text = '8:30 · ОДЯГНУТИ ТЕПЛУ ЗИМОВУ КУРТКУ, ШАПКУ, ШАРФ І РУКАВИЦІ';
    for (const font of ['Nunito', 'Andika']) {
      const [card] = layOutMyDay(steps(8, text), 'ARASAAC', font).pages[0].cards;
      expect(card.pt).toBeGreaterThanOrEqual(10);
    }
  });

  it('ends also with a text that fits on no sheet', () => {
    const { pages } = layOutMyDay(steps(3, 'а'.repeat(3000)), 'ARASAAC');
    expect(pages).toHaveLength(3);
  });
});
