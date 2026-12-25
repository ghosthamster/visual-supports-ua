import { Board, PaperSize, SymbolSize } from '../../core/models';
import { normalizeFontName } from './board-ui.types';
import { fitLabel, labelLines, type LabelFit } from './label-fit';
import { formatPages, FormatPageSpec } from './print-formats';

/** Physical sheet sizes in portrait, in mm. */
export const PAPER_PAGE_MM: Record<PaperSize, { widthMm: number; heightMm: number }> = {
  a4: { widthMm: 210, heightMm: 297 },
  a5: { widthMm: 148, heightMm: 210 },
  a3: { widthMm: 297, heightMm: 420 },
};

export const PAPER_LABEL: Record<PaperSize, string> = { a4: 'A4', a5: 'A5', a3: 'A3' };

/** `@page` margin on every sheet, whatever its size. */
export const PRINT_PAGE_MARGIN_MM = 10;

/**
 * Printable box of a sheet that the whole board layout is designed for: A4 portrait,
 * 210 × 297 mm minus 10 mm margins, and a 2 mm safety buffer in height. Every constant below
 * (symbol sizes, widths, heights) is in these A4 mm.
 */
export const SHEET_DESIGN_MM = { widthMm: 190, heightMm: 275 };

/** Safety buffer (mm) kept free below the sheet so printer rounding never adds a blank page. */
const PAPER_SAFETY_MM = 2;

/**
 * The paper a board is printed on. Only the plain sheet format honours the choice: workbook
 * strips and the whiteboard landscape sheet are A4 by design.
 */
export function boardPaper(board: Board): PaperSize {
  if (board.type === 'week') return 'a4';
  const format = board.style.printFormat;
  return !format || format === 'a4' ? (board.style.paperSize ?? 'a4') : 'a4';
}

/**
 * Factor between the A4 design and a paper size: the layout is computed once in A4 mm (so the
 * same cards land on the same page for every paper) and the finished sheet is scaled to fit the
 * printable area of the chosen paper. Rounded down, so a sheet never overflows its page.
 */
export function paperScale(paper: PaperSize): number {
  const { widthMm, heightMm } = PAPER_PAGE_MM[paper];
  const byWidth = (widthMm - 2 * PRINT_PAGE_MARGIN_MM) / SHEET_DESIGN_MM.widthMm;
  const byHeight =
    (heightMm - 2 * PRINT_PAGE_MARGIN_MM - PAPER_SAFETY_MM) / SHEET_DESIGN_MM.heightMm;
  return Math.floor(Math.min(byWidth, byHeight) * 1000) / 1000;
}

/** Printed width of a symbol card in mm on the board's paper. */
export function printedSymbolMm(board: Board): number {
  const { cardMm, effectiveSize, scale } = computeBoardPrintLayout(board);
  return Math.round((cardMm ?? SIZE_PRINT_MM[effectiveSize]) * scale * 10) / 10;
}

const SIZE_ORDER: readonly SymbolSize[] = ['S', 'M', 'L', 'XL'];

const SIZE_PRINT_MM: Record<SymbolSize, number> = {
  S: 35,
  M: 48,
  L: 64,
  XL: 80,
};

const HEADING_EXTRA_MM: Record<SymbolSize, number> = {
  S: 7.5,
  M: 8.5,
  L: 10.5,
  XL: 12,
};

/**
 * Usable inner width inside a board container on an A4 portrait sheet:
 * 210mm page - 20mm page margins = 190mm sheet
 * - 4mm sheet inner horizontal padding (2mm × 2)
 * - 9mm board horizontal padding (4.5mm × 2)
 * - 2.4mm high-contrast border (1.2mm × 2)
 * = 174.6mm -> conservative budget 174mm.
 */
export const PRINT_BOARD_INNER_WIDTH_MM = 174;

/**
 * Usable vertical space for items inside a board on one A4 portrait sheet:
 * 297mm page - 20mm margins = 277mm; sheet height 275mm (2mm safety buffer)
 * - 15mm attribution footer & gap
 * - 2mm top sheet padding
 * - 11.4mm board padding + border
 * - 14mm board header + gap
 * = 232.6mm -> conservative budget 224mm.
 */
