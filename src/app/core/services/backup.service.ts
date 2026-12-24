import { inject, Injectable } from '@angular/core';
import { Dexie } from 'dexie';
import {
  BACKUP_BOARD_RECORDING_SCHEMA_VERSION,
  BACKUP_SCHEMA_VERSION,
  backupSchemaVersionFor,
  HAIR_OPTIONS,
  MAX_STORY_PAGES,
  MAX_STORY_PAGE_SYMBOLS,
  MIN_STORY_PAGES,
  PAPER_SIZES,
  PRINT_CARD_MODES,
  PRINT_FORMATS,
  SCHEDULE_SHOW_MODES,
  SKIN_OPTIONS,
  STORY_FONT_SIZES,
  type AppSettings,
  type BackupFile,
  type BackupRecording,
  type Board,
  type BoardItem,
  type ChildProfile,
  type Story,
  type StoryPage,
  type SymbolRecord,
} from '../models';
import {
  type KidTileConfig,
  parseKidHomeConfig,
  resolveKidTiles,
} from '../../features/kid-home/kid-home-config';
import { KidHomeStore } from '../../features/kid-home/kid-home-store';
import { announceDataCleared } from '../data-cleared';
import { inMemory, readablePicture } from '../in-memory';
import { normalizeNumberShapeSettings } from '../number-shapes';
import { normalizeShelterPack } from '../shelter-pack';
import {
  baseMimeType,
  boardRecordingIds,
  bytesMatchMimeType,
  MAX_BACKUP_FILE_BYTES,
  MAX_BACKUP_RECORDING_BYTES,
  MAX_RECORDING_BYTES,
  recordingIdsOf,
  validRecordingMeta,
  validRecordingSize,
  withoutRecording,
  type RecordingRecord,
} from '../recording';
import {
  bytesMatchImageType,
  isArasaacImageUrl,
  isOptionalHexColor,
  SYMBOL_IMAGE_TYPES,
} from '../safe-values';
import { PASSPORT_SECTION_IDS, validPassport } from '../passport';
import { validKeyringSet, type KeyringSet } from '../keyring';
import { clearScaleSymbol, validScale, type Scale } from '../scale';
import { parseDays } from '../week';
import { validTalkBoard, type TalkBoard, type TalkCell } from '../talk-board';
import { APP_DB } from './app-db';
import { clearBoardSymbol } from './board-repository';
import { newId } from './record-utils';
import { deleteUnreferencedRecordings } from './recording-cleanup';
import { clearStorySymbol } from './story-repository';

const invalidBackup = 'Файл резервної копії пошкоджено або має неправильний формат.';

// Include the MIME type in a data URL so JPEG photos and PNG pictograms
// retain their original type even after a transfer to another device.
async function encodeImage(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let data = '';
  // Avoid the argument limit for large images. Non-final chunks must be
  // multiples of three bytes so that only the final chunk needs padding.
  const size = 3 * 8192;
  for (let i = 0; i < bytes.length; i += size) {
    data += btoa(String.fromCharCode(...bytes.subarray(i, i + size)));
  }
  return `data:${baseMimeType(blob.type)};base64,${data}`;
}

/**
 * Encoded photos and recordings kept as Blobs, outside the JavaScript heap. The backup is written
 * with a short placeholder for each, which {@link splice} swaps for its Blob: the file is exactly
 * what one big `JSON.stringify` would give.
 */
class BinaryParts {
  private readonly parts: Blob[] = [];
  /** New for every export, so no text of the teacher's can look like a placeholder. */
  private readonly mark = `binary-${newId()}-`;

  /** Keeps `text` and returns the placeholder to put in its place. */
  add(text: string): string {
    this.parts.push(new Blob([JSON.stringify(text)]));
    return `${this.mark}${this.parts.length - 1}`;
  }

  /** The parts of the file: the JSON around the placeholders, with their Blobs in between. */
  splice(json: string): BlobPart[] {
    // Every odd piece is the number of a placeholder.
    return json
      .split(new RegExp(`"${this.mark}(\\d+)"`))
      .map((piece, index) => (index % 2 ? this.parts[Number(piece)] : piece));
  }
}

function decodeImage(data: string): Blob {
  const match = /^data:([^,]*);base64,(.*)$/.exec(data);
  if (!match) throw new Error(invalidBackup);
  // Avoid a large intermediate array of characters when restoring a photo-heavy backup.
  const decoded = atob(match[2]);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return new Blob([bytes], { type: baseMimeType(match[1]) });
}

const MAX_BACKUP_RECORDINGS = 1000;

/** Thrown when the recordings cannot all go into one backup; the caller must ask the user. */
export class RecordingExportError extends Error {
  constructor(
    readonly info: RecordingExportInfo,
    message: string,
  ) {
    super(message);
  }
}

export class RecordingsTooLargeError extends RecordingExportError {
  constructor(info: RecordingExportInfo, limitBytes = MAX_BACKUP_RECORDING_BYTES) {
    super(
      info,
      `Записи голосу (${info.count}, ${megabytes(info.bytes)} МБ) не вміщаються в резервну копію ` +
        `(ліміт — ${megabytes(limitBytes)} МБ).`,
    );
  }
}

/** What exporting the teacher's recordings would involve. */
export interface RecordingExportInfo {
  /** Recordings still used by a board card, talk cell, scale level or story page. */
  count: number;
  bytes: number;
  /** True when all of them fit into a backup. */
  fits: boolean;
}

/** What a backup lacks because the browser lost the file (see `inMemory`). */
export interface UnreadableFiles {
  /** The labels of photos; the file carries their records without a picture. */
  photos: string[];
  /** How many recordings. */
  recordings: number;
}

export function megabytes(bytes: number): string {
  return (bytes / 1_000_000).toLocaleString('uk-UA', { maximumFractionDigits: 1 });
}

function assertBackupSize(file: Blob): void {
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error(
      `Файл завеликий (понад ${megabytes(MAX_BACKUP_FILE_BYTES)} МБ), тож це не схоже на резервну копію застосунку.`,
    );
  }
}

/** The first bytes of a base64 payload, enough to recognise the audio container. */
function headBytes(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64.slice(0, 16)), (char) => char.charCodeAt(0));
}

/** The decoded size of a base64 string, without decoding it. */
function base64Bytes(data: string): number {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}

