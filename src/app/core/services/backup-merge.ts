import type { EntityTable } from 'dexie';
import { contentKey, contentTime, type DatedItem } from '../content-edit';
import type { AppDb } from '../db';
import { type KeyringSet, MAX_KEYRING_TITLE_LENGTH } from '../keyring';
import type { Board, BoardItem, Story } from '../models';
import {
  MAX_PASSPORT_NAME_LENGTH,
  type Passport,
  PASSPORT_SECTION_IDS,
  passportLabel,
} from '../passport';
import { recordingIdsOf } from '../recording';
import { MAX_SCALE_TITLE_LENGTH, type Scale } from '../scale';
import type { TalkBoard } from '../talk-board';
import { mapWorksheetPictures, MAX_WORKSHEET_TITLE_LENGTH, type Worksheet } from '../worksheet';
import { titleFromFile } from './record-utils';

/** What to do with every item that is on this device and in the file with different content. */
export type MergeChoice = 'newer' | 'mine' | 'both';

type Voiced = { recordingId?: string } | null | undefined;
type Pictured = { symbolId: string | null } | null | undefined;

/** One kind of item a merge compares by its id. */
export interface MergeKind<T extends DatedItem = DatedItem> {
  table: (db: AppDb) => EntityTable<T, 'id'>;
  title: (item: T) => string;
  /** Names the file's version when both are kept. */
  markFromFile: (item: T) => void;
  /** Moves the pictures to other ids, in place. */
  mapPictures: (item: T, map: (id: string) => string) => void;
  /** The places that can hold a recording, always in the same order; none for some kinds. */
  voices: (item: T) => readonly Voiced[];
  /** Gives an item of a file that says nothing about recordings the clips of `local`, in place. */
  keepLocalClips: (item: T, local: T) => void;
}

/**
 * A file exported without recordings carries no clip ids at all, and says nothing about them: it
 * never means «the teacher removed the recording». When one of its rows wins a merge, each item
 * gets back a local clip by what it says, never by where it sits: a reordered page or a resized
 * board keeps every clip. `key` is the spoken text of an item. Each local item gives its clip to at
 * most one incoming item, in order, so items share a clip only where they did here (a copied day of
 * a week). An item whose words changed gets none (the old clip would voice the wrong words); that
 * clip stays stored, unused, for the start-up sweep to remove (see the caller).
 */
function keepLocalClips<T extends { recordingId?: string }>(
  incoming: readonly (T | null)[],
  local: readonly (T | null)[],
  key: (item: T) => string,
): (T | null)[] {
  const available = new Map<string, string[]>();
  for (const item of local) {
    if (!item?.recordingId) continue;
    const content = key(item);
    const clips = available.get(content) ?? [];
    clips.push(item.recordingId);
    available.set(content, clips);
  }
  // A file that left out only some clips says itself where the others belong.
  const carried = new Set(recordingIdsOf(incoming));
  return incoming.map((item) => {
    if (!item || item.recordingId) return item;
    const clips = available.get(key(item));
    while (clips?.length) {
      const recordingId = clips.shift()!;
      if (!carried.has(recordingId)) return { ...item, recordingId };
    }
    return item;
  });
}

const cardKey = (item: BoardItem) => JSON.stringify([item.label?.trim() ?? '', item.symbolId]);

function mapPicture(item: Pictured, map: (id: string) => string): void {
  if (item?.symbolId) item.symbolId = map(item.symbolId);
}

/** The loops over all kinds only hand an item back to the kind it came from. */
function kind<T extends DatedItem>(definition: MergeKind<T>): MergeKind {
  return definition as unknown as MergeKind;
}

