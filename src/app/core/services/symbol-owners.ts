import type { EntityTable } from 'dexie';
import type { DatedItem } from '../content-edit';
import type { AppDb } from '../db';
import {
  clearKeyringSymbol,
  type KeyringSet,
  keyringSetUsesSymbol,
  swapKeyringPicture,
} from '../keyring';
import type { Board, Story } from '../models';
import {
  clearPassportSymbol,
  type Passport,
  passportLabel,
  passportUsesSymbol,
  swapPassportPicture,
} from '../passport';
import type { PictureSwap } from '../picture-swap';
import { boardRecordingIds, recordingIdsOf } from '../recording';
import { clearScaleSymbol, type Scale, scaleUsesSymbol, swapScalePicture } from '../scale';
import {
  clearTalkBoardSymbol,
  swapTalkBoardPicture,
  type TalkBoard,
  talkBoardUsesSymbol,
} from '../talk-board';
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
}

export type SymbolUsageKey = keyof SymbolUsage;

export type OwnerItem = DatedItem;

/** One kind of item that shows pictures of the library. */
export interface SymbolOwner<T extends OwnerItem = OwnerItem> {
  table: (db: AppDb) => EntityTable<T, 'id'>;
  /** What the teacher calls the item. */
  title: (item: T) => string;
  uses: (item: T, symbolId: string) => boolean;
  /** Without the picture, and with a new date. */
  clear: (item: T, symbolId: string, now: number) => T;
  /** With another picture in every place of the old one. The caller sets the date. */
  swap: (item: T, swap: PictureSwap) => T;
  /** Teacher recordings, for the kinds that lose some together with a picture. */
  recordings?: (item: T) => readonly string[];
}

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
    clear: clearBoardSymbol,
    swap: swapBoardPicture,
    recordings: boardRecordingIds,
  }),
  storyIds: owner<Story>({
    table: (db) => db.stories,
    title: (story) => story.title,
    uses: storyUsesSymbol,
    clear: clearStorySymbol,
    swap: swapStoryPicture,
  }),
  talkBoardIds: owner<TalkBoard>({
    table: (db) => db.talkBoards,
    title: (board) => board.title,
    uses: talkBoardUsesSymbol,
    clear: clearTalkBoardSymbol,
    swap: swapTalkBoardPicture,
    recordings: (board) => recordingIdsOf(board.cells),
  }),
  scaleIds: owner<Scale>({
    table: (db) => db.scales,
    title: (scale) => scale.title,
    uses: scaleUsesSymbol,
    clear: clearScaleSymbol,
    swap: swapScalePicture,
  }),
  passportIds: owner<Passport>({
    table: (db) => db.passports,
    title: passportLabel,
    uses: passportUsesSymbol,
    clear: clearPassportSymbol,
    swap: swapPassportPicture,
  }),
  keyringSetIds: owner<KeyringSet>({
    table: (db) => db.keyringSets,
    title: (set) => set.title,
    uses: keyringSetUsesSymbol,
    clear: clearKeyringSymbol,
    swap: swapKeyringPicture,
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