export const PRINT_BOARD_ITEMS_HEIGHT_MM = 224;

export interface ScheduleSliceSpec {
  start: number;
  end: number;
  pageIndex: number;
  pageCount: number;
  showPocket: boolean;
}

export type BoardPrintPageSpec =
  | FormatPageSpec
  | {
      key: string;
      board: Board;
      kind: 'week' | 'firstThen' | 'choice' | 'token' | 'token-board' | 'token-cutouts';
    }
  | {
      key: string;
      board: Board;
      kind: 'schedule';
      slice: ScheduleSliceSpec;
      columns: number;
    };

export interface BoardPrintLayout {
  /** Sheet size the pages are printed on (always A4 for workbook and whiteboard formats). */
  paper: PaperSize;
  /** Scale of the A4-designed sheet on that paper; 1 for A4. */
  scale: number;
  requestedSize: SymbolSize;
  effectiveSize: SymbolSize;
  wasScaledDown: boolean;
  /** Card width in A4 mm when it is not one of the S/M/L/XL sizes. */
  cardMm?: number;
  /** Number of columns used in print for grid-based layouts (choice / horizontal schedule). */
  columns: number;
  /** A schedule put on one sheet at the teacher's choice: numbered rows, whatever its direction. */
  oneSheet?: boolean;
  /** Whether print layout reflows items into multiple rows compared to screen single-row layout. */
  wasReflowed: boolean;
  /** Ukrainian teacher-facing hint shown in edit mode when print layout adjusts size or rows. */
  hintUk: string | null;
  pages: BoardPrintPageSpec[];
}

/** The part of a layout that does not depend on the paper. */
type SheetLayout = Omit<BoardPrintLayout, 'paper' | 'scale'>;

function largestFittingSize(
  requested: SymbolSize,
  fits: (size: SymbolSize) => boolean,
): SymbolSize {
  const startIdx = SIZE_ORDER.indexOf(requested);
  for (let i = startIdx; i >= 0; i--) {
    const candidate = SIZE_ORDER[i];
    if (fits(candidate)) {
      return candidate;
    }
  }
  return 'S';
}

function hasAnyHeading(board: Board): boolean {
  return board.items.some((item) => Boolean(item.heading?.trim()));
}

/** Inner height of a first-then board on one sheet, with room to spare for a longer attribution. */
const FIRST_THEN_HEIGHT_MM = 240;
/** The arrow between stacked cards, with the gaps around it (first-then-board.scss). */
const FIRST_THEN_ARROW_MM = 14;
const HEADER_GAP_MM = 4;
const HEADER_MAX_PT = 18;
const HEADER_LINE_MM_PER_PT = (1.2 * 25.4) / 72;

/** The line above a first-then board, sized to fit whole. */
export function firstThenHeader(board: Board): LabelFit | null {
  const header = board.header?.trim();
  if (!header) return null;
  return fitLabel(header, {
    widthMm: PRINT_BOARD_INNER_WIDTH_MM,
    font: normalizeFontName(board.style.fontFamily),
    maxPt: HEADER_MAX_PT,
    lines: 2,
  });
}

/** First-then cards one above the other, as large as the portrait sheet allows. */
function computeFilledFirstThen(board: Board): SheetLayout {
  const count = Math.max(board.items.length, 1);
  const header = firstThenHeader(board);
  const headerMm = header ? header.lines * header.pt * HEADER_LINE_MM_PER_PT + HEADER_GAP_MM : 0;
  const cardsMm = FIRST_THEN_HEIGHT_MM - headerMm - (count - 1) * FIRST_THEN_ARROW_MM;
  // The heading above the square card takes 15 % of its width plus 1 mm.
  const cardMm = Math.floor(Math.min(cardsMm / count - 1, PRINT_BOARD_INNER_WIDTH_MM) / 1.15);
  const { symbolSize } = board.style;
  const realMm = Math.round(cardMm * paperScale(boardPaper(board)));
  return {
    requestedSize: symbolSize,
    effectiveSize: symbolSize,
    wasScaledDown: false,
    cardMm,
    columns: 1,
    wasReflowed: true,
    hintUk: `Для друку картки займають увесь аркуш (по ${realMm} мм)`,
    pages: [{ key: `${board.id}:0`, board, kind: 'firstThen' }],
  };
}

