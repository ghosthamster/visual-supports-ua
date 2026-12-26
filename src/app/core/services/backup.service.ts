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
  kidHomeSetList,
  type KidHomeSets,
  type KidTileConfig,
  parseKidHomeConfig,
  parseKidHomeSets,
  resolveKidTiles,
} from '../../features/kid-home/kid-home-config';
import { KidHomeStore } from '../../features/kid-home/kid-home-store';
import { type DatedItem, stampedOver, withSafeContentEdit } from '../content-edit';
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
import { validKeyringSet } from '../keyring';
import { clearScaleSymbol, validScale, type Scale } from '../scale';
import { parseDays } from '../week';
import { validTalkBoard, type TalkBoard } from '../talk-board';
import { cleanWorksheet, clearWorksheetSymbol, worksheetSymbolIds } from '../worksheet';
import { APP_DB } from './app-db';
import {
  MERGE_KIND_KEYS,
  MERGE_KINDS,
  type MergeChoice,
  type MergeKindKey,
  type MergePreview,
  type MergeRow,
  newerSide,
  silentKey,
  withSpokenWords,
} from './backup-merge';
import { clearBoardSymbol } from './board-repository';
import { newId, titleWithChild } from './record-utils';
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
    (item.cancelled === undefined || item.cancelled === true) &&
    (item.replaces === undefined || item.replaces === true) &&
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
    (board.style.wordsOnly === undefined || typeof board.style.wordsOnly === 'boolean') &&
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
  // Version 12 only adds the optional `cancelled` and `replaces` of board cards.
  [11, (file) => ({ ...file, schemaVersion: 12 })],
  // Version 13 only adds `worksheets`; older files simply have none.
  [12, (file) => ({ ...file, schemaVersion: 13 })],
  // Version 14 only adds `kidHomeSets`; older files simply have none.
  [13, (file) => ({ ...file, schemaVersion: 14 })],
  // Version 15 only adds a kind of worksheet.
  [14, (file) => ({ ...file, schemaVersion: 15 })],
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
  const { schemaVersion } = backup;
  try {
    backup = migrate(backup);
    const { settings, boards, stories, talkBoards = [], scales, childProfiles } = backup;
    const { passports = [], keyringSets = [], worksheets = [] } = backup;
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
      !validRecords(worksheets, (sheet) => !!cleanWorksheet(sheet)) ||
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

    // Such a file never says «this card has no recording»: the app that wrote it either did not know
    // of them, or had none on any board.
    const withoutBoardRecordings =
      schemaVersion < BACKUP_BOARD_RECORDING_SCHEMA_VERSION ||
      !boards.some((board) => boardRecordingIds(board).length);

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
      boards: clean.boards.map(withSafeContentEdit),
      stories: clean.stories.map(withSafeContentEdit),
      talkBoards: clean.talkBoards.map(withSafeContentEdit),
      scales: clean.scales.map(withSafeContentEdit),
      passports: passports.map(withSafeContentEdit),
      keyringSets: keyringSets.map(withSafeContentEdit),
      worksheets: worksheets.map((sheet) => withSafeContentEdit(cleanWorksheet(sheet)!)),
      childProfiles,
      settings: cleanSettings(settings),
      // Like the shelter pack, never a reason to reject a file: each tile is rebuilt from the
      // fields it may have, and one that is invalid is dropped.
      kidTiles: parseKidHomeConfig(backup.kidHome).tiles,
      kidSets: parseKidHomeSets(backup.kidHomeSets),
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
    | 'boards'
    | 'stories'
    | 'talkBoards'
    | 'scales'
    | 'passports'
    | 'keyringSets'
    | 'worksheets'
    | 'childProfiles'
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
  const worksheets = data.worksheets.map((sheet) =>
    clearMissing(sheet, worksheetSymbolIds(sheet), known, clearWorksheetSymbol),
  );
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
    worksheets,
    childProfiles,
  };
}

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

/** What a merge did with the boards, stories and other items of the file. */
export interface MergeOutcome {
  /** New here. */
  added: number;
  /** The names of this device's older versions that gave way to the file's. */
  replaced: string[];
  /** Differed, and this device's version stayed. */
  kept: number;
  /** Differed, and the file's version was added next to this device's. */
  copies: number;
}