/** Strict check of one recording before anything is decoded. */
function validBackupRecording(item: BackupRecording): boolean {
  if (!item || typeof item !== 'object') return false;
  const match =
    typeof item.audioBase64 === 'string'
      ? /^data:([a-z0-9/+.-]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(item.audioBase64)
      : null;
  return (
    !!match &&
    match[1] === item.mimeType &&
    validRecordingMeta(item) &&
    match[2].length % 4 === 0 &&
    validRecordingSize(base64Bytes(match[2])) &&
    bytesMatchMimeType(item.mimeType, headBytes(match[2]))
  );
}

function validBackupRecordings(items: BackupRecording[]): boolean {
  return (
    Array.isArray(items) &&
    items.length <= MAX_BACKUP_RECORDINGS &&
    validRecords(items, validBackupRecording) &&
    items.reduce((sum, item) => sum + base64Bytes(item.audioBase64.split(',')[1]), 0) <=
      MAX_BACKUP_RECORDING_BYTES
  );
}

/** Drops references to recordings that are not in the file, so nothing dangles after import. */
function withoutMissingRecordings(
  boards: Board[],
  talkBoards: TalkBoard[],
  scales: Scale[],
  stories: Story[],
  known: ReadonlySet<string>,
) {
  const cleanCell = <T extends { recordingId?: string }>(item: T): T =>
    item.recordingId && known.has(item.recordingId) ? item : withoutRecording(item);
  return {
    boards: boards.map((board) => ({
      ...board,
      items: board.items.map(cleanCell),
      ...(board.reward ? { reward: cleanCell(board.reward) } : {}),
    })),
    talkBoards: talkBoards.map((board) => ({
      ...board,
      cells: board.cells.map((cell) => (cell ? cleanCell(cell) : cell)),
    })),
    scales: scales.map((scale) => ({ ...scale, levels: scale.levels.map(cleanCell) })),
    stories: stories.map((story) => ({ ...story, pages: story.pages.map(cleanCell) })),
  };
}

function strings(value: unknown): boolean {
  return Array.isArray(value) && value.every((word) => typeof word === 'string');
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function validItem(item: BoardItem): boolean {
  return (
    !!item &&
    typeof item === 'object' &&
    (item.symbolId === null || typeof item.symbolId === 'string') &&
    typeof item.done === 'boolean' &&
    optionalString(item.label) &&
    optionalString(item.heading) &&
    optionalString(item.recordingId) &&
    item.recordingId !== '' &&
    isOptionalHexColor(item.color)
  );
}

function validTextStyle(style: AppSettings | Board['style']): boolean {
  return (
    typeof style.fontFamily === 'string' &&
    ['upper', 'lower', 'asTyped'].includes(style.letterCase) &&
    ['above', 'below', 'none'].includes(style.labelPosition)
  );
}

function validBoard(board: Board): boolean {
  return (
    ['firstThen', 'schedule', 'token', 'choice', 'week'].includes(board.type) &&
    typeof board.title === 'string' &&
    optionalString(board.header) &&
    optionalString(board.childProfileId) &&
    Number.isFinite(board.createdAt) &&
    Number.isFinite(board.updatedAt) &&
    Array.isArray(board.items) &&
    board.items.every(validItem) &&
    (board.type !== 'week' || !!parseDays(board.days, board.items.length)) &&
    (board.reward === undefined || validItem(board.reward)) &&
    validTextStyle(board.style) &&
    ['S', 'M', 'L', 'XL'].includes(board.style.symbolSize) &&
    (board.style.orientation === undefined ||
      ['horizontal', 'vertical'].includes(board.style.orientation)) &&
    (board.style.showMode === undefined ||
      (SCHEDULE_SHOW_MODES as readonly string[]).includes(board.style.showMode)) &&
    (board.style.showDoneColumn === undefined || typeof board.style.showDoneColumn === 'boolean') &&
    (board.style.tokenCount === undefined || [3, 5, 10].includes(board.style.tokenCount)) &&
    optionalString(board.style.tokenShape) &&
    (board.style.printFormat === undefined || PRINT_FORMATS.includes(board.style.printFormat)) &&
    (board.style.paperSize === undefined || PAPER_SIZES.includes(board.style.paperSize)) &&
    (board.style.fitSheet === undefined || typeof board.style.fitSheet === 'boolean') &&
    (board.style.printCardMode === undefined ||
      PRINT_CARD_MODES.includes(board.style.printCardMode)) &&
    (board.style.printCopies === undefined ||
      (Number.isInteger(board.style.printCopies) && board.style.printCopies >= 1)) &&
    isOptionalHexColor(board.style.boardColor) &&
    typeof board.style.boardColor === 'string' &&
    typeof board.style.highContrast === 'boolean'
  );
}

function validStoryPage(page: StoryPage): boolean {
  return (
    !!page &&
    typeof page === 'object' &&
    strings(page.symbolIds) &&
    page.symbolIds.length <= MAX_STORY_PAGE_SYMBOLS &&
    typeof page.text === 'string' &&
    (page.recordingId === undefined ||
      (typeof page.recordingId === 'string' && page.recordingId !== ''))
  );
}

function validStory(story: Story): boolean {
  return (
    typeof story.title === 'string' &&
    optionalString(story.childProfileId) &&
    (story.autoRead === undefined || typeof story.autoRead === 'boolean') &&
    Number.isFinite(story.createdAt) &&
    Number.isFinite(story.updatedAt) &&
    Array.isArray(story.pages) &&
    story.pages.length >= MIN_STORY_PAGES &&
    story.pages.length <= MAX_STORY_PAGES &&
    story.pages.every(validStoryPage) &&
    !!story.style &&
    typeof story.style === 'object' &&
    STORY_FONT_SIZES.includes(story.style.fontSize) &&
    ['upper', 'lower', 'asTyped'].includes(story.style.letterCase) &&
    optionalString(story.style.fontFamily)
  );
}

function validProfile(profile: ChildProfile): boolean {
  return (
    typeof profile.displayName === 'string' &&
    strings(profile.favouriteRewardSymbolIds) &&
    ['S', 'M', 'L', 'XL'].includes(profile.preferredSymbolSize) &&
    isOptionalHexColor(profile.boardColor) &&
    typeof profile.boardColor === 'string'
  );
}

/**
 * A symbol picture is a photo or pictogram: JPEG, PNG or WebP only, as strict base64 whose first
 * bytes really are that image type. A crafted file must not be able to store an SVG or HTML blob
 * (which can run script) on the app's origin. A picture that fails this check is dropped on import
 * (the symbol keeps its label, an ARASAAC one fetches its picture again); the rest of the backup
 * still restores, because one odd picture must never cost a teacher all their work.
 */
function safeSymbolImage(data: string): boolean {
  const match = /^data:([a-z0-9/+.-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match || !(SYMBOL_IMAGE_TYPES as readonly string[]).includes(match[1])) return false;
  if (match[2].length % 4 !== 0) return false;
  try {
    return bytesMatchImageType(match[1], headBytes(match[2]));
  } catch {
    return false;
  }
}

function validSymbol(symbol: BackupFile['symbols'][number]): boolean {
  return (
    !!symbol &&
    typeof symbol === 'object' &&
    ['arasaac', 'photo', 'dyvogra', 'mulberry'].includes(symbol.source) &&
    typeof symbol.sourceId === 'string' &&
    typeof symbol.labelUk === 'string' &&
    typeof symbol.attribution === 'string' &&
    strings(symbol.keywords) &&
    !('imageBlob' in symbol) &&
    optionalString(symbol.imageBase64) &&
    optionalString(symbol.imageVersion) &&
    (symbol.imageUrl === undefined || isArasaacImageUrl(symbol.imageUrl)) &&
    (symbol.lastUsedAt === undefined || Number.isFinite(symbol.lastUsedAt)) &&
    (symbol.favourite === undefined || typeof symbol.favourite === 'boolean')
  );
}

function validRecords<T extends { id: string }>(items: T[], valid: (value: T) => boolean): boolean {
  return (
    Array.isArray(items) &&
    items.every((item) => typeof item.id === 'string' && item.id && valid(item)) &&
    new Set(items.map((item) => item.id)).size === items.length
  );
}

// Key each upgrade by its input version.
const migrations = new Map<number, (file: BackupFile) => BackupFile>([
  [1, (file) => ({ ...file, schemaVersion: 2, stories: [] })],
  [2, (file) => ({ ...file, schemaVersion: 3, talkBoards: [] })],
  [3, (file) => ({ ...file, schemaVersion: 4, scales: [] })],
  [4, (file) => ({ ...file, schemaVersion: 5, recordings: [] })],
  // Version 6 only adds the `week` board type, so nothing in the file changes.
  [5, (file) => ({ ...file, schemaVersion: 6 })],
  // Version 7 only adds the optional `recordingId` of story pages.
  [6, (file) => ({ ...file, schemaVersion: 7 })],
  // Version 8 only adds `passports`; older files simply have none.
  [7, (file) => ({ ...file, schemaVersion: 8, passports: [] })],
  // Version 9 only adds `keyringSets`; older files simply have none.
  [8, (file) => ({ ...file, schemaVersion: 9 })],
  // Version 10 only adds `kidHome`; older files simply have none.
  [9, (file) => ({ ...file, schemaVersion: 10 })],
  // Version 11 only adds the optional `recordingId` of board cards.
  [10, (file) => ({ ...file, schemaVersion: 11 })],
]);

function migrate(backup: BackupFile): BackupFile {
  for (let version = backup.schemaVersion; version < BACKUP_SCHEMA_VERSION; version++) {
    const upgrade = migrations.get(version);
    if (!upgrade) throw new Error(invalidBackup);
    backup = upgrade(backup);
  }
  return backup;
}

/** The recordings a backup would carry (those a card, level or page still uses), newest first. */
function usedRecordings(
  recordings: RecordingRecord[],
  boards: Board[],
  talkBoards: TalkBoard[],
  scales: Scale[],
  stories: Story[],
) {
  const used = new Set([
    ...boards.flatMap(boardRecordingIds),
    ...talkBoards.flatMap((board) => recordingIdsOf(board.cells)),
    ...scales.flatMap((scale) => recordingIdsOf(scale.levels)),
    ...stories.flatMap((story) => recordingIdsOf(story.pages)),
  ]);
  return recordings.filter((record) => used.has(record.id));
}

function parseBackup(text: string) {
  let backup: BackupFile;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error(invalidBackup);
  }
  if (backup?.app !== 'visual-supports-ua') {
    throw new Error('Цей файл не є резервною копією застосунку «Візуальні підтримки».');
  }
  if (!Number.isInteger(backup.schemaVersion) || backup.schemaVersion < 1) {
    throw new Error(invalidBackup);
  }
  if (backup.schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error('Файл створено новішою версією застосунку.');
  }
  // Such a file never says «this card has no recording»: the app that wrote it either did not know
  // of them, or had none on any board.
  const withoutBoardRecordings = backup.schemaVersion < BACKUP_BOARD_RECORDING_SCHEMA_VERSION;
  try {
    backup = migrate(backup);
    const { settings, boards, stories, talkBoards = [], scales, childProfiles } = backup;
    const { passports = [], keyringSets = [] } = backup;
    const rawRecordings = backup.recordings ?? [];
    if (
      backup.schemaVersion !== BACKUP_SCHEMA_VERSION ||
      typeof backup.exportedAt !== 'string' ||
      !Number.isFinite(Date.parse(backup.exportedAt)) ||
      !validRecords(boards, validBoard) ||
      !validRecords(stories, validStory) ||
      !validRecords(talkBoards, validTalkBoard) ||
      !validRecords(scales, validScale) ||
      !validRecords(passports, validPassport) ||
      !validRecords(keyringSets, validKeyringSet) ||
      !validBackupRecordings(rawRecordings) ||
      !validRecords(childProfiles, validProfile) ||
      !validRecords(backup.symbols, validSymbol) ||
      (settings !== undefined &&
        (settings.id !== 'app' ||
          !validTextStyle(settings) ||
          (settings.skin !== undefined && !SKIN_OPTIONS.includes(settings.skin)) ||
          (settings.hair !== undefined && !HAIR_OPTIONS.includes(settings.hair)) ||
          !Number.isFinite(settings.pageMarginMm) ||
          typeof settings.attributionText !== 'string'))
    ) {
      throw new Error(invalidBackup);
    }

    const symbols: SymbolRecord[] = backup.symbols.map(({ imageBase64, ...symbol }) =>
      imageBase64 === undefined || !safeSymbolImage(imageBase64)
        ? symbol
        : {
            ...symbol,
            imageBlob: decodeImage(imageBase64),
            imageVersion: symbol.imageVersion ?? newId(),
          },
    );
    const recordings: RecordingRecord[] = rawRecordings.map((item) => ({
      id: item.id,
      blob: decodeImage(item.audioBase64),
      mimeType: baseMimeType(item.mimeType),
      durationMs: item.durationMs,
      createdAt: item.createdAt,
    }));
    const clean = withoutMissingRecordings(
      boards,
      talkBoards,
      scales,
      stories,
      new Set(recordings.map(({ id }) => id)),
    );
    return {
      symbols,
      boards: clean.boards,
      stories: clean.stories,
      talkBoards: clean.talkBoards,
      scales: clean.scales,
      passports,
      keyringSets,
      childProfiles,
      settings: cleanSettings(settings),
      // Like the shelter pack, never a reason to reject a file: each tile is rebuilt from the
      // fields it may have, and one that is invalid is dropped.
      kidTiles: parseKidHomeConfig(backup.kidHome).tiles,
      recordings: usedRecordings(
        recordings,
        clean.boards,
        clean.talkBoards,
        clean.scales,
        clean.stories,
      ),
      recordingsOmitted:
        backup.recordingsIncluded === false && Number.isInteger(backup.recordingsOmitted)
          ? Math.max(0, backup.recordingsOmitted!)
          : 0,
      /** The exporting device left recordings out, all or some, so absent clips mean «unknown». */
      withoutRecordings: backup.recordingsIncluded === false,
      withoutBoardRecordings: withoutBoardRecordings || backup.recordingsIncluded === false,
    };
  } catch {
    throw new Error(invalidBackup);
  }
}

/**
 * The file's settings with the values that have their own shape put in order. The shelter pack is
 * never a reason to reject a file: whatever in it is invalid is dropped, and a pack that is left
 * empty is left out.
 */
export function cleanSettings(settings: AppSettings | undefined): AppSettings | undefined {
  if (!settings) return settings;
  const { numberShapes, shelterPack, ...rest } = settings;
  const pack = normalizeShelterPack(shelterPack);
  return {
    ...rest,
    ...(numberShapes === undefined
      ? {}
      : { numberShapes: normalizeNumberShapeSettings(numberShapes) }),
    ...(pack ? { shelterPack: pack } : {}),
  };
}

/** Clears the pictures of `row` that are not in `known`, keeping its revision as it was. */
function clearMissing<T extends { updatedAt: number }>(
  row: T,
  ids: Iterable<string | null | undefined>,
  known: ReadonlySet<string>,
  clear: (row: T, symbolId: string, now: number) => T,
): T {
  const missing = new Set([...ids].filter((id): id is string => !!id && !known.has(id)));
  if (!missing.size) return row;
  let next = row;
  for (const id of missing) next = clear(next, id, 0);
  return { ...next, updatedAt: row.updatedAt };
}

/**
 * Drops every picture id a file refers to that neither the file nor (on merge) this device has, so
 * an import never leaves a record that points at nothing. Texts and labels stay; a picture slot
 * simply becomes empty. A photo is only trusted when the file carries it: an unrelated local photo
 * must never bind to a missing one.
 *
 * Talk boards are the one exception. A talk cell is a word the child taps and hears, and its
 * picture is only decoration: the cell keeps its label, colour group and recording, and keeps the
 * missing picture id too (the model requires one). Every view shows such a cell as a label-only
 * tile, and the teacher can pick a picture again. Clearing the cell would silently delete a word
 * and its recording.
 */
function pruneMissingSymbols<
  D extends Pick<
    ReturnType<typeof parseBackup>,
    'boards' | 'stories' | 'talkBoards' | 'scales' | 'passports' | 'keyringSets' | 'childProfiles'
  >,
>(data: D, known: ReadonlySet<string>) {
  const boards = data.boards.map((board) =>
    clearMissing(
      board,
      [
        ...board.items.map((item) => item.symbolId),
        board.reward?.symbolId,
        board.style.tokenShape && !['star', 'smiley'].includes(board.style.tokenShape)
          ? board.style.tokenShape
          : undefined,
      ],
      known,
      clearBoardSymbol,
    ),
  );
  const stories = data.stories.map((story) =>
    clearMissing(
      story,
      story.pages.flatMap((page) => page.symbolIds),
      known,
      clearStorySymbol,
    ),
  );
  const scales = data.scales.map((scale) =>
    clearMissing(
      scale,
      scale.levels.map((level) => level.symbolId),
      known,
      clearScaleSymbol,
    ),
  );
  for (const passport of data.passports) {
    if (passport.photoId && !known.has(passport.photoId)) passport.photoId = null;
    for (const section of PASSPORT_SECTION_IDS) {
      passport.sections[section] = passport.sections[section].filter((item) => {
        if (!item.symbolId || known.has(item.symbolId)) return true;
        item.symbolId = null;
        return !!item.text.trim();
      });
    }
  }
  // Keyring cards keep their label when the picture is missing.
  for (const set of data.keyringSets) {
    for (const card of set.cards) {
      if (card.symbolId && !known.has(card.symbolId)) card.symbolId = null;
    }
  }
  const childProfiles = data.childProfiles.map((profile) => ({
    ...profile,
    favouriteRewardSymbolIds: profile.favouriteRewardSymbolIds.filter((id) => known.has(id)),
  }));
  return {
    boards,
    stories,
    talkBoards: data.talkBoards,
    scales,
    passports: data.passports,
    keyringSets: data.keyringSets,
    childProfiles,
  };
}

/**
 * A file exported without recordings carries no clip ids at all, and says nothing about them: it
 * never means «the teacher removed the recording». When one of its rows wins a merge, each item
 * gets back a local clip by what it says, never by where it sits: a reordered page or a resized
 * board keeps every clip. `key` is the spoken text of an item. A local clip goes to at most one
 * incoming item, in order, so items with equal words never share a clip. An item whose words
 * changed gets none (the old clip would voice the wrong words); that clip stays stored, unused,
 * for the start-up sweep to remove (see the caller).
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
  const used = new Set(recordingIdsOf(incoming));
  return incoming.map((item) => {
    if (!item || item.recordingId) return item;
    const clips = available.get(key(item));
    // A shared clip is eligible under every local key, until a matching incoming item takes it.
    while (clips?.length) {
      const recordingId = clips.shift()!;
      if (used.has(recordingId)) continue;
      used.add(recordingId);
      return { ...item, recordingId };
    }
    return item;
  });
}

const cardKey = (item: BoardItem) => JSON.stringify([item.label?.trim() ?? '', item.symbolId]);
const cellKey = (cell: TalkCell) => JSON.stringify([cell.label, cell.symbolId]);
const levelKey = (level: Scale['levels'][number]) =>
  JSON.stringify([level.label, level.strategy ?? '']);
const pageKey = (page: StoryPage) => page.text;

async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  const [left, right] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  const bytes = new Uint8Array(right);
  return new Uint8Array(left).every((byte, i) => byte === bytes[i]);
}

function mergeSymbol(incoming: SymbolRecord, local?: SymbolRecord): SymbolRecord {
  if (!local) return incoming;
  const merged = { ...incoming };
  if (!incoming.imageBlob && local.imageBlob) {
    merged.imageBlob = local.imageBlob;
    merged.imageVersion = local.imageVersion;
    merged.imageUrl = local.imageUrl ?? incoming.imageUrl;
  }
  // Renames don't change lastUsedAt. Preserve a teacher's local label even
  // when the imported symbol was used more recently on another device.
  if (local.labelUk.trim()) merged.labelUk = local.labelUk;
  if ((local.lastUsedAt ?? 0) >= (incoming.lastUsedAt ?? 0)) {
    merged.favourite = local.favourite;
    merged.lastUsedAt = local.lastUsedAt;
  }
  return merged;
}

/**
 * What an import did with the child screen of the file: took it, took it but could not store it
 * (it lasts until the app is closed), kept this device's own instead, or had nothing to decide.
 */
export type KidHomeOutcome = 'restored' | 'unsaved' | 'kept' | 'none';

@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly db = inject(APP_DB);
  private readonly kidHome = inject(KidHomeStore);

  /** How many recordings, and how many bytes of them, one backup file may carry. */
  readonly recordingLimits = {
    count: MAX_BACKUP_RECORDINGS,
    bytes: MAX_BACKUP_RECORDING_BYTES,
  };

  /** Those of `tiles` whose item is stored. Call it inside a transaction over these tables. */
  private async usableTiles(tiles: readonly KidTileConfig[]): Promise<KidTileConfig[]> {
    if (!tiles.length) return [];
    const [boards, stories, talkBoards, scales, settings] = await Promise.all([
      this.db.boards.toArray(),
      this.db.stories.toArray(),
      this.db.talkBoards.toArray(),
      this.db.scales.toArray(),
      this.db.settings.get('app'),
    ]);
    const sources = { boards, stories, talkBoards, scales, shelterPack: settings?.shelterPack };
    return resolveKidTiles(tiles, sources).map((tile) => tile.config);
  }

  private infoOf(records: RecordingRecord[]): RecordingExportInfo {
    const bytes = records.reduce((sum, record) => sum + record.blob.size, 0);
    return {
      count: records.length,
      bytes,
      fits:
        records.length <= this.recordingLimits.count &&
        bytes <= this.recordingLimits.bytes &&
        records.every((record) => record.blob.size <= MAX_RECORDING_BYTES),
    };
  }

  /** How many recordings (and how much) an export would carry, and whether they all fit. */
  async recordingExportInfo(): Promise<RecordingExportInfo> {
    const db = this.db;
    const [recordings, boards, talkBoards, scales, stories] = await db.transaction(
      'r',
      db.tables,
      () =>
        Promise.all([
          db.recordings.orderBy('createdAt').reverse().toArray(),
          db.boards.toArray(),
          db.talkBoards.toArray(),
          db.scales.toArray(),
          db.stories.toArray(),
        ]),
    );
    return this.infoOf(usedRecordings(recordings, boards, talkBoards, scales, stories));
  }

  /**
   * Builds the backup file. Recordings are never dropped silently: when they do not all fit,
   * this throws {@link RecordingsTooLargeError} unless the caller chose `recordings: 'omit'`, in
   * which case the file says so (`recordingsIncluded: false`).
   *
   * A photo or recording that can no longer be read never stops the rest from being saved. The
   * record of such a photo stays in the file, so its label survives and a merge finds the picture
   * on a device that still has it. `onUnreadable` is called when there are any: tell the teacher.
   */
  async exportBackup(
    options: {
      recordings?: 'include' | 'omit';
      onUnreadable?: (files: UnreadableFiles) => void;
    } = {},
  ): Promise<Blob> {
    const db = this.db;
    const [
      symbols,
      boards,
      stories,
      talkBoards,
      scales,
      passports,
      keyringSets,
      childProfiles,
      settings,
      recordings,
      kidTiles,
    ] = await db.transaction('r', db.tables, () =>
      Promise.all([
        db.symbols.toArray(),
        db.boards.toArray(),
        db.stories.toArray(),
        db.talkBoards.toArray(),
        db.scales.toArray(),
        db.passports.toArray(),
        db.keyringSets.toArray(),
        db.childProfiles.toArray(),
        db.settings.get('app'),
        db.recordings.orderBy('createdAt').reverse().toArray(),
        this.usableTiles(this.kidHome.tiles()),
      ]),
    );
    const used = usedRecordings(recordings, boards, talkBoards, scales, stories);
    const info = this.infoOf(used);
    const omit = options.recordings === 'omit';
    if (!omit && !info.fits) throw new RecordingsTooLargeError(info, this.recordingLimits.bytes);
    const tooLarge = new Error(
      `Резервна копія навіть без записів голосу перевищує ${megabytes(MAX_BACKUP_FILE_BYTES)} МБ. Зменште обсяг фотографій і спробуйте ще раз.`,
    );
    // Avoid allocating huge base64 strings when the images alone exceed the file limit.
    const imageBytes = symbols.reduce(
      (sum, symbol) => sum + 4 * Math.ceil((symbol.imageBlob?.size ?? 0) / 3),
      0,
    );
    if (imageBytes > MAX_BACKUP_FILE_BYTES) throw tooLarge;
    const kept = omit ? [] : used;
    // Photos and recordings make up nearly the whole file. Each is encoded on its own and handed to
    // the browser as a Blob part, so their text is never all in memory at once.
    const binaries = new BinaryParts();
    const backupRecordings: BackupRecording[] = [];
    const unreadable: UnreadableFiles = { photos: [], recordings: 0 };
    for (const { blob, mimeType, id, durationMs, createdAt } of kept) {
      const readable = await inMemory(blob).catch(() => undefined);
      if (!readable) {
        unreadable.recordings++;
        continue;
      }
      const audioBase64 = await encodeImage(new Blob([readable], { type: mimeType }));
      const item: BackupRecording = { id, mimeType, durationMs, createdAt, audioBase64 };
      // Older versions could store clips below the minimum accepted on restore.
      if (!validBackupRecording(item)) {
        throw new RecordingExportError(info, 'Деякі записи голосу пошкоджені або закороткі.');
      }
      backupRecordings.push({ ...item, audioBase64: binaries.add(audioBase64) });
    }
    const backupSymbols: BackupFile['symbols'] = [];
    for (const { imageBlob, ...symbol } of symbols) {
      const image = await readablePicture({ id: symbol.id, imageBlob }, (id) => db.symbols.get(id));
      if (image) {
        backupSymbols.push({ ...symbol, imageBase64: binaries.add(await encodeImage(image)) });
        continue;
      }
      // A pictogram whose file is gone can be downloaded again; a photo cannot.
      if (imageBlob && !symbol.imageUrl) unreadable.photos.push(symbol.labelUk);
      backupSymbols.push({ ...symbol, imageVersion: undefined });
    }
    const exportedAt = new Date().toISOString();
    const build = (carried: BackupRecording[], omitted: boolean): Blob => {
      const clean = withoutMissingRecordings(
        boards,
        talkBoards,
        scales,
        stories,
        new Set(carried.map(({ id }) => id)),
      );
      const backup: BackupFile = {
        app: 'visual-supports-ua',
        schemaVersion: backupSchemaVersionFor(
          clean.boards,
          clean.stories,
          passports,
          keyringSets,
          kidTiles,
        ),
        exportedAt,
        symbols: backupSymbols,
        boards: clean.boards,
        stories: clean.stories,
        talkBoards: clean.talkBoards,
        scales: clean.scales,
        // Only present when there are any, so other files stay readable by older apps.
        ...(passports.length ? { passports } : {}),
        ...(keyringSets.length ? { keyringSets } : {}),
        ...(kidTiles.length ? { kidHome: { tiles: kidTiles } } : {}),
        childProfiles,
        settings,
        recordings: carried,
        // Also false when some could not be read: an import then never takes an absent clip for one
        // the teacher removed, and a device that still has it keeps it.
        recordingsIncluded: !omitted && !unreadable.recordings,
        ...(omitted || unreadable.recordings
          ? { recordingsOmitted: omitted ? info.count : unreadable.recordings }
          : {}),
      };
      return new Blob(binaries.splice(JSON.stringify(backup)), { type: 'application/json' });
    };
    const file = build(backupRecordings, omit);
    if (file.size <= MAX_BACKUP_FILE_BYTES) {
      if (unreadable.photos.length || unreadable.recordings) options.onUnreadable?.(unreadable);
      return file;
    }
    // Offer to leave the recordings out only when the file without them could be restored.
    if (!kept.length || build([], true).size > MAX_BACKUP_FILE_BYTES) throw tooLarge;
    throw new RecordingExportError(
      info,
      `Разом із записами голосу розмір файлу перевищує ${megabytes(MAX_BACKUP_FILE_BYTES)} МБ.`,
    );
  }

  async inspectBackup(file: Blob) {
    assertBackupSize(file);
    const {
      boards,
      stories,
      talkBoards,
      scales,
      passports,
      keyringSets,
      symbols,
      childProfiles,
      recordings,
      recordingsOmitted,
      kidTiles,
    } = parseBackup(await file.text());
    return {
      boards: boards.length,
      stories: stories.length,
      talkBoards: talkBoards.length,
      scales: scales.length,
      passports: passports.length,
      keyringSets: keyringSets.length,
      symbols: symbols.length,
      /** Photos of which the file has only the label. */
      photosMissing: symbols.filter(({ source, imageBlob }) => source === 'photo' && !imageBlob)
        .length,
      profiles: childProfiles.length,
      recordings: recordings.length,
      recordingsOmitted,
      kidTiles: kidTiles.length,
    };
  }

  /** What a full replace would delete on this device. */
  async localCounts() {
    const [
      boards,
      stories,
      talkBoards,
      scales,
      passports,
      keyringSets,
      symbols,
      profiles,
      recordings,
    ] = await Promise.all([
      this.db.boards.count(),
      this.db.stories.count(),
      this.db.talkBoards.count(),
      this.db.scales.count(),
      this.db.passports.count(),
      this.db.keyringSets.count(),
      this.db.symbols.count(),
      this.db.childProfiles.count(),
      this.db.recordings.count(),
    ]);
    return {
      boards,
      stories,
      talkBoards,
      scales,
      passports,
      keyringSets,
      symbols,
      profiles,
      recordings,
    };
  }

  async clearAll(): Promise<void> {
    const { tables } = this.db;
    await this.db.transaction('rw', tables, () =>
      Promise.all(tables.map((table) => table.clear())),
    );
    announceDataCleared();
  }

  /** Keep both photos if the same id refers to different images on the two devices. */
  private async mergeSymbols(symbols: SymbolRecord[]) {
    const local = await this.db.symbols.bulkGet(symbols.map(({ id }) => id));
    const reserved = new Set(symbols.map(({ id }) => id));
    const remap = new Map<string, string>();
    const merged: SymbolRecord[] = [];
    for (const [index, incoming] of symbols.entries()) {
      const original = incoming.id;
      let existing = local[index];
      let suffix = 1;
      // Reuse a previous import of this photo on repeated merges. Never take another
      // incoming symbol's id, even if its row has not yet been written.
      while (existing && (incoming.source === 'photo' || existing.source === 'photo')) {
        if (
          existing.source === incoming.source &&
          (!incoming.imageBlob ||
            !existing.imageBlob ||
            // The local file is unreadable (see inMemory): same id and size, so the backup restores it.
            (await Dexie.waitFor(
              sameBytes(existing.imageBlob, incoming.imageBlob).catch(() => true),
            )))
        )
          break;
        do {
          // Board sharing accepts up to 64 letters, digits and hyphens after 'photo:'.
          const base = original
            .replace(/^photo:/, '')
            .replace(/[^a-z0-9-]/gi, '-')
            .slice(0, 48);
          incoming.id = 'photo:' + base + '-' + ++suffix;
        } while (reserved.has(incoming.id));
        existing = await this.db.symbols.get(incoming.id);
      }
      if (incoming.id !== original) {
        reserved.add(incoming.id);
        remap.set(original, incoming.id);
      }
      const next = mergeSymbol(incoming, existing);
      if (existing?.imageBlob && next.imageBlob === existing.imageBlob) {
        try {
          next.imageBlob = await Dexie.waitFor(inMemory(existing.imageBlob));
        } catch {
          // Unreadable (see inMemory). A photo has no other copy, so its record stays as it is.
          if (!next.imageUrl) continue;
          // A pictogram keeps its address and is downloaded again.
          delete next.imageBlob;
          delete next.imageVersion;
        }
      }
      merged.push(next);
    }
    await this.db.symbols.bulkPut(merged);
    return remap;
  }

  /** Resolve collisions once per clip, touching only the incoming owners that won the merge. */
  private async mergeRecordings(
    records: RecordingRecord[],
    boards: Board[],
    talkBoards: TalkBoard[],
    scales: Scale[],
    stories: Story[],
  ) {
    const owners = [
      ...boards.flatMap((board) => [...board.items, board.reward]),
      ...talkBoards.flatMap((board) => board.cells),
      ...scales.flatMap((scale) => scale.levels),
      ...stories.flatMap((story) => story.pages),
    ];
    const used = new Set(recordingIdsOf(owners));
    const incoming = records.filter(({ id }) => used.has(id));
    const local = await this.db.recordings.bulkGet(incoming.map(({ id }) => id));
    const remap = new Map<string, string>();
    const additions: RecordingRecord[] = [];
    for (const [i, clip] of incoming.entries()) {
      const existing = local[i];
      if (!existing) {
        additions.push(clip);
        continue;
      }
      // Blob reads are asynchronous outside IndexedDB. Keep the write transaction alive.
      const same = await Dexie.waitFor(
        sameBytes(existing.blob, clip.blob).catch(() => 'unreadable' as const),
      );
      if (same === true) continue;
      if (same === 'unreadable') {
        // Same id and size, but the local file is gone (see inMemory): the backup restores it.
        additions.push(clip);
        continue;
      }
      const id = newId();
      remap.set(clip.id, id);
      additions.push({ ...clip, id });
    }
    await this.db.recordings.bulkPut(additions);
    for (const item of owners) {
      if (item?.recordingId) item.recordingId = remap.get(item.recordingId) ?? item.recordingId;
    }
  }

  /**
   * Says what became of the child screen the file carries (see {@link restoreKidHome}).
   */
  async importBackup(file: Blob, mode: 'merge' | 'replace'): Promise<KidHomeOutcome> {
    assertBackupSize(file);
    const parsed = parseBackup(await file.text());
    const { symbols, settings, withoutRecordings, withoutBoardRecordings } = parsed;
    const db = this.db;
    const kidTiles = await db.transaction('rw', db.tables, async () => {
      // Pictures count as present when the file has them or, on merge, this device has them
      // (a pictogram id means the same picture everywhere; photos are only trusted from the file).
      const knownSymbols = new Set(symbols.map(({ id }) => id));
      if (mode === 'merge') {
        for (const id of await db.symbols.where('source').notEqual('photo').primaryKeys()) {
          knownSymbols.add(id);
        }
      }
      const { boards, stories, talkBoards, scales, passports, keyringSets, childProfiles } =
        pruneMissingSymbols(parsed, knownSymbols);
      // The file may carry clips nothing uses; restore only the ones a card, cell, level or page does.
      const recordings = usedRecordings(parsed.recordings, boards, talkBoards, scales, stories);
      // A board or story may reference a profile that was deleted on the exporting device.
      const withKnownProfile =
        <T extends { childProfileId?: string }>(known: Set<string>) =>
        (record: T): T => {
          if (!record.childProfileId || known.has(record.childProfileId)) return record;
          const copy = { ...record };
          delete copy.childProfileId;
          return copy;
        };
      if (mode === 'replace') {
        // Downloaded clips are device-local assets and carry no backup data.
        await Promise.all(
          db.tables
            .filter((table) => table.name !== db.voiceClips.name)
            .map((table) => table.clear()),
        );
        const known = new Set(childProfiles.map((p) => p.id));
        await db.symbols.bulkPut(symbols);
        await db.boards.bulkPut(boards.map(withKnownProfile(known)));
        await db.stories.bulkPut(stories.map(withKnownProfile(known)));
        await db.talkBoards.bulkPut(talkBoards);
        await db.scales.bulkPut(scales);
        await db.passports.bulkPut(passports);
        await db.keyringSets.bulkPut(keyringSets);
        await db.recordings.bulkPut(recordings);
        if (settings) await db.settings.put(settings);
        await db.childProfiles.bulkPut(childProfiles);
      } else {
        // Read and resolve conflicts under the same write lock. Local settings
        // (including implicit defaults) are only changed by a full restore.
        const localBoards = await db.boards.bulkGet(boards.map(({ id }) => id));
        const newBoards = boards.filter(
          (board, i) => !localBoards[i] || board.updatedAt > localBoards[i].updatedAt,
        );
        const localTalk = await db.talkBoards.bulkGet(talkBoards.map(({ id }) => id));
        const newTalk = talkBoards.filter(
          (board, i) => !localTalk[i] || board.updatedAt > localTalk[i].updatedAt,
        );
        const localScales = await db.scales.bulkGet(scales.map(({ id }) => id));
        const newScales = scales.filter(
          (scale, i) => !localScales[i] || scale.updatedAt > localScales[i].updatedAt,
        );
        const localStories = await db.stories.bulkGet(stories.map(({ id }) => id));
        const newStories = stories.filter(
          (story, i) => !localStories[i] || story.updatedAt > localStories[i].updatedAt,
        );
        const localPassports = await db.passports.bulkGet(passports.map(({ id }) => id));
        const newPassports = passports.filter(
          (passport, i) => !localPassports[i] || passport.updatedAt > localPassports[i].updatedAt,
        );
        const localKeyring = await db.keyringSets.bulkGet(keyringSets.map(({ id }) => id));
        const newKeyring: KeyringSet[] = keyringSets.filter(
          (set, i) => !localKeyring[i] || set.updatedAt > localKeyring[i].updatedAt,
        );
        const remap = await this.mergeSymbols(symbols);
        if (remap.size) {
          // These are parsed backup objects only. Local rows that win a tie keep their ids.
          const mapId = (id: string) => remap.get(id) ?? id;
          const mapPicture = (item: { symbolId: string | null } | null) => {
            if (item?.symbolId) item.symbolId = mapId(item.symbolId);
          };
          for (const passport of newPassports) {
            if (passport.photoId) passport.photoId = mapId(passport.photoId);
            for (const section of PASSPORT_SECTION_IDS)
              passport.sections[section].forEach(mapPicture);
          }
          for (const set of newKeyring) {
            for (const card of set.cards) {
              if (card.symbolId) card.symbolId = mapId(card.symbolId);
            }
          }
          for (const board of newBoards) {
            board.items.forEach(mapPicture);
            if (board.reward) mapPicture(board.reward);
            if (board.style.tokenShape) board.style.tokenShape = mapId(board.style.tokenShape);
          }
          for (const board of newTalk) board.cells.forEach(mapPicture);
          for (const scale of newScales) scale.levels.forEach(mapPicture);
          for (const story of newStories) {
            for (const page of story.pages) page.symbolIds = page.symbolIds.map(mapId);
          }
          for (const profile of childProfiles) {
            profile.favouriteRewardSymbolIds = profile.favouriteRewardSymbolIds.map(mapId);
          }
        }
        await db.passports.bulkPut(newPassports);
        await db.keyringSets.bulkPut(newKeyring);
        await this.mergeRecordings(recordings, newBoards, newTalk, newScales, newStories);
        // Compare stored ids after photo remapping, and attach local clips after import remapping.
        if (withoutBoardRecordings) {
          for (const board of newBoards) {
            const local = localBoards[boards.indexOf(board)];
            if (local)
              board.items = keepLocalClips(board.items, local.items, cardKey) as BoardItem[];
          }
        }
        if (withoutRecordings) {
          for (const board of newTalk) {
            const local = localTalk[talkBoards.indexOf(board)];
            if (local) board.cells = keepLocalClips(board.cells, local.cells, cellKey);
          }
          for (const scale of newScales) {
            const local = localScales[scales.indexOf(scale)];
            if (local)
              scale.levels = keepLocalClips(
                scale.levels,
                local.levels,
                levelKey,
              ) as typeof scale.levels;
          }
          for (const story of newStories) {
            const local = localStories[stories.indexOf(story)];
            if (local)
              story.pages = keepLocalClips(story.pages, local.pages, pageKey) as typeof story.pages;
          }
        }
        await db.talkBoards.bulkPut(newTalk);
        await db.scales.bulkPut(newScales);
        // Profiles have no updatedAt, so local profiles win and only new ones are added.
        const localProfileIds = new Set((await db.childProfiles.toArray()).map((p) => p.id));
        const newProfiles = childProfiles.filter((p) => !localProfileIds.has(p.id));
        await db.childProfiles.bulkAdd(newProfiles);
        const known = new Set([...localProfileIds, ...newProfiles.map((p) => p.id)]);
        await db.boards.bulkPut(newBoards.map(withKnownProfile(known)));
        await db.stories.bulkPut(newStories.map(withKnownProfile(known)));
        // The recordings of local boards, scales and stories that the import replaced may now be
        // unused. This runs after every owner has been written. A file exported without
        // recordings never deletes one here: it says nothing about them, so a clip whose words
        // changed stays stored and the start-up sweep removes it later (a day after it was made).
        if (!withoutBoardRecordings) {
          await deleteUnreferencedRecordings(
            db,
            newBoards.flatMap((board) => {
              const local = localBoards[boards.indexOf(board)];
              return local ? boardRecordingIds(local) : [];
            }),
          );
        }
        if (!withoutRecordings) {
          await deleteUnreferencedRecordings(db, [
            ...newTalk.flatMap((board) => {
              const local = localTalk[talkBoards.indexOf(board)];
              return local ? recordingIdsOf(local.cells) : [];
            }),
            ...newScales.flatMap((scale) => {
              const local = localScales[scales.indexOf(scale)];
              return local ? recordingIdsOf(local.levels) : [];
            }),
            ...newStories.flatMap((story) => {
              const local = localStories[stories.indexOf(story)];
              return local ? recordingIdsOf(local.pages) : [];
            }),
          ]);
        }
      }
      return {
        incoming: await this.usableTiles(parsed.kidTiles),
        local: await this.usableTiles(this.kidHome.tiles()),
      };
    });
    if (mode === 'replace') announceDataCleared();
    return this.restoreKidHome(kidTiles.incoming, kidTiles.local, mode);
  }

  /**
   * The child screen is one arrangement an adult made for one device, with no date to compare. A
   * merge therefore takes it from the file only when this device has none; mixing two sets of at
   * most six tiles, or replacing one silently, would change what a child sees. A full restore takes
   * the file's. A file without one (an older app wrote it) leaves the tiles that still work.
   */
  private restoreKidHome(
    incoming: KidTileConfig[],
    local: KidTileConfig[],
    mode: 'merge' | 'replace',
  ): KidHomeOutcome {
    const take = incoming.length > 0 && (mode === 'replace' || !local.length);
    const next = take ? incoming : local;
    const ids = (tiles: readonly KidTileConfig[]) => tiles.map(({ id }) => id).join();
    // The file's tiles are always written: the same ones may so far be only in memory.
    const saved = (!take && ids(next) === ids(this.kidHome.tiles())) || this.kidHome.setTiles(next);
    if (!incoming.length) return 'none';
    if (!take) return ids(incoming) === ids(local) ? 'none' : 'kept';
    return saved ? 'restored' : 'unsaved';
  }
}