function computeFirstThenLayout(board: Board): SheetLayout {
  if (board.style.fitSheet !== false) return computeFilledFirstThen(board);
  const requestedSize = board.style.symbolSize;
  const count = Math.max(board.items.length, 1);
  // Each arrow is 6mm + 2mm gap on each side = 10mm between cards.
  const arrowOverhead = Math.max(count - 1, 0) * 10;

  const effectiveSize = largestFittingSize(
    requestedSize,
    (size) => count * SIZE_PRINT_MM[size] + arrowOverhead <= PRINT_BOARD_INNER_WIDTH_MM,
  );
  const wasScaledDown = effectiveSize !== requestedSize;

  return {
    requestedSize,
    effectiveSize,
    wasScaledDown,
    columns: count,
    wasReflowed: false,
    hintUk: wasScaledDown
      ? `Для друку розмір зменшено до ${effectiveSize}, щоб усе вмістилося`
      : null,
    pages: [{ key: `${board.id}:0`, board, kind: 'firstThen' }],
  };
}

function computeChoiceLayout(board: Board): SheetLayout {
  const requestedSize = board.style.symbolSize;
  const count = Math.max(board.items.length, 1);
  // Each choice cell in print has a dashed cut border: 1.5mm padding × 2 + 0.4mm border × 2 = 3.8mm.
  const cellExtraMm = 3.8;
  const gapMm = 3;

  const fitsCols = (cols: number, size: SymbolSize): boolean =>
    cols * (SIZE_PRINT_MM[size] + cellExtraMm) + Math.max(cols - 1, 0) * gapMm <=
    PRINT_BOARD_INNER_WIDTH_MM;

  let columns: number;
  let wasReflowed = false;
  if (count === 3) {
    if (fitsCols(3, requestedSize)) {
      columns = 3;
    } else {
      // Reflow 3 L/XL cards into 2 columns (2 + 1) so teachers keep full card size without clipping.
      columns = 2;
      wasReflowed = true;
    }
  } else {
    columns = Math.min(count, 2);
  }

  const effectiveSize = largestFittingSize(requestedSize, (size) => fitsCols(columns, size));
  const wasScaledDown = effectiveSize !== requestedSize;

  let hintUk: string | null = null;
  if (wasScaledDown) {
    hintUk = `Для друку розмір зменшено до ${effectiveSize}, щоб усе вмістилося`;
  } else if (wasReflowed) {
    hintUk = `Для друку 3 варіанти розміщено у 2 ряди, щоб картки ${effectiveSize} вмістилися`;
  }

  return {
    requestedSize,
    effectiveSize,
    wasScaledDown,
    columns,
    wasReflowed,
    hintUk,
    pages: [{ key: `${board.id}:0`, board, kind: 'choice' }],
  };
}

const SCHEDULE_COLUMN_GAP_MM = 6;
/** The «Готово» pocket under a schedule printed in rows. */
const SCHEDULE_POCKET_MM = 32;

/** Grid of numbered steps in rows: how many fit across, and the height of one row. */
function scheduleGrid(board: Board, size: SymbolSize): { columns: number; rowHeightMm: number } {
  const cardMm = SIZE_PRINT_MM[size];
  const fitting = Math.floor(
    (PRINT_BOARD_INNER_WIDTH_MM + SCHEDULE_COLUMN_GAP_MM) / (cardMm + SCHEDULE_COLUMN_GAP_MM),
  );
  const cardHeightMm = cardMm + (hasAnyHeading(board) ? HEADING_EXTRA_MM[size] : 0);
  return {
    columns: Math.min(Math.max(board.items.length, 1), Math.max(1, fitting)),
    // Step badge (~6mm) + gap (1.5mm) + card + row divider and gap (6mm).
    rowHeightMm: 7.5 + cardHeightMm + 6,
  };
}

