import type { ContentEdit } from './content-edit';
import { type PictureSwap, swapPicture } from './picture-swap';

export const FITZGERALD_GROUPS = ['people', 'actions', 'nouns', 'emotions', 'requests'] as const;
export type FitzgeraldGroup = (typeof FITZGERALD_GROUPS)[number];

export const GRID_SIZES = ['2×2', '2×3', '3×3', '3×4', '4×4', '4×6'] as const;
export type GridSize = (typeof GRID_SIZES)[number];

export interface TalkCell {
  symbolId: string;
  label: string;
  group?: FitzgeraldGroup;
  /** The teacher's own recording of this word (stored in the `recordings` table). */
  recordingId?: string;
}

export interface TalkBoard {
  id: string;
  title: string;
  size: GridSize;
  /** Visible rectangle first, then hidden positions, each in row-major order. */
  cells: (TalkCell | null)[];
  sound: boolean;
  sentence: boolean;
  createdAt: number;
  updatedAt: number;
  contentEdit?: ContentEdit;
}

// Include hidden cells so resizing cannot bring back a deleted symbol.
export function talkBoardUsesSymbol(board: TalkBoard, symbolId: string): boolean {
  return board.cells.some((cell) => cell?.symbolId === symbolId);
}

export function clearTalkBoardSymbol(board: TalkBoard, symbolId: string, now: number): TalkBoard {
  return {
    ...board,
    cells: board.cells.map((cell) => (cell?.symbolId === symbolId ? null : cell)),
    updatedAt: Math.max(now, board.updatedAt + 1),
  };
}

export function swapTalkBoardPicture(board: TalkBoard, swap: PictureSwap): TalkBoard {
  return { ...board, cells: board.cells.map((cell) => cell && swapPicture(cell, swap)) };
}

export function grid(size: GridSize) {
  const [rows, columns] = size.split('×').map(Number);
  return { rows, columns, count: rows * columns };
}

export function resizeCells(board: TalkBoard, size: GridSize): TalkBoard['cells'] {
  const from = grid(board.size);
  const to = grid(size);
  // The sizes are nested. Array length identifies the largest rectangle stored,
  // including legacy boards with a visible prefix and a retained tail.
  const stored = GRID_SIZES.map(grid).find(({ count }) => count >= board.cells.length)!;
  const cells = Array(Math.max(stored.count, to.count)).fill(null);
  let oldHidden = from.count;
  let newHidden = to.count;
  for (let row = 0; row < stored.rows; row++) {
    for (let col = 0; col < stored.columns; col++) {
      const source = row < from.rows && col < from.columns ? row * from.columns + col : oldHidden++;
      const target = row < to.rows && col < to.columns ? row * to.columns + col : newHidden++;
      cells[target] = board.cells[source] ?? null;
    }
  }
  return cells;
}

export function newlyHidden(board: TalkBoard, size: GridSize): number {
  const from = grid(board.size);
  const to = grid(size);
  return board.cells
    .slice(0, from.count)
    .filter(
      (cell, index) =>
        cell && (index >= to.rows * from.columns || index % from.columns >= to.columns),
    ).length;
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
          (cell.group === undefined || FITZGERALD_GROUPS.includes(cell.group)) &&
          (cell.recordingId === undefined ||
            (typeof cell.recordingId === 'string' && !!cell.recordingId))),
    )
  );
}