/** What an import did with the children's own sets of tiles, for a file that has any. */
export interface KidSetsOutcome {
  /** Children whose set was taken from the file. */
  taken: number;
  /** Children whose set differed, and this device's stayed. */
  kept: number;
  /** False when the browser could not store them: they last until the app is closed. */
  saved: boolean;
}

export interface ImportOutcome {
  kidHome: KidHomeOutcome;
  kidSets?: KidSetsOutcome;
  /** Absent after a full restore. */
  merged?: MergeOutcome;
}

/** A recording of the file next to the one this device has under the same id. */
type ClipState = 'absent' | 'same' | 'different' | 'unreadable';

interface MergePlan {
  symbols: { incoming: SymbolRecord; existing?: SymbolRecord }[];
  rows: MergeRow[];
  newProfiles: ChildProfile[];
  /** Those of this device: they say whose an item here is. */
  localProfiles: ChildProfile[];
  recordings: RecordingRecord[];
  clips: ReadonlyMap<string, ClipState>;
}

/** An item of the file and one of this device, to compare by their recordings. */
type VoicePair = Pick<MergeRow, 'kind' | 'incoming'> & { local: DatedItem };

type ParsedBackup = ReturnType<typeof parseBackup>;

/** Whether the file says nothing about the recordings of this kind of item. */
function silentAbout(kind: MergeKindKey, parsed: ParsedBackup): boolean {
  return kind === 'boards' ? parsed.withoutBoardRecordings : parsed.withoutRecordings;
}