/** Every step on one sheet, in rows, with the largest cards up to the board's own size. */
function computeOneSheetSchedule(board: Board): SheetLayout | null {
  const requestedSize = board.style.symbolSize;
  const count = board.items.length;
  const showPocket = Boolean(board.style.showDoneColumn);
  const heightMm = PRINT_BOARD_ITEMS_HEIGHT_MM - (showPocket ? SCHEDULE_POCKET_MM : 0);
  const effectiveSize = largestFittingSize(requestedSize, (size) => {
    const { columns, rowHeightMm } = scheduleGrid(board, size);
    return Math.ceil(count / columns) * rowHeightMm <= heightMm;
  });
  const { columns, rowHeightMm } = scheduleGrid(board, effectiveSize);
  if (Math.ceil(count / columns) * rowHeightMm > heightMm) return null;
  const wasScaledDown = effectiveSize !== requestedSize;
  return {
    requestedSize,
    effectiveSize,
    wasScaledDown,
    oneSheet: true,
    columns,
    wasReflowed: true,
    hintUk:
      'Для друку всі кроки розміщено рядами на одному аркуші' +
      (wasScaledDown ? `, картки зменшено до ${effectiveSize}` : ''),
    pages: [
      {
        key: `${board.id}:fit`,
        board,
        kind: 'schedule',
        columns,
        slice: { start: 0, end: count, pageIndex: 0, pageCount: 1, showPocket },
      },
    ],
  };
}

/** The one-sheet layout of a schedule that otherwise takes several sheets; null when no use. */
export function oneSheetSchedule(board: Board): BoardPrintLayout | null {
  if (board.type !== 'schedule') return null;
  const own = { ...board, style: { ...board.style, fitSheet: false } };
  if (computeBoardPrintLayout(own).pages.length < 2) return null;
  const layout = computeOneSheetSchedule(board);
  const paper = boardPaper(board);
  return layout && { ...layout, paper, scale: paperScale(paper) };
}

