import type { Board, SymbolRecord } from '../../core/models';
import type { ShelterSlot } from '../../core/shelter-pack';
import { buildBoardsPrintPages } from '../boards/print-layout';
import type { StoryPagesPerSheet } from '../stories/story-pages';
import type { ShelterItems } from './shelter-readiness';

/**
 * The schedule as it prints in the job. The whole job goes to one printer with one kind of paper,
 * so an A5 or A3 board prints on A4 here. A deleted picture leaves an empty place, as on the
 * board's own print page.
 */
export function shelterPrintBoard(board: Board, records: ReadonlyMap<string, SymbolRecord>): Board {
  const slot = (item: Board['items'][number]) =>
    item.symbolId && !records.has(item.symbolId)
      ? { ...item, symbolId: null, label: undefined, done: false }
      : item;
  return {
    ...board,
    items: board.items.map(slot),
    ...(board.reward ? { reward: slot(board.reward) } : {}),
    style: { ...board.style, paperSize: 'a4' },
  };
}

/** How many A4 sheets one part takes. */
export function shelterSheetCount(
  slot: ShelterSlot,
  items: ShelterPrintItems,
  perSheet: StoryPagesPerSheet,
): number {
  switch (slot) {
    case 'board':
      return items.board ? buildBoardsPrintPages([items.board]).length : 0;
    case 'talk':
      return items.talk ? 1 : 0;
    case 'scale':
      return items.scale ? 1 : 0;
    case 'story0':
    case 'story1':
      return Math.ceil((items[slot]?.pages.length ?? 0) / perSheet);
  }
}

/** The pack's items by slot: unlike `ShelterItems`, a missing first story keeps its place. */
export interface ShelterPrintItems extends Pick<ShelterItems, 'board' | 'talk' | 'scale'> {
  readonly story0?: ShelterItems['stories'][number];
  readonly story1?: ShelterItems['stories'][number];
}