export const MERGE_KINDS = {
  boards: kind<Board>({
    table: (db) => db.boards,
    title: (board) => board.title,
    markFromFile: (board) => (board.title = titleFromFile(board.title)),
    mapPictures: (board, map) => {
      for (const item of [...board.items, board.reward]) mapPicture(item, map);
      if (board.style.tokenShape) board.style.tokenShape = map(board.style.tokenShape);
    },
    voices: (board) => [...board.items, board.reward],
    keepLocalClips: (board, local) =>
      (board.items = keepLocalClips(board.items, local.items, cardKey) as BoardItem[]),
  }),
  stories: kind<Story>({
    table: (db) => db.stories,
    title: (story) => story.title,
    markFromFile: (story) => (story.title = titleFromFile(story.title)),
    mapPictures: (story, map) => {
      for (const page of story.pages) page.symbolIds = page.symbolIds.map(map);
    },
    voices: (story) => story.pages,
    keepLocalClips: (story, local) =>
      (story.pages = keepLocalClips(
        story.pages,
        local.pages,
        (page) => page.text,
      ) as Story['pages']),
  }),
  talkBoards: kind<TalkBoard>({
    table: (db) => db.talkBoards,
    title: (board) => board.title,
    // The same limit as the title field of the editor.
    markFromFile: (board) => (board.title = titleFromFile(board.title, 60)),
    mapPictures: (board, map) => board.cells.forEach((cell) => mapPicture(cell, map)),
    voices: (board) => board.cells,
    keepLocalClips: (board, local) =>
      (board.cells = keepLocalClips(board.cells, local.cells, (cell) =>
        JSON.stringify([cell.label, cell.symbolId]),
      )),
  }),
  scales: kind<Scale>({
    table: (db) => db.scales,
    title: (scale) => scale.title,
    markFromFile: (scale) => (scale.title = titleFromFile(scale.title, MAX_SCALE_TITLE_LENGTH)),
    mapPictures: (scale, map) => scale.levels.forEach((level) => mapPicture(level, map)),
    voices: (scale) => scale.levels,
    keepLocalClips: (scale, local) =>
      (scale.levels = keepLocalClips(scale.levels, local.levels, (level) =>
        JSON.stringify([level.label, level.strategy ?? '']),
      ) as Scale['levels']),
  }),
  passports: kind<Passport>({
    table: (db) => db.passports,
    title: passportLabel,
    markFromFile: (passport) =>
      (passport.name = titleFromFile(passportLabel(passport), MAX_PASSPORT_NAME_LENGTH)),
    mapPictures: (passport, map) => {
      if (passport.photoId) passport.photoId = map(passport.photoId);
      for (const id of PASSPORT_SECTION_IDS) {
        passport.sections[id].forEach((item) => mapPicture(item, map));
      }
    },
    voices: () => [],
    keepLocalClips: () => undefined,
  }),
  keyringSets: kind<KeyringSet>({
    table: (db) => db.keyringSets,
    title: (set) => set.title,
    markFromFile: (set) => (set.title = titleFromFile(set.title, MAX_KEYRING_TITLE_LENGTH)),
    mapPictures: (set, map) => set.cards.forEach((card) => mapPicture(card, map)),
    voices: () => [],
    keepLocalClips: () => undefined,
  }),
  worksheets: kind<Worksheet>({
    table: (db) => db.worksheets,
    title: (sheet) => sheet.title,
    markFromFile: (sheet) => (sheet.title = titleFromFile(sheet.title, MAX_WORKSHEET_TITLE_LENGTH)),
    mapPictures: (sheet, map) => Object.assign(sheet, mapWorksheetPictures(sheet, map)),
    voices: () => [],
    keepLocalClips: () => undefined,
  }),
} as const;

export type MergeKindKey = keyof typeof MERGE_KINDS;
export const MERGE_KIND_KEYS = Object.keys(MERGE_KINDS) as MergeKindKey[];

/** An item that differs, for the question before a merge. */
export interface MergeDifference {
  kind: MergeKindKey;
  title: string;
  /** Which version «Залишити новіші» keeps. */
  newer: 'file' | 'here';
}

export interface MergePreview {
  /** How many items of the file are not on this device. */
  fresh: number;
  differing: MergeDifference[];
}

/** An item of the file next to the one with the same id here. */
export interface MergeRow {
  kind: MergeKindKey;
  incoming: DatedItem;
  local?: DatedItem;
  state: 'fresh' | 'same' | 'differs';
  newer: 'file' | 'here';
}

/** On a tie this device's version stays. */
export function newerSide(incoming: DatedItem, local: DatedItem): MergeRow['newer'] {
  return contentTime(incoming) > contentTime(local) ? 'file' : 'here';
}

/** The content without the recordings, which are compared by their sound. */
export function silentKey(item: DatedItem, except: readonly string[] = []): string {
  return contentKey(item, ['recordingId', ...except]);
}

/**
 * A card without a caption of its own shows the picture's name, and a merge keeps the name the
 * picture has here. A recording says the name it had there, so such a card gets that word: the
 * voice never says another one than the card shows.
 */
export function withSpokenWords(
  board: Board,
  there: ReadonlyMap<string, string>,
  here: ReadonlyMap<string, string>,
): Board {
  const change = (item: BoardItem): BoardItem => {
    if (!item.recordingId || !item.symbolId || item.label?.trim()) return item;
    const word = there.get(item.symbolId)?.trim();
    return !word || word === here.get(item.symbolId)?.trim() ? item : { ...item, label: word };
  };
  return {
    ...board,
    items: board.items.map(change),
    ...(board.reward ? { reward: change(board.reward) } : {}),
  };
}
