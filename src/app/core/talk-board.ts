export const FITZGERALD_GROUPS = ['people', 'actions', 'nouns', 'emotions', 'requests'] as const;
export type FitzgeraldGroup = (typeof FITZGERALD_GROUPS)[number];

export const GRID_SIZES = ['2×2', '2×3', '3×3', '3×4', '4×4', '4×6'] as const;
export type GridSize = (typeof GRID_SIZES)[number];

export interface TalkCell {
  symbolId: string;
  label: string;
  group?: FitzgeraldGroup;
}

export interface TalkBoard {
  id: string;
  title: string;
  size: GridSize;
  /** Row-major. Positions beyond the visible size are retained on shrink. */
  cells: (TalkCell | null)[];
  sound: boolean;
  sentence: boolean;
  createdAt: number;
  updatedAt: number;
}

export function grid(size: GridSize) {
  const [rows, columns] = size.split('×').map(Number);
  return { rows, columns, count: rows * columns };
}

export function resizeCells(cells: TalkBoard['cells'], size: GridSize) {
  const count = grid(size).count;
  return Array.from({ length: Math.max(count, cells.length) }, (_, i) => cells[i] ?? null);
}

export function newlyHidden(board: TalkBoard, size: GridSize): number {
  return board.cells.slice(grid(size).count, grid(board.size).count).filter(Boolean).length;
}

export function validTalkBoard(board: TalkBoard): boolean {
  return (
    typeof board.title === 'string' &&
    !!board.title.trim() &&
    GRID_SIZES.includes(board.size) &&
    typeof board.sound === 'boolean' &&
    typeof board.sentence === 'boolean' &&
    Number.isFinite(board.createdAt) &&
    Number.isFinite(board.updatedAt) &&
    Array.isArray(board.cells) &&
    board.cells.length >= grid(board.size).count &&
    board.cells.length <= 24 &&
    board.cells.every(
      (cell) =>
        cell === null ||
        (typeof cell.symbolId === 'string' &&
          !!cell.symbolId.trim() &&
          typeof cell.label === 'string' &&
          !!cell.label.trim() &&
          (cell.group === undefined || FITZGERALD_GROUPS.includes(cell.group))),
    )
  );
}
