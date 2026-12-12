import { inject, Injectable } from '@angular/core';
import {
  BACKUP_SCHEMA_VERSION,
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
  type Board,
  type BoardItem,
  type ChildProfile,
  type Story,
  type StoryPage,
  type SymbolRecord,
} from '../models';
import { validScale } from '../scale';
import { validTalkBoard } from '../talk-board';
import { APP_DB } from './app-db';
import { newId } from './record-utils';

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
  return `data:${blob.type};base64,${data}`;
}

function decodeImage(data: string): Blob {
  const match = /^data:([^,]*);base64,(.*)$/.exec(data);
  if (!match) throw new Error(invalidBackup);
  const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: match[1] });
}

function strings(value: unknown): boolean {
  return Array.isArray(value) && value.every((word) => typeof word === 'string');
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function validItem(item: BoardItem): boolean {
  return (
    (item.symbolId === null || typeof item.symbolId === 'string') &&
    typeof item.done === 'boolean' &&
    optionalString(item.label) &&
    optionalString(item.heading) &&
    optionalString(item.color)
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
    ['firstThen', 'schedule', 'token', 'choice'].includes(board.type) &&
    typeof board.title === 'string' &&
    optionalString(board.header) &&
    optionalString(board.childProfileId) &&
    Number.isFinite(board.createdAt) &&
    Number.isFinite(board.updatedAt) &&
    Array.isArray(board.items) &&
    board.items.every(validItem) &&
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
    (board.style.printCardMode === undefined ||
      PRINT_CARD_MODES.includes(board.style.printCardMode)) &&
    (board.style.printCopies === undefined ||
      (Number.isInteger(board.style.printCopies) && board.style.printCopies >= 1)) &&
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
    typeof page.text === 'string'
  );
}

function validStory(story: Story): boolean {
  return (
    typeof story.title === 'string' &&
    optionalString(story.childProfileId) &&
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
    typeof profile.boardColor === 'string'
  );
}

function validSymbol(symbol: BackupFile['symbols'][number]): boolean {
  return (
    ['arasaac', 'photo', 'dyvogra', 'mulberry'].includes(symbol.source) &&
    typeof symbol.sourceId === 'string' &&
    typeof symbol.labelUk === 'string' &&
    typeof symbol.attribution === 'string' &&
    strings(symbol.keywords) &&
    !('imageBlob' in symbol) &&
    optionalString(symbol.imageBase64) &&
    optionalString(symbol.imageVersion) &&
    (symbol.imageUrl === undefined ||
      symbol.imageUrl.startsWith('https://static.arasaac.org/') ||
      symbol.imageUrl.startsWith('https://api.arasaac.org/')) &&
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
]);

function migrate(backup: BackupFile): BackupFile {
  for (let version = backup.schemaVersion; version < BACKUP_SCHEMA_VERSION; version++) {
    const upgrade = migrations.get(version);
    if (!upgrade) throw new Error(invalidBackup);
    backup = upgrade(backup);
  }
  return backup;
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
  try {
    backup = migrate(backup);
    const { settings, boards, stories, talkBoards = [], scales, childProfiles } = backup;
    if (
      backup.schemaVersion !== BACKUP_SCHEMA_VERSION ||
      typeof backup.exportedAt !== 'string' ||
      !Number.isFinite(Date.parse(backup.exportedAt)) ||
      !validRecords(boards, validBoard) ||
      !validRecords(stories, validStory) ||
      !validRecords(talkBoards, validTalkBoard) ||
      !validRecords(scales, validScale) ||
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
      imageBase64 === undefined
        ? symbol
        : {
            ...symbol,
            imageBlob: decodeImage(imageBase64),
            imageVersion: symbol.imageVersion ?? newId(),
          },
    );
    return { symbols, boards, stories, talkBoards, scales, childProfiles, settings };
  } catch {
    throw new Error(invalidBackup);
  }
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

@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly db = inject(APP_DB);

  async exportBackup(): Promise<Blob> {
    const db = this.db;
    const [symbols, boards, stories, talkBoards, scales, childProfiles, settings] =
      await db.transaction('r', db.tables, () =>
        Promise.all([
          db.symbols.toArray(),
          db.boards.toArray(),
          db.stories.toArray(),
          db.talkBoards.toArray(),
          db.scales.toArray(),
          db.childProfiles.toArray(),
          db.settings.get('app'),
        ]),
      );
    const backup: BackupFile = {
      app: 'visual-supports-ua',
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      symbols: await Promise.all(
        symbols.map(async ({ imageBlob, ...symbol }) => ({
          ...symbol,
          imageBase64: imageBlob ? await encodeImage(imageBlob) : undefined,
        })),
      ),
      boards,
      stories,
      talkBoards,
      scales,
      childProfiles,
      settings,
    };
    return new Blob([JSON.stringify(backup)], { type: 'application/json' });
  }

  async inspectBackup(file: Blob) {
    const { boards, stories, talkBoards, scales, symbols, childProfiles } = parseBackup(
      await file.text(),
    );
    return {
      boards: boards.length,
      stories: stories.length,
      talkBoards: talkBoards.length,
      scales: scales.length,
      symbols: symbols.length,
      profiles: childProfiles.length,
    };
  }

  /** What a full replace would delete on this device. */
  async localCounts() {
    const [boards, stories, talkBoards, scales, symbols, profiles] = await Promise.all([
      this.db.boards.count(),
      this.db.stories.count(),
      this.db.talkBoards.count(),
      this.db.scales.count(),
      this.db.symbols.count(),
      this.db.childProfiles.count(),
    ]);
    return { boards, stories, talkBoards, scales, symbols, profiles };
  }

  async clearAll(): Promise<void> {
    const { tables } = this.db;
    await this.db.transaction('rw', tables, () =>
      Promise.all(tables.map((table) => table.clear())),
    );
  }

  async importBackup(file: Blob, mode: 'merge' | 'replace'): Promise<void> {
    const { symbols, boards, stories, talkBoards, scales, childProfiles, settings } = parseBackup(
      await file.text(),
    );
    const db = this.db;
    await db.transaction('rw', db.tables, async () => {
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
        await Promise.all(db.tables.map((table) => table.clear()));
        const known = new Set(childProfiles.map((p) => p.id));
        await db.symbols.bulkPut(symbols);
        await db.boards.bulkPut(boards.map(withKnownProfile(known)));
        await db.stories.bulkPut(stories.map(withKnownProfile(known)));
        await db.talkBoards.bulkPut(talkBoards);
        await db.scales.bulkPut(scales);
        if (settings) await db.settings.put(settings);
        await db.childProfiles.bulkPut(childProfiles);
      } else {
        // Read and resolve conflicts under the same write lock. Local settings
        // (including implicit defaults) are only changed by a full restore.
        const localTalk = await db.talkBoards.bulkGet(talkBoards.map(({ id }) => id));
        await db.talkBoards.bulkPut(
          talkBoards.filter(
            (board, i) => !localTalk[i] || board.updatedAt > localTalk[i].updatedAt,
          ),
        );
        const localScales = await db.scales.bulkGet(scales.map(({ id }) => id));
        await db.scales.bulkPut(
          scales.filter((scale, i) => !localScales[i] || scale.updatedAt > localScales[i].updatedAt),
        );
        const localSymbols = await db.symbols.bulkGet(symbols.map(({ id }) => id));
        const localBoards = await db.boards.bulkGet(boards.map(({ id }) => id));
        const localStories = await db.stories.bulkGet(stories.map(({ id }) => id));
        await db.symbols.bulkPut(symbols.map((symbol, i) => mergeSymbol(symbol, localSymbols[i])));
        // Profiles have no updatedAt, so local profiles win and only new ones are added.
        const localProfileIds = new Set((await db.childProfiles.toArray()).map((p) => p.id));
        const newProfiles = childProfiles.filter((p) => !localProfileIds.has(p.id));
        await db.childProfiles.bulkAdd(newProfiles);
        const known = new Set([...localProfileIds, ...newProfiles.map((p) => p.id)]);
        await db.boards.bulkPut(
          boards
            .filter((board, i) => {
              const local = localBoards[i];
              return !local || board.updatedAt > local.updatedAt;
            })
            .map(withKnownProfile(known)),
        );
        await db.stories.bulkPut(
          stories
            .filter((story, i) => {
              const local = localStories[i];
              return !local || story.updatedAt > local.updatedAt;
            })
            .map(withKnownProfile(known)),
        );
      }
    });
  }
}
