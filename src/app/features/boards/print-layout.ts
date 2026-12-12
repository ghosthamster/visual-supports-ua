import { Board, SymbolSize } from '../../core/models';
import { formatPages, FormatPageSpec } from './print-formats';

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
      kind: 'firstThen' | 'choice' | 'token-board' | 'token-cutouts';
    }
  | {
      key: string;
      board: Board;
      kind: 'schedule';
      slice: ScheduleSliceSpec;
      columns: number;
    };

export interface BoardPrintLayout {
  requestedSize: SymbolSize;
  effectiveSize: SymbolSize;
  wasScaledDown: boolean;
  /** Number of columns used in print for grid-based layouts (choice / horizontal schedule). */
  columns: number;
  /** Whether print layout reflows items into multiple rows compared to screen single-row layout. */
  wasReflowed: boolean;
  /** Ukrainian teacher-facing hint shown in edit mode when print layout adjusts size or rows. */
  hintUk: string | null;
  pages: BoardPrintPageSpec[];
}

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

function computeFirstThenLayout(board: Board): BoardPrintLayout {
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

function computeChoiceLayout(board: Board): BoardPrintLayout {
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

function computeScheduleLayout(board: Board): BoardPrintLayout {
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
        ? `Для друку розклад поділено на ${totalPages} арк. A4, щоб картки ${requestedSize} не обрізалися`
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
  const colGapMm = 6;
  const maxColsForWidth = Math.max(
    1,
    Math.floor((PRINT_BOARD_INNER_WIDTH_MM + colGapMm) / (cardMm + colGapMm)),
  );
  const columns = Math.min(Math.max(count, 1), maxColsForWidth);
  const wasReflowed = count > columns;

  // Each horizontal row includes step badge (~6mm) + gap (1.5mm) + card height + row divider/gap (6mm).
  const rowHeightMm = 7.5 + cardHeightMm + 6;
  const pocketHeightMm = showDoneColumn ? 32 : 0;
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
    hintUk = `Для друку кроки розміщено по ${columns} у ряд на ${totalPages} арк. A4, щоб усе вмістилося`;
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

function computeTokenLayout(board: Board): BoardPrintLayout {
  const requestedSize = board.style.symbolSize;
  return {
    requestedSize,
    effectiveSize: requestedSize,
    wasScaledDown: false,
    columns: 5,
    wasReflowed: false,
    hintUk: null,
    pages: [
      { key: `${board.id}:board`, board, kind: 'token-board' },
      { key: `${board.id}:cutouts`, board, kind: 'token-cutouts' },
    ],
  };
}

export function computeBoardPrintLayout(board: Board): BoardPrintLayout {
  switch (board.type) {
    case 'firstThen':
      return computeFirstThenLayout(board);
    case 'choice':
      return computeChoiceLayout(board);
    case 'schedule':
      return computeScheduleLayout(board);
    case 'token':
      return computeTokenLayout(board);
  }
}

export function buildBoardsPrintPages(boards: readonly Board[]): BoardPrintPageSpec[] {
  return boards.flatMap((board) => formatPages(board) ?? computeBoardPrintLayout(board).pages);
}
