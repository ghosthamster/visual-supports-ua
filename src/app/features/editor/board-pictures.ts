import type { Board, BoardItem } from '../../core/models';

/** Every picture a board refers to, a token of the teacher's own choice included. */
export function boardSymbolIds(board: Board): Set<string> {
  const ids = new Set<string>();
  for (const item of [...board.items, board.reward]) {
    if (item?.symbolId) ids.add(item.symbolId);
  }
  const shape = board.style.tokenShape;
  if (shape && shape !== 'star' && shape !== 'smiley') ids.add(shape);
  return ids;
}

/** The board as it is drawn: a card whose picture was deleted is an empty place. */
export function withEmptySlots(board: Board, missing: (item: BoardItem) => boolean): Board {
  const slot = (item: BoardItem) =>
    missing(item) ? { ...item, symbolId: null, label: undefined, done: false } : item;
  return { ...board, items: board.items.map(slot), reward: board.reward && slot(board.reward) };
}
