import { Board, SymbolSize } from '../../core/models';
import { buildBoardsPrintPages, computeBoardPrintLayout } from './print-layout';

function makeBoard(
  type: Board['type'],
  count: number,
  symbolSize: SymbolSize,
  extraStyle: Partial<Board['style']> = {},
): Board {
  return {
    id: `b-${type}-${count}-${symbolSize}`,
    type,
    title: 'Тест',
    items: Array.from({ length: count }, (_, i) => ({
      symbolId: type === 'token' ? null : `sym:${i}`,
      done: false,
    })),
    style: {
      symbolSize,
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: 'Nunito',
      boardColor: '#ffffff',
      highContrast: false,
      ...(type === 'token' ? { tokenCount: count, tokenShape: 'star' } : {}),
      ...extraStyle,
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('computeBoardPrintLayout', () => {
  it('scales down 3-step FirstThen L/XL to M with a Ukrainian hint, keeps 2-step XL as XL', () => {
    const twoXl = computeBoardPrintLayout(makeBoard('firstThen', 2, 'XL'));
    expect(twoXl.effectiveSize).toBe('XL');
    expect(twoXl.wasScaledDown).toBe(false);
    expect(twoXl.hintUk).toBeNull();
    expect(twoXl.pages.length).toBe(1);

    const threeL = computeBoardPrintLayout(makeBoard('firstThen', 3, 'L'));
    expect(threeL.effectiveSize).toBe('M');
    expect(threeL.wasScaledDown).toBe(true);
    expect(threeL.hintUk).toContain('Для друку розмір зменшено до M');

    const threeXl = computeBoardPrintLayout(makeBoard('firstThen', 3, 'XL'));
    expect(threeXl.effectiveSize).toBe('M');
    expect(threeXl.wasScaledDown).toBe(true);

    const threeM = computeBoardPrintLayout(makeBoard('firstThen', 3, 'M'));
    expect(threeM.effectiveSize).toBe('M');
    expect(threeM.wasScaledDown).toBe(false);
  });

  it('reflows 3-option ChoiceBoard L/XL into 2 columns without clipping', () => {
    const threeM = computeBoardPrintLayout(makeBoard('choice', 3, 'M'));
    expect(threeM.columns).toBe(3);
    expect(threeM.wasReflowed).toBe(false);

    const threeL = computeBoardPrintLayout(makeBoard('choice', 3, 'L'));
    expect(threeL.columns).toBe(2);
    expect(threeL.effectiveSize).toBe('L');
    expect(threeL.wasReflowed).toBe(true);
    expect(threeL.hintUk).toContain('2 ряди');

    const fourXl = computeBoardPrintLayout(makeBoard('choice', 4, 'XL'));
    expect(fourXl.columns).toBe(2);
    expect(fourXl.effectiveSize).toBe('XL');
    expect(fourXl.pages.length).toBe(1);
  });

  it('paginates long vertical and horizontal schedules across explicit sheets', () => {
    const vert10L = computeBoardPrintLayout(
      makeBoard('schedule', 10, 'L', { orientation: 'vertical', showDoneColumn: true }),
    );
    expect(vert10L.pages.length).toBeGreaterThan(1);
    const coveredVert = vert10L.pages.reduce(
      (sum, p) => sum + (p.kind === 'schedule' ? p.slice.end - p.slice.start : 0),
      0,
    );
    expect(coveredVert).toBe(10);

    const horiz10Xl = computeBoardPrintLayout(
      makeBoard('schedule', 10, 'XL', { orientation: 'horizontal', showDoneColumn: true }),
    );
    expect(horiz10Xl.columns).toBe(2);
    expect(horiz10Xl.pages.length).toBeGreaterThan(1);
    const pocketPages = horiz10Xl.pages.filter((p) => p.kind === 'schedule' && p.slice.showPocket);
    expect(pocketPages.length).toBe(1);
    expect(horiz10Xl.pages[horiz10Xl.pages.length - 1]).toBe(pocketPages[0]);
  });

  it('splits TokenBoard into 2 explicit sheets (board + cutouts) and starts each board on a new sheet', () => {
    const boards = [
      makeBoard('firstThen', 2, 'L'),
      makeBoard('token', 5, 'M'),
      makeBoard('choice', 4, 'L'),
    ];
    const pages = buildBoardsPrintPages(boards);
    expect(pages.map((p) => p.kind)).toEqual([
      'firstThen',
      'token-board',
      'token-cutouts',
      'choice',
    ]);
  });
});
