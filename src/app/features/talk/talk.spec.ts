import { grid, GRID_SIZES, newlyHidden, resizeCells, TalkBoard } from '../../core/talk-board';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { SentenceStrip } from './talk-show';
import { starter, TOPICS } from './topics';

describe('talk grids', () => {
  it('only warns for filled cells leaving view and keeps every position on repeated resizes', () => {
    expect(GRID_SIZES.map((size) => grid(size).count)).toEqual([4, 6, 9, 12, 16, 24]);
    const cells = resizeCells([], '4×6');
    cells[5] = { symbolId: 'p', label: 'пити', group: 'actions' };
    cells[23] = { symbolId: 'q', label: 'ще' };
    const board: TalkBoard = {
      id: 'a',
      title: 'А',
      size: '4×6',
      cells,
      sound: false,
      sentence: true,
      createdAt: 0,
      updatedAt: 0,
    };
    expect(newlyHidden(board, '2×2')).toBe(2);
    const smaller = { ...board, size: '2×3' as const, cells: resizeCells(cells, '2×3') };
    expect(newlyHidden(smaller, '2×2')).toBe(1);
    expect(newlyHidden(smaller, '3×4')).toBe(0);
    expect(resizeCells(resizeCells(smaller.cells, '2×2'), '4×6')).toEqual(cells);
  });

  it.each(TOPICS)('uses pinned vocabulary for $title', (topic) => {
    const { pictures, cells } = starter(topic);
    expect(cells).toHaveLength(12);
    expect(new Set(cells.map((cell) => cell.symbolId)).size).toBe(12);
    for (const [i, cell] of cells.entries()) {
      expect(pictures[i].id).toBe(cell.symbolId);
      expect(VOCABULARY_UK.some((word) => 'arasaac:' + word.arasaacId === cell.symbolId)).toBe(
        true,
      );
      expect(cell.group).toBeTruthy();
    }
  });
});

describe('sentence strip', () => {
  it('keeps repeated words in order, tracks selection, then clears both', () => {
    const strip = new SentenceStrip();
    strip.tap(1, 'я хочу', true);
    strip.tap(4, 'ще', true);
    strip.tap(4, 'ще', true);
    expect(strip.text()).toBe('я хочу ще ще');
    expect(strip.selected()).toBe(4);
    strip.clear();
    expect(strip.text()).toBe('');
    expect(strip.selected()).toBeNull();
  });

  it('only displays the last word without collection', () => {
    const strip = new SentenceStrip();
    strip.tap(1, 'я', false);
    strip.tap(4, 'хочу', false);
    expect(strip.text()).toBe('хочу');
  });
});
