import { Board, BoardType } from '../../core/models';

/** All geometry is in mm. Leave room for crop marks, the attribution and printer rounding. */
export const STRIP_WIDTH_MM = 160;
export const STRIP_GAP_MM = 4;
export const STRIP_SHEET_BODY_MM = 250;
export const STRIP_HEIGHT_MM: Record<Exclude<BoardType, 'week'>, number> = {
  schedule: 45,
  firstThen: 80,
  choice: 65,
  token: 50,
};
const STRIP_INNER_WIDTH_MM = STRIP_WIDTH_MM - 6;
const TOKEN_CUTOUT_HEIGHT_MM = 25;
const STEPS_PER_STRIP = 5;

// A4 landscape, inside the 277 × 188 mm print sheet.
export const WB_BODY_WIDTH_MM = 268;
export const WB_BODY_HEIGHT_MM = 156;
export const WB_MIN_CARD_MM = 55;

interface CardGrid {
  cols: number;
  cardMm: number;
}

/** One complete board, part of a schedule, or a group of pieces to cut out. */
export interface PrintPanel extends CardGrid {
  kind: BoardType | 'cards' | 'token-cutouts';
  heightMm: number;
  gapMm: number;
  header: string;
  headerMm: number;
  /** Original item indices keep the numbers of the steps across sheets. -1 denotes the reward. */
  indices: number[];
  tokens?: number[];
  rewardMm?: number;
  part?: { number: number; total: number };
}

export interface FormatPageSpec {
  key: string;
  board: Board;
  kind: 'strips' | 'whiteboard';
  panels: PrintPanel[];
}

const floorHalf = (value: number) => Math.max(0, Math.floor(value * 2) / 2);
const indices = (count: number) => Array.from({ length: count }, (_, i) => i);

function hasHeadings(board: Board): boolean {
  return board.type === 'firstThen' || board.items.some((item) => item.heading?.trim());
}

/** A heading above the square body occupies 15% of the card width plus 1 mm. */
function fitHeight(height: number, headings: boolean): number {
  return headings ? (height - 1) / 1.15 : height;
}

/** Choose the grid giving the largest cards that fit in both dimensions. */
function fitCards(
  count: number,
  width: number,
  height: number,
  gap: number,
  headings: boolean,
): CardGrid {
  const total = Math.max(1, count);
  let best = { cols: 1, cardMm: 0 };
  for (let cols = 1; cols <= total; cols++) {
    const rows = Math.ceil(total / cols);
    const byWidth = (width - (cols - 1) * gap) / cols;
    const byHeight = fitHeight((height - (rows - 1) * gap) / rows, headings);
    const cardMm = floorHalf(Math.min(byWidth, byHeight));
    if (cardMm > best.cardMm) best = { cols, cardMm };
  }
  return best;
}

function title(board: Board): string {
  if (board.header?.trim()) return board.header.trim();
  switch (board.type) {
    case 'week':
    case 'schedule':
      return board.title.trim();
    case 'choice':
      return 'Я хочу…';
    case 'token':
      return 'Я працюю на…';
    case 'firstThen':
      return '';
  }
}

/** Each token board gets a matching set of pieces. Cutouts never exceed their slots. */
function tokenPanels(
  board: Board,
  panel: PrintPanel,
  width: number,
  height: number,
  strip: boolean,
): PrintPanel[] {
  const count = board.style.tokenCount || board.items.length || 5;
  const tokens = indices(count);
  const rewardMm = strip ? 38 : 100;
  const gapMm = strip ? 3 : 6;
  const grid = fitCards(count, width - rewardMm - (strip ? 4 : 10), height, gapMm, false);
  const cutHeight = strip ? TOKEN_CUTOUT_HEIGHT_MM : WB_BODY_HEIGHT_MM;
  const cutHeader = strip ? 0 : 16;
  const cutGap = strip ? 2 : 6;
  const cut = fitCards(count, width, cutHeight - cutHeader - (strip ? 5 : 0), cutGap, false);
  return [
    { ...panel, ...grid, indices: [-1], tokens, gapMm, rewardMm },
    {
      kind: 'token-cutouts',
      heightMm: cutHeight,
      header: strip ? '' : `Жетони для вирізання (${count} шт.)`,
      headerMm: cutHeader,
      gapMm: cutGap,
      indices: [],
      tokens,
      cols: cut.cols,
      cardMm: Math.min(grid.cardMm, cut.cardMm),
    },
  ];
}

