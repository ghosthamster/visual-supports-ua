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

/** Weekly boards and the «Для дошки» format print on A4 landscape; everything else is portrait. */
export function isLandscapeBoard(board: Board): boolean {
  return board.type === 'week' || board.style.printFormat === 'whiteboard';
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

/** «1 аркуш», «2 аркуші», «5 аркушів». */
export function sheetCountLabel(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} аркушів`;
  if (mod10 === 1) return `${count} аркуш`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} аркуші`;
  return `${count} аркушів`;
}
