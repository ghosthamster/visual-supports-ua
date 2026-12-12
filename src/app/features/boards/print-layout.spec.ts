import { Board, SymbolSize } from '../../core/models';
import {
  formatPages,
  workbookMaxCopies,
  STRIP_GAP_MM,
  STRIP_SHEET_BODY_MM,
  STRIP_WIDTH_MM,
  WB_BODY_HEIGHT_MM,
  WB_BODY_WIDTH_MM,
  WB_MIN_CARD_MM,
} from './print-formats';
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

describe('board print formats', () => {
  it('keeps the original portrait layout as the default and for explicit A4', () => {
    const board = makeBoard('schedule', 10, 'L');
    const original = computeBoardPrintLayout(board).pages;
    expect(buildBoardsPrintPages([board])).toEqual(original);
    board.style.printFormat = 'a4';
    expect(buildBoardsPrintPages([board])).toEqual(original);
  });

  it.each([
    ['schedule', 5, 45, 5],
    ['schedule', 10, 45, 2],
    ['firstThen', 2, 80, 3],
    ['firstThen', 3, 80, 3],
    ['choice', 4, 65, 3],
    ['token', 10, 50, 3],
  ] as const)(
    'packs complete %s boards (%i items) within the notebook sheet',
    (type, count, height, copies) => {
      const board = makeBoard(type, count, 'XL', { printFormat: 'workbook' });
      expect(STRIP_WIDTH_MM).toBeLessThanOrEqual(160);
      expect(workbookMaxCopies(board)).toBe(copies);
      const pages = formatPages(board)!;
      expect(pages).toHaveLength(1);
      const panels = pages[0].panels;
      const used = panels.reduce((mm, p) => mm + p.heightMm + STRIP_GAP_MM, 0);
      expect(used - STRIP_GAP_MM).toBeLessThanOrEqual(STRIP_SHEET_BODY_MM);
      expect(used + used / copies - STRIP_GAP_MM).toBeGreaterThan(STRIP_SHEET_BODY_MM);
      for (const p of panels.filter((p) => p.kind === type)) {
        expect(p.heightMm).toBe(height);
        expect(p.cardMm * p.cols + p.gapMm * (p.cols - 1)).toBeLessThanOrEqual(154);
      }
      if (type === 'token') {
        expect(panels.filter((p) => p.kind === 'token-cutouts')).toHaveLength(copies);
        expect(panels[1].tokens).toHaveLength(count);
        expect(panels[1].cardMm).toBeLessThanOrEqual(panels[0].cardMm);
      } else {
        const items = Array.from({ length: count }, (_, i) => i);
        expect(panels.flatMap((p) => p.indices)).toEqual(Array(copies).fill(items).flat());
      }
    },
  );

  it('honours a lower copy count and clamps a saved count when the schedule grows', () => {
    const board = makeBoard('schedule', 10, 'M', { printFormat: 'workbook', printCopies: 1 });
    expect(formatPages(board)![0].panels).toHaveLength(2);
    board.style.printCopies = 5;
    const pages = formatPages(board)!;
    expect(pages).toHaveLength(1);
    expect(pages[0].panels).toHaveLength(4);
  });

  it('balances long landscape schedules with continuous numbering and room for headings', () => {
    const board = makeBoard('schedule', 10, 'S', { printFormat: 'whiteboard' });
    board.items[0].heading = 'Ранок';
    const pages = formatPages(board)!;
    expect(pages).toHaveLength(2);
    expect(pages.map((p) => p.panels[0].indices)).toEqual([
      [0, 1, 2, 3, 4],
      [5, 6, 7, 8, 9],
    ]);
    pages.forEach(({ panels: [panel] }, index) => {
      expect(panel.part).toEqual({ number: index + 1, total: 2 });
      expect(panel.cardMm).toBeGreaterThanOrEqual(WB_MIN_CARD_MM);
      const rows = Math.ceil(panel.indices.length / panel.cols);
      expect(
        rows * (panel.cardMm * 1.15 + 1) + (rows - 1) * panel.gapMm + panel.headerMm + 8,
      ).toBeLessThanOrEqual(WB_BODY_HEIGHT_MM);
    });
  });

  it('maximises first-then cards across the landscape width and includes matching token pieces', () => {
    const first = makeBoard('firstThen', 2, 'S', { printFormat: 'whiteboard' });
    const [panel] = formatPages(first)![0].panels;
    expect(panel.cardMm * 2 + panel.gapMm).toBe(WB_BODY_WIDTH_MM);
    const token = makeBoard('token', 5, 'XL', { printFormat: 'whiteboard' });
    const [slots, pieces] = formatPages(token)!.map((page) => page.panels[0]);
    expect(slots.tokens).toHaveLength(5);
    expect(pieces.tokens).toEqual(slots.tokens);
    expect(pieces.cardMm).toBeLessThanOrEqual(slots.cardMm);
  });

  it('prints one or two filled cards per sheet and preserves an odd final step', () => {
    const board = makeBoard('schedule', 4, 'M', {
      printFormat: 'whiteboard',
      printCardMode: 'cards1',
    });
    board.items[1].symbolId = null;
    const cards = () => formatPages(board)!.map((page) => page.panels[0].indices);
    expect(cards()).toEqual([[0], [2], [3]]);
    board.style.printCardMode = 'cards2';
    expect(cards()).toEqual([[0, 2], [3]]);
  });
});