function boardPanels(board: Board, strip: boolean): PrintPanel[] {
  if (board.type === 'week') return [];
  const count = board.items.length;
  const width = strip ? STRIP_INNER_WIDTH_MM : WB_BODY_WIDTH_MM;
  const heightMm = strip ? STRIP_HEIGHT_MM[board.type] : WB_BODY_HEIGHT_MM;
  const header = title(board);
  const hasHeader = header || (strip && board.type === 'schedule');
  const headerHeight = board.type === 'schedule' ? 12 : 16;
  const headerMm = hasHeader ? (strip ? 6 : headerHeight) : 0;
  const height = heightMm - (strip ? 5 : 0) - headerMm;
  const panel: PrintPanel = {
    kind: board.type,
    heightMm,
    header,
    headerMm,
    indices: indices(count),
    gapMm: strip ? 3 : 6,
    cardMm: 0,
    cols: 1,
  };
  switch (board.type) {
    case 'token':
      return tokenPanels(board, panel, width, height, strip);
    case 'firstThen': {
      // Arrow plus clearance on both sides between steps.
      const gapMm = strip ? 10 : 20;
      const cols = Math.max(1, count);
      const cardMm = floorHalf(
        Math.min((width - (cols - 1) * gapMm) / cols, fitHeight(height, true)),
      );
      return [{ ...panel, cols, cardMm, gapMm }];
    }
    case 'choice':
      return [{ ...panel, ...fitCards(count, width, height, panel.gapMm, hasHeadings(board)) }];
    case 'schedule': {
      const headings = hasHeadings(board);
      const gapMm = strip ? 2 : 6;
      // Balance the pages so the last one isn't left with a single small card.
      const maxCols = Math.floor((width + gapMm) / (WB_MIN_CARD_MM + gapMm));
      const minHeight = headings ? WB_MIN_CARD_MM * 1.15 + 1 : WB_MIN_CARD_MM;
      const rows = (h: number) => Math.max(1, Math.floor((h + gapMm) / (minHeight + gapMm)));
      const footer = !strip && count > maxCols * rows(height) ? 8 : 0;
      const capacity = strip ? STEPS_PER_STRIP : maxCols * rows(height - footer);
      const total = Math.max(1, Math.ceil(count / capacity));
      const perPart = Math.ceil(count / total);
      const grid = fitCards(perPart, width, height - footer, gapMm, headings);
      return indices(total).map((i) => ({
        ...panel,
        ...grid,
        gapMm,
        indices: panel.indices.slice(i * perPart, (i + 1) * perPart),
        part: total > 1 ? { number: i + 1, total } : undefined,
      }));
    }
  }
}

/** A copy includes every part of a long schedule and all token cutouts. */
export function workbookMaxCopies(board: Board): number {
  return board.type === 'week' ? 0 : copiesThatFit(boardPanels(board, true));
}

function copiesThatFit(panels: PrintPanel[]): number {
  const height = panels.reduce((sum, panel) => sum + panel.heightMm + STRIP_GAP_MM, 0);
  return Math.max(1, Math.floor((STRIP_SHEET_BODY_MM + STRIP_GAP_MM) / height));
}

function workbookSheets(board: Board): PrintPanel[][] {
  const panels = boardPanels(board, true);
  const max = copiesThatFit(panels);
  const copies = Math.min(max, Math.max(1, board.style.printCopies ?? max));
  const sheets: PrintPanel[][] = [[]];
  let used = 0;
  for (let copy = 0; copy < copies; copy++) {
    for (const panel of panels) {
      if (used + panel.heightMm > STRIP_SHEET_BODY_MM) {
        sheets.push([]);
        used = 0;
      }
      sheets[sheets.length - 1].push(panel);
      used += panel.heightMm + STRIP_GAP_MM;
    }
  }
  return sheets;
}

export function printableCards(board: Board): number[] {
  if (board.type === 'token') return board.reward?.symbolId ? [-1] : [];
  return board.items.flatMap((item, i) => (item.symbolId ? [i] : []));
}

function whiteboardPanels(board: Board): PrintPanel[] {
  const mode = board.style.printCardMode ?? 'board';
  const cards = printableCards(board);
  if (mode === 'board' || !cards.length) return boardPanels(board, false);
  const perSheet = mode === 'cards2' ? 2 : 1;
  const gapMm = 12;
  const total = Math.ceil(cards.length / perSheet);
  const height = WB_BODY_HEIGHT_MM - (total > 1 ? 8 : 0);
  const grid = fitCards(perSheet, WB_BODY_WIDTH_MM, height, gapMm, hasHeadings(board));
  return indices(total).map((i) => ({
    ...grid,
    kind: 'cards',
    heightMm: WB_BODY_HEIGHT_MM,
    gapMm,
    header: '',
    headerMm: 0,
    indices: cards.slice(i * perSheet, (i + 1) * perSheet),
    part: total > 1 ? { number: i + 1, total } : undefined,
  }));
}

export function formatPages(board: Board): FormatPageSpec[] | null {
  if (board.type === 'week') return null; // Always one dedicated A4 landscape sheet.
  const format = board.style.printFormat;
  if (!format || format === 'a4') return null;
  const workbook = format === 'workbook';
  const sheets = workbook ? workbookSheets(board) : whiteboardPanels(board).map((panel) => [panel]);
  return sheets.map((panels, i) => ({
    key: `${board.id}:${format}:${i}`,
    board,
    kind: workbook ? 'strips' : 'whiteboard',
    panels,
  }));
}
