import type { EntityTable } from 'dexie';
import type { DatedItem } from '../content-edit';
import type { AppDb } from '../db';
import {
  clearKeyringSymbol,
  type KeyringSet,
  keyringSetUsesSymbol,
  swapKeyringPicture,
} from '../keyring';
import type { Board, BoardItem, Story } from '../models';
import {
  clearPassportSymbol,
  type Passport,
  passportLabel,
  passportUsesSymbol,
  swapPassportPicture,
} from '../passport';
import type { PictureSwap } from '../picture-swap';
import { boardRecordingIds } from '../recording';
import { clearScaleSymbol, type Scale, scaleUsesSymbol, swapScalePicture } from '../scale';
import {
  clearTalkBoardSymbol,
  swapTalkBoardPicture,
  type TalkBoard,
  talkBoardUsesSymbol,
} from '../talk-board';
import {
  clearWorksheetSymbol,
  swapWorksheetPicture,
  type Worksheet,
  worksheetPlaces,
  worksheetSteps,
  worksheetUsesSymbol,
} from '../worksheet';
import type { ItemReferences } from './undo-delete';
import { boardUsesSymbol, clearBoardSymbol, swapBoardPicture } from './board-repository';
import { clearStorySymbol, storyUsesSymbol, swapStoryPicture } from './story-repository';

/** The items that show one picture, by kind. */
export interface SymbolUsage {
  readonly boardIds: readonly string[];
  readonly storyIds: readonly string[];
  readonly talkBoardIds: readonly string[];
  readonly scaleIds: readonly string[];
  readonly passportIds: readonly string[];
  readonly keyringSetIds: readonly string[];
  readonly worksheetIds: readonly string[];
}

export type SymbolUsageKey = keyof SymbolUsage;

export type OwnerItem = DatedItem;

/** One kind of item that shows pictures of the library. */
export interface SymbolOwner<T extends OwnerItem = OwnerItem> {
  table: (db: AppDb) => EntityTable<T, 'id'>;
  /** What the teacher calls the item. */
  title: (item: T) => string;
  uses: (item: T, symbolId: string) => boolean;
  /** In how many places (cards, pages, levels) the item shows the picture. */
  places: (item: T, symbolId: string) => number;
  /** Without the picture, and with a new date; the same object when nothing in it has to change. */
  clear: (item: T, symbolId: string, now: number) => T;
  /** With another picture in every place of the old one. The caller sets the date. */
  swap: (item: T, swap: PictureSwap) => T;
  /** What goes away together with the picture, for the kinds that lose more than that. */
  loses?: (item: T, symbolId: string) => PictureLoss;
  /** For the kinds that lose teacher recordings together with a picture. */
  recordings?: ItemReferences<T>['recordings'];
}

/** What a teacher loses besides the picture itself. */
export interface PictureLoss {
  /** Cards without a caption of their own: nothing is left on them. */
  blankCards?: number;
  /** Story pages without text that show nothing else: a recording stays on them. */
  blankPages?: number;
  /** Recordings on those cards. */
  voices?: number;
  /** Lines of a passport that are only this picture. */
  passportItems?: number;
  /** Boards whose tokens are this picture; they become stars. */
  tokenBoards?: number;
  /** Steps of a teacher's own sequences in worksheets. */
  worksheetSteps?: number;
}

const boardCards = (board: Board, symbolId: string): BoardItem[] =>
  [...board.items, ...(board.reward ? [board.reward] : [])].filter(
    (card) => card.symbolId === symbolId,
  );
const passportItems = (passport: Passport, symbolId: string) =>
  Object.values(passport.sections)
    .flat()
    .filter((item) => item.symbolId === symbolId);
const count = (list: readonly { symbolId: string | null }[], symbolId: string) =>
  list.filter((item) => item.symbolId === symbolId).length;

/** The loops over all kinds only hand an item back to the owner it came from. */
function owner<T extends OwnerItem>(definition: SymbolOwner<T>): SymbolOwner {
  return definition as unknown as SymbolOwner;
}

