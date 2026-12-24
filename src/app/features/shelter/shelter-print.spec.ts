import type { Board, Story, SymbolRecord } from '../../core/models';
import { isLandscapeBoard, sheetCountLabel } from '../boards/print-layout';
import { shelterPrintBoard, shelterSheetCount } from './shelter-print';

const board: Board = {
  id: 'b',
  type: 'schedule',
  title: 'Укриття',
  items: [
    { symbolId: 'kept', done: true },
    { symbolId: 'deleted', label: 'Старий напис', done: true },
  ],
  style: {
    symbolSize: 'M',
    labelPosition: 'below',
    letterCase: 'asTyped',
    fontFamily: 'Nunito',
    boardColor: '#ffffff',
    highContrast: false,
    paperSize: 'a3',
  },
  createdAt: 1,
  updatedAt: 1,
};
const records = new Map([['kept', { id: 'kept' } as SymbolRecord]]);
const story = (pages: number): Story => ({
  id: 's',
  title: 'Історія',
  pages: Array.from({ length: pages }, () => ({ symbolIds: [], text: 'Текст.' })),
  style: { fontSize: 'L', letterCase: 'asTyped', fontFamily: 'Nunito' },
  createdAt: 1,
  updatedAt: 1,
});

describe('the shelter print job', () => {
  it('prints an A3 board on A4 and leaves the stored board alone', () => {
    expect(shelterPrintBoard(board, records).style.paperSize).toBe('a4');
    expect(board.style.paperSize).toBe('a3');
  });

  it('empties the place of a deleted picture only', () => {
    expect(shelterPrintBoard(board, records).items).toEqual([
      { symbolId: 'kept', done: true },
      { symbolId: null, label: undefined, done: false },
    ]);
  });

  it('knows which boards print on their side', () => {
    expect(isLandscapeBoard(board)).toBe(false);
    expect(isLandscapeBoard({ ...board, type: 'week' })).toBe(true);
    expect(
      isLandscapeBoard({ ...board, style: { ...board.style, printFormat: 'whiteboard' } }),
    ).toBe(true);
  });

  it('counts sheets by story pages per sheet, and none for an empty slot', () => {
    expect(shelterSheetCount('story1', { story1: story(5) }, 2)).toBe(3);
    expect(shelterSheetCount('story1', { story1: story(5) }, 4)).toBe(2);
    expect(shelterSheetCount('story0', { story1: story(5) }, 2)).toBe(0);
    expect(shelterSheetCount('story0', { story0: story(0) }, 1)).toBe(0);
    expect(shelterSheetCount('board', { board }, 2)).toBe(1);
  });

  it('uses the Ukrainian plural forms', () => {
    expect([1, 2, 5, 11, 21, 22].map(sheetCountLabel)).toEqual([
      '1 аркуш',
      '2 аркуші',
      '5 аркушів',
      '11 аркушів',
      '21 аркуш',
      '22 аркуші',
    ]);
  });
});