function computeScheduleLayout(board: Board, paper: string): SheetLayout {
  if (board.style.fitSheet) {
    const oneSheet = oneSheetSchedule(board);
    if (oneSheet) return oneSheet;
  }
  const requestedSize = board.style.symbolSize;
  const orientation = board.style.orientation ?? 'vertical';
  const showDoneColumn = Boolean(board.style.showDoneColumn);
  const count = board.items.length;
  const withHeadings = hasAnyHeading(board);
  const cardMm = SIZE_PRINT_MM[requestedSize];
  const cardHeightMm = cardMm + (withHeadings ? HEADING_EXTRA_MM[requestedSize] : 0);

  if (orientation === 'vertical') {
    const colHeaderOverhead = showDoneColumn ? 9 : 0;
    const availableHeight = PRINT_BOARD_ITEMS_HEIGHT_MM - colHeaderOverhead;
    // Cut divider (~4.5mm) + vertical list gaps (3mm) between rows.
    const dividerOverhead = 7.5;
    const rowsPerPage = Math.max(
      1,
      Math.floor((availableHeight + dividerOverhead) / (cardHeightMm + dividerOverhead)),
    );

    const totalPages = Math.max(1, Math.ceil(count / rowsPerPage));
    const pages: BoardPrintPageSpec[] = [];
    for (let p = 0; p < totalPages; p++) {
      const start = p * rowsPerPage;
      const end = Math.min(count, start + rowsPerPage);
      pages.push({
        key: `${board.id}:v:${p}`,
        board,
        kind: 'schedule',
        columns: 1,
        slice: {
          start,
          end,
          pageIndex: p,
          pageCount: totalPages,
          showPocket: false,
        },
      });
    }

    const hintUk =
      totalPages > 1
        ? `Для друку розклад поділено на ${totalPages} арк. ${paper}, щоб картки ${requestedSize} не обрізалися`
        : null;

    return {
      requestedSize,
      effectiveSize: requestedSize,
      wasScaledDown: false,
      columns: 1,
      wasReflowed: totalPages > 1,
      hintUk,
      pages,
    };
  }

  // Horizontal schedule: reflow into rows that fit PRINT_BOARD_INNER_WIDTH_MM and paginate cleanly.
  const { columns, rowHeightMm } = scheduleGrid(board, requestedSize);
  const wasReflowed = count > columns;
  const pocketHeightMm = showDoneColumn ? SCHEDULE_POCKET_MM : 0;
  const fullPageRows = Math.max(1, Math.floor(PRINT_BOARD_ITEMS_HEIGHT_MM / rowHeightMm));
  const lastPageRows = Math.max(
    1,
    Math.floor((PRINT_BOARD_ITEMS_HEIGHT_MM - pocketHeightMm) / rowHeightMm),
  );

  const slices: { start: number; end: number }[] = [];
  let cursor = 0;
  const fullCapacity = fullPageRows * columns;
  const lastCapacity = lastPageRows * columns;
  while (cursor < count) {
    const remaining = count - cursor;
    if (remaining <= lastCapacity) {
      slices.push({ start: cursor, end: count });
      cursor = count;
    } else if (remaining <= fullCapacity && showDoneColumn) {
      // Split so the final sheet has room for both its row(s) and the "Готово" pocket.
      const take = Math.max(columns, remaining - lastCapacity);
      slices.push({ start: cursor, end: cursor + take });
      cursor += take;
    } else {
      const take = Math.min(remaining, fullCapacity);
      slices.push({ start: cursor, end: cursor + take });
      cursor += take;
    }
  }
  if (slices.length === 0) {
    slices.push({ start: 0, end: 0 });
  }

  const totalPages = slices.length;
  const pages: BoardPrintPageSpec[] = slices.map((slice, p) => ({
    key: `${board.id}:h:${p}`,
    board,
    kind: 'schedule',
    columns,
    slice: {
      start: slice.start,
      end: slice.end,
      pageIndex: p,
      pageCount: totalPages,
      showPocket: showDoneColumn && p === totalPages - 1,
    },
  }));

  let hintUk: string | null = null;
  if (totalPages > 1) {
    hintUk = `Для друку кроки розміщено по ${columns} у ряд на ${totalPages} арк. ${paper}, щоб усе вмістилося`;
  } else if (wasReflowed) {
    hintUk = `Для друку кроки розміщено по ${columns} у ряд, щоб усе вмістилося`;
  }

  return {
    requestedSize,
    effectiveSize: requestedSize,
    wasScaledDown: false,
    columns,
    wasReflowed,
    hintUk,
    pages,
  };
}

/** Height in mm that a token board and its pieces may take together on one sheet. */
const TOKEN_SHEET_HEIGHT_MM = 255;
/** The heading of a token board: `--text-xl`. */
const TOKEN_HEADER_PT = 20.25;
/** Label sizes on A4, the same as in symbol-card.scss. */
const LABEL_PRINT_PT: Record<SymbolSize, number> = { S: 8.5, M: 10.5, L: 13, XL: 15 };

/**
 * Whether the board and its pieces fit on one sheet at their full size. Ten tokens with
 * an XL reward, or a smaller one with a very long label, do not: both the reward and the pieces
 * keep their size, because teachers reuse them.
 */