/**
 * Every kind of item that shows pictures. Counting the uses of a picture, deleting it and replacing
 * it everywhere all go through this one list, so a new kind added here is part of all three.
 */
export const SYMBOL_OWNERS: Readonly<Record<SymbolUsageKey, SymbolOwner>> = {
  boardIds: owner<Board>({
    table: (db) => db.boards,
    title: (board) => board.title,
    uses: boardUsesSymbol,
    places: (board, id) => boardCards(board, id).length,
    clear: clearBoardSymbol,
    swap: swapBoardPicture,
    loses: (board, id) => {
      const blank = boardCards(board, id).filter((card) => !card.label?.trim());
      return {
        blankCards: blank.length,
        voices: blank.filter((card) => card.recordingId).length,
        tokenBoards: board.style.tokenShape === id ? 1 : 0,
      };
    },
    recordings: {
      ids: boardRecordingIds,
      map: (board, change) => ({
        ...board,
        items: board.items.map(change),
        ...(board.reward && { reward: change(board.reward) }),
      }),
    },
  }),
  storyIds: owner<Story>({
    table: (db) => db.stories,
    title: (story) => story.title,
    uses: storyUsesSymbol,
    places: (story, id) => story.pages.filter((page) => page.symbolIds.includes(id)).length,
    clear: clearStorySymbol,
    swap: swapStoryPicture,
    loses: (story, id) => ({
      blankPages: story.pages.filter(
        ({ text, symbolIds }) =>
          !text.trim() && symbolIds.includes(id) && symbolIds.every((other) => other === id),
      ).length,
    }),
  }),
  talkBoardIds: owner<TalkBoard>({
    table: (db) => db.talkBoards,
    title: (board) => board.title,
    uses: talkBoardUsesSymbol,
    places: (board, id) => board.cells.filter((cell) => cell?.symbolId === id).length,
    clear: clearTalkBoardSymbol,
    swap: swapTalkBoardPicture,
  }),
  scaleIds: owner<Scale>({
    table: (db) => db.scales,
    title: (scale) => scale.title,
    uses: scaleUsesSymbol,
    places: (scale, id) => count(scale.levels, id),
    clear: clearScaleSymbol,
    swap: swapScalePicture,
  }),
  passportIds: owner<Passport>({
    table: (db) => db.passports,
    title: passportLabel,
    uses: passportUsesSymbol,
    places: (passport, id) =>
      passportItems(passport, id).length + (passport.photoId === id ? 1 : 0),
    clear: clearPassportSymbol,
    swap: swapPassportPicture,
    loses: (passport, id) => ({
      passportItems: passportItems(passport, id).filter((item) => !item.text.trim()).length,
    }),
  }),
  keyringSetIds: owner<KeyringSet>({
    table: (db) => db.keyringSets,
    title: (set) => set.title,
    uses: keyringSetUsesSymbol,
    places: (set, id) => count(set.cards, id),
    clear: clearKeyringSymbol,
    swap: swapKeyringPicture,
  }),
  worksheetIds: owner<Worksheet>({
    table: (db) => db.worksheets,
    title: (sheet) => sheet.title,
    uses: worksheetUsesSymbol,
    places: worksheetPlaces,
    clear: clearWorksheetSymbol,
    swap: swapWorksheetPicture,
    loses: (sheet, id) => ({ worksheetSteps: worksheetSteps(sheet, id) }),
  }),
};

export const SYMBOL_USAGE_KEYS = Object.keys(SYMBOL_OWNERS) as SymbolUsageKey[];

/** One value for every kind. */
export function forEachOwner<V>(value: (key: SymbolUsageKey) => V): Record<SymbolUsageKey, V> {
  return Object.fromEntries(SYMBOL_USAGE_KEYS.map((key) => [key, value(key)])) as Record<
    SymbolUsageKey,
    V
  >;
}

export function ownerTables(db: AppDb): EntityTable<OwnerItem, 'id'>[] {
  return SYMBOL_USAGE_KEYS.map((key) => SYMBOL_OWNERS[key].table(db));
}
