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
import {
  boardPaper,
  buildBoardsPrintPages,
  computeBoardPrintLayout,
  oneSheetSchedule,
  PAPER_PAGE_MM,
  paperScale,
  printsTicks,
  PRINT_PAGE_MARGIN_MM,
  printedSymbolMm,
  SHEET_DESIGN_MM,
} from './print-layout';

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

/** A first-then board printed at its own card size. */
const exactFirstThen: typeof makeBoard = (type, count, size, style = {}) =>
  makeBoard(type, count, size, { fitSheet: false, ...style });

describe('computeBoardPrintLayout', () => {
  it('fills the sheet with first-then cards, whatever size the board has', () => {
    const two = computeBoardPrintLayout(makeBoard('firstThen', 2, 'M'));
    expect(two.cardMm).toBeGreaterThan(90);
    expect(computeBoardPrintLayout(makeBoard('firstThen', 2, 'S')).cardMm).toBe(two.cardMm);
    const three = computeBoardPrintLayout(makeBoard('firstThen', 3, 'M'));
    expect(three.cardMm).toBeGreaterThan(55);
    expect(three.hintUk).toContain(`${three.cardMm} мм`);
    const header = { ...makeBoard('firstThen', 2, 'M'), header: 'Після обіду' };
    expect(computeBoardPrintLayout(header).cardMm).toBeLessThan(two.cardMm!);
  });

  it('gives no plain-sheet hint for the strip and «Для дошки»', () => {
    for (const printFormat of ['workbook', 'whiteboard'] as const) {
      const board = makeBoard('firstThen', 2, 'M', { printFormat });
      expect(computeBoardPrintLayout(board).hintUk).toBeNull();
    }
  });

  it('keeps the chosen first-then size when the sheet is not filled', () => {
    const makeBoard = exactFirstThen;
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

  it('prints a token board and its pieces on one sheet while they fit at full size', () => {
    const kinds = (count: number, size: SymbolSize, header?: string) =>
      computeBoardPrintLayout({ ...makeBoard('token', count, size), header }).pages.map(
        (page) => page.kind,
      );
    for (const size of ['S', 'M', 'L', 'XL'] as const) expect(kinds(5, size)).toEqual(['token']);
    expect(kinds(10, 'L')).toEqual(['token']);
    expect(kinds(10, 'XL')).toEqual(['token-board', 'token-cutouts']);
    expect(kinds(10, 'L', 'Дуже довга назва дошки '.repeat(8))).toHaveLength(2);
  });

  it('starts each board on a new sheet', () => {
    const boards = [
      makeBoard('firstThen', 2, 'L'),
      makeBoard('token', 5, 'M'),
      makeBoard('choice', 4, 'L'),
    ];
    const pages = buildBoardsPrintPages(boards);
    expect(pages.map((p) => p.kind)).toEqual(['firstThen', 'token', 'choice']);
  });
});

describe('a schedule on one sheet', () => {
  it('is offered only for schedules that take more', () => {
    expect(oneSheetSchedule(makeBoard('schedule', 4, 'M'))).toBeNull();
    expect(oneSheetSchedule(makeBoard('choice', 4, 'M'))).toBeNull();
    expect(oneSheetSchedule(makeBoard('schedule', 5, 'M'))).toMatchObject({
      effectiveSize: 'M',
      columns: 3,
    });
  });

  it('changes nothing until the teacher asks, and fits every schedule the editor allows', () => {
    for (const size of ['S', 'M', 'L', 'XL'] as const) {
      for (const orientation of ['vertical', 'horizontal'] as const) {
        for (let count = 3; count <= 10; count++) {
          const board = makeBoard('schedule', count, size, { orientation, showDoneColumn: true });
          board.items[0].heading = 'Ранок';
          const own = computeBoardPrintLayout(board);
          expect(own.oneSheet).toBeUndefined();
          board.style.fitSheet = true;
          expect(computeBoardPrintLayout(board).pages).toHaveLength(1);
          if (own.pages.length === 1)
            expect(computeBoardPrintLayout(board).pages).toEqual(own.pages);
        }
      }
    }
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

describe('paper sizes', () => {
  const papers = ['a4', 'a5', 'a3'] as const;

  it('keeps A4 exactly as designed', () => {
    expect(paperScale('a4')).toBe(1);
    const board = makeBoard('firstThen', 3, 'M');
    expect(computeBoardPrintLayout(board)).toMatchObject({ paper: 'a4', scale: 1 });
    board.style.paperSize = 'a4';
    expect(computeBoardPrintLayout(board)).toMatchObject({ paper: 'a4', scale: 1 });
  });

  it('scales the A4-designed sheet to the printable area of A5 and A3', () => {
    expect(paperScale('a5')).toBe(0.673);
    expect(paperScale('a3')).toBe(1.447);
  });

  it.each(papers)('never lets a scaled sheet overflow its %s page', (paper) => {
    const { widthMm, heightMm } = PAPER_PAGE_MM[paper];
    const scale = paperScale(paper);
    expect(SHEET_DESIGN_MM.widthMm * scale).toBeLessThanOrEqual(widthMm - 2 * PRINT_PAGE_MARGIN_MM);
    expect(SHEET_DESIGN_MM.heightMm * scale).toBeLessThanOrEqual(
      heightMm - 2 * PRINT_PAGE_MARGIN_MM,
    );
    // ... and uses most of it, so A3 is really bigger than A4 and A5 is not tiny.
    expect(SHEET_DESIGN_MM.widthMm * scale).toBeGreaterThan(
      (widthMm - 2 * PRINT_PAGE_MARGIN_MM) * 0.98,
    );
  });

  it('scales symbol cards with the paper', () => {
    const base = exactFirstThen('firstThen', 2, 'M');
    expect(printedSymbolMm(base)).toBe(48);
    expect(printedSymbolMm({ ...base, style: { ...base.style, paperSize: 'a5' } })).toBe(32.3);
    expect(printedSymbolMm({ ...base, style: { ...base.style, paperSize: 'a3' } })).toBe(69.5);
  });

  it('puts the same cards on the same sheets whatever the paper', () => {
    for (const type of ['firstThen', 'choice', 'token', 'schedule'] as const) {
      const board = makeBoard(type, type === 'schedule' ? 10 : 3, 'L');
      const [a4, a5, a3] = papers.map((paperSize) =>
        computeBoardPrintLayout({ ...board, style: { ...board.style, paperSize } }),
      );
      for (const other of [a5, a3]) {
        expect(other.pages.map((p) => p.kind)).toEqual(a4.pages.map((p) => p.kind));
        expect(other.columns).toBe(a4.columns);
        expect(other.effectiveSize).toBe(a4.effectiveSize);
      }
      expect([a4.paper, a5.paper, a3.paper]).toEqual(['a4', 'a5', 'a3']);
    }
  });

  it('names the paper in the schedule hints', () => {
    const board = makeBoard('schedule', 10, 'XL', { paperSize: 'a5' });
    expect(computeBoardPrintLayout(board).hintUk).toContain('арк. A5');
    board.style.paperSize = 'a3';
    expect(computeBoardPrintLayout(board).hintUk).toContain('арк. A3');
    board.style.paperSize = undefined;
    expect(computeBoardPrintLayout(board).hintUk).toContain('арк. A4');
  });

  it('ignores the paper for workbook strips and the whiteboard sheet, which are A4 only', () => {
    for (const printFormat of ['workbook', 'whiteboard'] as const) {
      const board = makeBoard('choice', 3, 'M', { printFormat, paperSize: 'a3' });
      expect(boardPaper(board)).toBe('a4');
      expect(computeBoardPrintLayout(board)).toMatchObject({ paper: 'a4', scale: 1 });
      const panels = (b: Board) => formatPages(b)!.map((page) => page.panels);
      expect(panels(board)).toEqual(
        panels({ ...board, style: { ...board.style, paperSize: 'a4' } }),
      );
    }
    const sheet = makeBoard('choice', 3, 'M', { printFormat: 'a4', paperSize: 'a5' });
    expect(boardPaper(sheet)).toBe('a5');
  });
});

describe('printsTicks', () => {
  const ticked = (board: Board): Board => ({
    ...board,
    items: board.items.map((item, i) => ({ ...item, symbolId: 'water', done: i === 0 })),
  });

  it('is true only where a sheet draws something ticked', () => {
    for (const type of ['schedule', 'firstThen', 'choice'] as const) {
      const board = makeBoard(type, 3, 'M');
      expect(printsTicks(ticked(board))).toBe(true);
      expect(printsTicks(board)).toBe(false);
      for (const printFormat of ['workbook', 'whiteboard'] as const)
        expect(printsTicks(ticked(makeBoard(type, 3, 'M', { printFormat })))).toBe(false);
    }
    expect(printsTicks(ticked(makeBoard('token', 5, 'M')))).toBe(false);
    expect(printsTicks({ ...ticked(makeBoard('schedule', 5, 'M')), type: 'week' })).toBe(false);
  });

  it('ignores the tick of a card without a picture', () => {
    const board = makeBoard('schedule', 3, 'M');
    const items = board.items.map((item) => ({ ...item, symbolId: null, done: true }));
    expect(printsTicks({ ...board, items })).toBe(false);
  });
});