/** A board or story may reference a profile that was deleted on the exporting device. */
function withKnownProfile<T extends { childProfileId?: string }>(
  known: ReadonlySet<string>,
): (record: T) => T {
  return (record) => {
    if (!record.childProfileId || known.has(record.childProfileId)) return record;
    const copy = { ...record };
    delete copy.childProfileId;
    return copy;
  };
}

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

  /**
   * The sets of children that are stored, each with its usable tiles; one with none left is dropped.
   * Call it like {@link usableTiles}.
   */
  private async usableSets(sets: KidHomeSets): Promise<KidHomeSets> {
    const ids = [...sets.keys()];
    if (!ids.length) return new Map();
    const profiles = await this.db.childProfiles.bulkGet(ids);
    const usable = await Promise.all(
      ids.map(async (id, i) => [id, profiles[i] ? await this.usableTiles(sets.get(id)!) : []]),
    );
    return new Map((usable as [string, KidTileConfig[]][]).filter(([, tiles]) => tiles.length));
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
      worksheets,
      childProfiles,
      settings,
      recordings,
      kidTiles,
      kidSets,
    ] = await db.transaction('r', db.tables, () =>
      Promise.all([
        db.symbols.toArray(),
        db.boards.toArray(),
        db.stories.toArray(),
        db.talkBoards.toArray(),
        db.scales.toArray(),
        db.passports.toArray(),
        db.keyringSets.toArray(),
        db.worksheets.toArray(),
        db.childProfiles.toArray(),
        db.settings.get('app'),
        db.recordings.orderBy('createdAt').reverse().toArray(),
        this.usableTiles(this.kidHome.commonTiles()),
        this.usableSets(this.kidHome.sets()),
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
          worksheets,
          kidHomeSetList(kidSets),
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
        ...(worksheets.length ? { worksheets } : {}),
        ...(kidTiles.length ? { kidHome: { tiles: kidTiles } } : {}),
        ...(kidSets.size ? { kidHomeSets: kidHomeSetList(kidSets) } : {}),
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

  /** What is in the file, and how it compares with what is on this device. Changes nothing. */
  async inspectBackup(file: Blob) {
    assertBackupSize(file);
    const parsed = parseBackup(await file.text());
    const {
      boards,
      stories,
      talkBoards,
      scales,
      passports,
      keyringSets,
      worksheets,
      symbols,
      childProfiles,
      recordings,
      recordingsOmitted,
      kidTiles,
      kidSets,
    } = parsed;
    // Counted first: the plan moves and drops references of the parsed records.
    const counts = {
      boards: boards.length,
      stories: stories.length,
      talkBoards: talkBoards.length,
      scales: scales.length,
      passports: passports.length,
      keyringSets: keyringSets.length,
      worksheets: worksheets.length,
      symbols: symbols.length,
      /** Photos of which the file has only the label. */
      photosMissing: symbols.filter(({ source, imageBlob }) => source === 'photo' && !imageBlob)
        .length,
      profiles: childProfiles.length,
      recordings: recordings.length,
      recordingsOmitted,
      kidTiles: kidTiles.length,
      kidSets: kidSets.size,
    };
    const { rows, localProfiles } = await this.db.transaction('r', this.db.tables, () =>
      this.planMerge(parsed),
    );
    const merge: MergePreview = {
      fresh: rows.filter(({ state }) => state === 'fresh').length,
      differing: rows.flatMap(({ state, kind, local, newer }) =>
        state === 'differs' && local
          ? [
              {
                kind,
                title: titleWithChild(MERGE_KINDS[kind].title(local), local, localProfiles),
                newer,
              },
            ]
          : [],
      ),
    };
    return { ...counts, merge };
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
      worksheets,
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
      this.db.worksheets.count(),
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
      worksheets,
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

  /**
   * Keep both photos if the same id refers to different images on the two devices: the file's then
   * gets another id. Only reads; {@link writeSymbols} stores the result.
   */
  private async resolveSymbols(symbols: SymbolRecord[]) {
    const local = await this.db.symbols.bulkGet(symbols.map(({ id }) => id));
    const reserved = new Set(symbols.map(({ id }) => id));
    const remap = new Map<string, string>();
    const pairs: MergePlan['symbols'] = [];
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
      pairs.push({ incoming, existing });
    }
    return { pairs, remap };
  }

  private async writeSymbols(pairs: MergePlan['symbols']): Promise<void> {
    const merged: SymbolRecord[] = [];
    for (const { incoming, existing } of pairs) {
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
  }

  private async compareClips(records: readonly RecordingRecord[]) {
    const local = await this.db.recordings.bulkGet(records.map(({ id }) => id));
    const states = new Map<string, ClipState>();
    for (const [i, { id, blob }] of records.entries()) {
      const existing = local[i];
      if (!existing) {
        states.set(id, 'absent');
        continue;
      }
      // Blob reads are asynchronous outside IndexedDB. Keep the transaction alive.
      const same = await Dexie.waitFor(sameBytes(existing.blob, blob).catch(() => undefined));
      // Unreadable: same id and size, but the local file is gone (see inMemory).
      states.set(id, same === undefined ? 'unreadable' : same ? 'same' : 'different');
    }
    return states;
  }

  /**
   * Which of these pairs with equal words and pictures also have the same recording in every place.
   * Where the file knows nothing of recordings, it agrees.
   *
   * All of them at once, with one read: over a long chain of `await`s that touch no table Dexie
   * forgets its transaction, and what follows would run outside it.
   */
  private async soundAlike(
    pairs: readonly VoicePair[],
    { recordings, clips }: Pick<MergePlan, 'recordings' | 'clips'>,
    parsed: ParsedBackup,
  ): Promise<ReadonlySet<VoicePair>> {
    const voicesOf = ({ kind, incoming, local }: VoicePair) => {
      const { voices } = MERGE_KINDS[kind];
      const here = voices(local);
      return voices(incoming).map((item, i) => [item?.recordingId, here[i]?.recordingId] as const);
    };
    const keyOf = (theirs: string, mine: string) => JSON.stringify([theirs, mine]);
    const asked = new Map<string, readonly [string, string]>();
    for (const [theirs, mine] of pairs.flatMap(voicesOf)) {
      if (theirs && mine && theirs !== mine) asked.set(keyOf(theirs, mine), [theirs, mine]);
    }
    const equal = new Set<string>();
    if (asked.size) {
      const byId = new Map(recordings.map((clip) => [clip.id, clip]));
      const stored = await this.db.recordings.bulkGet([...asked.values()].map(([, mine]) => mine));
      const compare = [...asked].map(async ([key, [theirs]], i) => {
        const [clip, own] = [byId.get(theirs), stored[i]];
        if (clip && own && (await sameBytes(own.blob, clip.blob).catch(() => false)))
          equal.add(key);
      });
      await Dexie.waitFor(Promise.all(compare));
    }
    return new Set(
      pairs.filter((pair) =>
        voicesOf(pair).every(([theirs, mine]) => {
          if (theirs === mine) return !theirs || clips.get(theirs) !== 'different';
          if (!theirs) return silentAbout(pair.kind, parsed);
          return !!mine && equal.has(keyOf(theirs, mine));
        }),
      ),
    );
  }

  /**
   * Compares the file with this device, item by item. Only reads, so the question before a merge
   * and the merge itself go by the same rules. Call it inside a transaction over all tables: a
   * merge plans again under its write lock, because another tab may have saved something since.
   */
  private async planMerge(parsed: ParsedBackup): Promise<MergePlan> {
    const db = this.db;
    // Pictures count as present when the file or this device has them (a pictogram id means the
    // same picture everywhere; photos are only trusted from the file).
    const knownSymbols = new Set(parsed.symbols.map(({ id }) => id));
    for (const id of await db.symbols.where('source').notEqual('photo').primaryKeys()) {
      knownSymbols.add(id);
    }
    const file = pruneMissingSymbols(parsed, knownSymbols);
    const { pairs, remap } = await this.resolveSymbols(parsed.symbols);
    const mapId = (id: string) => remap.get(id) ?? id;
    for (const profile of file.childProfiles) {
      profile.favouriteRewardSymbolIds = profile.favouriteRewardSymbolIds.map(mapId);
    }
    // Profiles have no date, so local profiles win and only new ones are added.
    const localProfiles = await db.childProfiles.toArray();
    const localIds = new Set(localProfiles.map(({ id }) => id));
    const newProfiles = file.childProfiles.filter(({ id }) => !localIds.has(id));
    const knownProfiles = new Set([...localIds, ...newProfiles.map(({ id }) => id)]);
    const items: Record<MergeKindKey, DatedItem[]> = {
      ...file,
      boards: file.boards.map(withKnownProfile(knownProfiles)),
      stories: file.stories.map(withKnownProfile(knownProfiles)),
    };
    // The file may carry clips nothing uses; take only the ones a card, cell, level or page does.
    const recordings = usedRecordings(
      parsed.recordings,
      file.boards,
      file.talkBoards,
      file.scales,
      file.stories,
    );
    const clips = await this.compareClips(recordings);
    const there = new Map(pairs.map(({ incoming }) => [incoming.id, incoming.labelUk]));
    const here = new Map(
      pairs.map(({ incoming, existing }) => [
        incoming.id,
        existing?.labelUk.trim() ? existing.labelUk : incoming.labelUk,
      ]),
    );

    const rows: MergeRow[] = [];
    const alike: VoicePair[] = [];
    for (const kind of MERGE_KIND_KEYS) {
      const { table, mapPictures } = MERGE_KINDS[kind];
      const locals = await table(db).bulkGet(items[kind].map(({ id }) => id));
      for (const [i, item] of items[kind].entries()) {
        // Parsed objects only. This device's rows keep their picture ids.
        if (remap.size) mapPictures(item, mapId);
        const incoming =
          kind === 'boards' ? withSpokenWords(item as unknown as Board, there, here) : item;
        const local = locals[i];
        if (!local) {
          rows.push({ kind, incoming, state: 'fresh', newer: 'file' });
          continue;
        }
        const key = silentKey(local);
        const row: MergeRow & VoicePair = {
          kind,
          incoming,
          local,
          state: 'differs',
          newer: newerSide(incoming, local),
        };
        rows.push(row);
        if (silentKey(item) === key || silentKey(incoming) === key) alike.push(row);
      }
    }
    const same = await this.soundAlike(alike, { recordings, clips }, parsed);
    for (const row of rows) if (same.has(row as VoicePair)) row.state = 'same';
    return { symbols: pairs, rows, newProfiles, localProfiles, recordings, clips };
  }

  /** Stores the clips of the items taken from the file; one whose id is taken here gets a new id. */
  private async mergeRecordings(taken: readonly MergeRow[], { recordings, clips }: MergePlan) {
    const owners = taken.flatMap(({ kind, incoming }) => MERGE_KINDS[kind].voices(incoming));
    const used = new Set(recordingIdsOf(owners));
    const remap = new Map<string, string>();
    const additions: RecordingRecord[] = [];
    for (const clip of recordings) {
      const state = clips.get(clip.id);
      // The backup restores a lost file, also for an item that stays as it is.
      if (state === 'unreadable' || (used.has(clip.id) && state === 'absent')) additions.push(clip);
      else if (used.has(clip.id) && state === 'different') {
        const id = newId();
        remap.set(clip.id, id);
        additions.push({ ...clip, id });
      }
    }
    await this.db.recordings.bulkPut(additions);
    for (const item of owners) {
      if (item?.recordingId) item.recordingId = remap.get(item.recordingId) ?? item.recordingId;
    }
  }

  /** Those of `copies` that an earlier merge has already added next to this device's version. */
  private async alreadyAdded(
    copies: readonly MergeRow[],
    plan: MergePlan,
    parsed: ParsedBackup,
  ): Promise<ReadonlySet<DatedItem>> {
    const pairs: VoicePair[] = [];
    for (const key of new Set(copies.map(({ kind }) => kind))) {
      const byContent = new Map<string, DatedItem[]>();
      for (const local of await MERGE_KINDS[key].table(this.db).toArray()) {
        const content = silentKey(local);
        byContent.set(content, [...(byContent.get(content) ?? []), local]);
      }
      for (const { kind, incoming } of copies) {
        if (kind !== key) continue;
        for (const local of byContent.get(silentKey(incoming)) ?? []) {
          pairs.push({ kind, incoming, local });
        }
      }
    }
    return new Set([...(await this.soundAlike(pairs, plan, parsed))].map((pair) => pair.incoming));
  }

  /** Call inside a write transaction over all tables. */
  private async merge(parsed: ParsedBackup, choice: MergeChoice): Promise<MergeOutcome> {
    const db = this.db;
    const plan = await this.planMerge(parsed);
    const outcome: MergeOutcome = { added: 0, replaced: [], kept: 0, copies: 0 };
    const taken: MergeRow[] = [];
    const replaced: MergeRow[] = [];
    const copies: MergeRow[] = [];
    for (const row of plan.rows) {
      const { title, markFromFile } = MERGE_KINDS[row.kind];
      if (row.state === 'same') continue;
      if (!row.local) {
        outcome.added++;
        taken.push(row);
      } else if (choice === 'newer' && row.newer === 'file') {
        outcome.replaced.push(titleWithChild(title(row.local), row.local, plan.localProfiles));
        taken.push(row);
        replaced.push(row);
      } else if (choice === 'both') {
        row.incoming.id = newId();
        markFromFile(row.incoming);
        copies.push(row);
      } else outcome.kept++;
    }
    const added = await this.alreadyAdded(copies, plan, parsed);
    for (const row of copies) {
      if (added.has(row.incoming)) outcome.kept++;
      else {
        outcome.copies++;
        taken.push(row);
      }
    }
    await this.writeSymbols(plan.symbols);
    await db.childProfiles.bulkAdd(plan.newProfiles);
    await this.mergeRecordings(taken, plan);
    for (const { kind, incoming, local } of taken) {
      // After the pictures and clips of the file have their final ids.
      if (local && silentAbout(kind, parsed)) MERGE_KINDS[kind].keepLocalClips(incoming, local);
    }
    for (const key of MERGE_KIND_KEYS) {
      const rows = taken
        .filter(({ kind }) => kind === key)
        .map((row) =>
          row.local && row.incoming.id === row.local.id
            ? stampedOver(row.local, row.incoming)
            : row.incoming,
        );
      await MERGE_KINDS[key].table(db).bulkPut(rows);
    }
    // The recordings of local versions that gave way may now be unused. This runs after every owner
    // has been written, and an item that stayed keeps its clips. A file exported without recordings
    // never deletes one here: it says nothing about them, so a clip whose words changed stays
    // stored and the start-up sweep removes it later (a day after it was made).
    await deleteUnreferencedRecordings(
      db,
      replaced
        .filter(({ kind }) => !silentAbout(kind, parsed))
        .flatMap(({ kind, local }) => recordingIdsOf(MERGE_KINDS[kind].voices(local!))),
    );
    return outcome;
  }

  /**
   * Restores or merges a file in one transaction: when it is interrupted at any moment (the tab is
   * closed, the disk is full), the browser keeps everything as it was before.
   *
   * `choice` is for the items that differ (see {@link inspectBackup}). By default the version whose
   * content was edited last stays. An item with the same content is never written: this device keeps
   * its own ticks, tokens and choices.
   */
  async importBackup(
    file: Blob,
    mode: 'merge' | 'replace',
    choice: MergeChoice = 'newer',
  ): Promise<ImportOutcome> {
    assertBackupSize(file);
    const parsed = parseBackup(await file.text());
    const db = this.db;
    const { merged, incoming, local, sets, localSets } = await db.transaction(
      'rw',
      db.tables,
      async () => {
        // Local settings (including implicit defaults) are only changed by a full restore.
        const merged = mode === 'merge' ? await this.merge(parsed, choice) : undefined;
        if (mode === 'replace') await this.replaceAll(parsed);
        return {
          merged,
          incoming: await this.usableTiles(parsed.kidTiles),
          local: await this.usableTiles(this.kidHome.commonTiles()),
          sets: await this.usableSets(parsed.kidSets),
          localSets: await this.usableSets(this.kidHome.sets()),
        };
      },
    );
    if (mode === 'replace') announceDataCleared();
    const kidHome = this.restoreKidHome(incoming, local, mode);
    const kidSets = this.restoreKidSets(sets, localSets, mode);
    return { kidHome, ...(kidSets ? { kidSets } : {}), ...(merged ? { merged } : {}) };
  }

  /** Call inside a write transaction over all tables. */
  private async replaceAll(parsed: ParsedBackup): Promise<void> {
    const db = this.db;
    const { symbols, settings } = parsed;
    const pruned = pruneMissingSymbols(parsed, new Set(symbols.map(({ id }) => id)));
    const { boards, stories, talkBoards, scales, passports, keyringSets, childProfiles } = pruned;
    // Downloaded clips are device-local assets and carry no backup data.
    await Promise.all(
      db.tables.filter((table) => table.name !== db.voiceClips.name).map((table) => table.clear()),
    );
    const known = new Set(childProfiles.map((p) => p.id));
    await db.symbols.bulkPut(symbols);
    await db.boards.bulkPut(boards.map(withKnownProfile(known)));
    await db.stories.bulkPut(stories.map(withKnownProfile(known)));
    await db.talkBoards.bulkPut(talkBoards);
    await db.scales.bulkPut(scales);
    await db.passports.bulkPut(passports);
    await db.keyringSets.bulkPut(keyringSets);
    await db.worksheets.bulkPut(pruned.worksheets);
    // The file may carry clips nothing uses; restore only the ones a card, cell, level or page does.
    await db.recordings.bulkPut(
      usedRecordings(parsed.recordings, boards, talkBoards, scales, stories),
    );
    if (settings) await db.settings.put(settings);
    await db.childProfiles.bulkPut(childProfiles);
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
    const saved =
      (!take && ids(next) === ids(this.kidHome.commonTiles())) || this.kidHome.setTiles(next);
    if (!incoming.length) return 'none';
    if (!take) return ids(incoming) === ids(local) ? 'none' : 'kept';
    return saved ? 'restored' : 'unsaved';
  }

  /**
   * The children's own sets, by the rules of {@link restoreKidHome} for each child: a merge adds the
   * set of a child who has none here, a full restore takes the file's.
   */
  private restoreKidSets(
    incoming: KidHomeSets,
    local: KidHomeSets,
    mode: 'merge' | 'replace',
  ): KidSetsOutcome | undefined {
    if (!incoming.size) {
      // As with the common tiles: a file that says nothing leaves what still works.
      if (mode === 'replace' && this.kidHome.sets().size) this.kidHome.setSets(local);
      return undefined;
    }
    const key = (tiles?: readonly KidTileConfig[]) => tiles?.map(({ id }) => id).join();
    const taken = [...incoming].filter(([id]) => mode === 'replace' || !local.has(id));
    const kept =
      mode === 'replace'
        ? 0
        : [...incoming].filter(([id, tiles]) => local.has(id) && key(tiles) !== key(local.get(id)))
            .length;
    const next = mode === 'replace' ? incoming : new Map([...this.kidHome.sets(), ...taken]);
    const saved = !taken.length || this.kidHome.setSets(next);
    return { taken: taken.length, kept, saved };
  }
}