function tokensFitOneSheet(board: Board): boolean {
  const { symbolSize, fontFamily, labelPosition, tokenCount } = board.style;
  const count = tokenCount || board.items.length || 5;
  const font = normalizeFontName(fontFamily);
  const lines = (text: string, widthMm: number, pt: number) =>
    Math.min(labelLines(text, font, widthMm, pt), 5);
  const headerMm = 10.2 * lines(board.header?.trim() || 'Я працюю на…', 172, TOKEN_HEADER_PT);
  // The picture's own word is not known here, so two lines are kept for it.
  const word = board.reward?.label?.trim().toLocaleUpperCase('uk-UA');
  const labelPt = LABEL_PRINT_PT[symbolSize];
  const wordLines = word ? lines(word, SIZE_PRINT_MM[symbolSize] - 6, labelPt) : 2;
  const labelMm = labelPosition === 'none' ? 0 : (wordLines * labelPt * 1.15 * 25.4) / 72;
  const rewardMm = SIZE_PRINT_MM[symbolSize] + labelMm + 2;
  const rows = Math.ceil(count / 5);
  const slotsMm = count === 3 ? 32 : rows * 32 - 4;
  const piecesMm = 10 + rows * 34 - 3;
  // Frame and padding, and the gaps between the parts.
  const spaceMm = 12 + 3 + 5 + 4;
  return headerMm + rewardMm + slotsMm + piecesMm + spaceMm <= TOKEN_SHEET_HEIGHT_MM;
}

function computeTokenLayout(board: Board): SheetLayout {
  const requestedSize = board.style.symbolSize;
  return {
    requestedSize,
    effectiveSize: requestedSize,
    wasScaledDown: false,
    columns: 5,
    wasReflowed: false,
    hintUk: null,
    pages: tokensFitOneSheet(board)
      ? [{ key: `${board.id}:token`, board, kind: 'token' }]
      : [
          { key: `${board.id}:board`, board, kind: 'token-board' },
          { key: `${board.id}:cutouts`, board, kind: 'token-cutouts' },
        ],
  };
}

function computeSheetLayout(board: Board): SheetLayout {
  switch (board.type) {
    case 'week':
      return {
        requestedSize: board.style.symbolSize,
        effectiveSize: board.style.symbolSize,
        wasScaledDown: false,
        wasReflowed: false,
        columns: board.days!.length,
        hintUk:
          'Друк на одному аркуші A4 в альбомній орієнтації. Розмір карток залежить від кількості занять.',
        pages: [{ key: board.id + ':week', board, kind: 'week' }],
      };
    case 'firstThen':
      return computeFirstThenLayout(board);
    case 'choice':
      return computeChoiceLayout(board);
    case 'schedule':
      return computeScheduleLayout(board, PAPER_LABEL[boardPaper(board)]);
    case 'token':
      return computeTokenLayout(board);
  }
}

/**
 * Pages and hints for a board. The layout is always worked out in A4 mm; `paper` and `scale`
 * say how the finished sheets are fitted onto the chosen paper.
 */
export function computeBoardPrintLayout(board: Board): BoardPrintLayout {
  const paper = boardPaper(board);
  const layout = computeSheetLayout(board);
  const { printFormat } = board.style;
  // The hints are about the plain sheet. The strip and «Для дошки» have their own layouts.
  if (printFormat && printFormat !== 'a4') layout.hintUk = null;
  return { ...layout, paper, scale: paperScale(paper) };
}

export function buildBoardsPrintPages(boards: readonly Board[]): BoardPrintPageSpec[] {
  return boards.flatMap((board) => formatPages(board) ?? computeBoardPrintLayout(board).pages);
}

/**
 * Whether ticks or a choice of show mode are on the paper. Only the plain sheet draws them: strips,
 * the «Для дошки» format, weeks and token boards always print as new.
 */
export function printsTicks(board: Board): boolean {
  return (
    board.type !== 'week' &&
    board.type !== 'token' &&
    (board.style.printFormat ?? 'a4') === 'a4' &&
    board.items.some((item) => item.done && !!item.symbolId)
  );
}

/** Weekly boards and the «Для дошки» format print on A4 landscape; everything else is portrait. */
export function isLandscapeBoard(board: Board): boolean {
  return board.type === 'week' || board.style.printFormat === 'whiteboard';
}

/** «1 аркуш», «2 аркуші», «5 аркушів». */
export function sheetCountLabel(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} аркушів`;
  if (mod10 === 1) return `${count} аркуш`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} аркуші`;
  return `${count} аркушів`;
}
