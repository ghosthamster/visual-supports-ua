import { inject, Injectable } from '@angular/core';
import {
  BACKUP_SCHEMA_VERSION,
  type AppSettings,
  type BackupFile,
  type Board,
  type BoardItem,
  type ChildProfile,
  type SymbolRecord,
} from '../models';
import { APP_DB } from './app-db';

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
    (board.style.showDoneColumn === undefined || typeof board.style.showDoneColumn === 'boolean') &&
    (board.style.tokenCount === undefined || [3, 5, 10].includes(board.style.tokenCount)) &&
    optionalString(board.style.tokenShape) &&
    typeof board.style.boardColor === 'string' &&
    typeof board.style.highContrast === 'boolean'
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
    optionalString(symbol.imageUrl) &&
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
  if (backup.schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error('Резервну копію створено в новішій версії застосунку. Оновіть застосунок.');
  }
  try {
    const { settings, boards, childProfiles } = backup;
    if (
      backup.schemaVersion !== BACKUP_SCHEMA_VERSION ||
      typeof backup.exportedAt !== 'string' ||
      !Number.isFinite(Date.parse(backup.exportedAt)) ||
      !validRecords(boards, validBoard) ||
      !validRecords(childProfiles, validProfile) ||
      !validRecords(backup.symbols, validSymbol) ||
      (settings !== undefined &&
        (settings.id !== 'app' ||
          !validTextStyle(settings) ||
          !Number.isFinite(settings.pageMarginMm) ||
          typeof settings.attributionText !== 'string'))
    ) {
      throw new Error(invalidBackup);
    }

    const symbols: SymbolRecord[] = backup.symbols.map(({ imageBase64, ...symbol }) =>
      imageBase64 === undefined ? symbol : { ...symbol, imageBlob: decodeImage(imageBase64) },
    );
    return { symbols, boards, childProfiles, settings };
  } catch {
    throw new Error(invalidBackup);
  }
}

@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly db = inject(APP_DB);

  async exportBackup(): Promise<Blob> {
    const db = this.db;
    const [symbols, boards, childProfiles, settings] = await db.transaction('r', db.tables, () =>
      Promise.all([
        db.symbols.toArray(),
        db.boards.toArray(),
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
      childProfiles,
      settings,
    };
    return new Blob([JSON.stringify(backup)], { type: 'application/json' });
  }

  async importBackup(file: Blob, mode: 'merge' | 'replace'): Promise<void> {
    const { symbols, boards, childProfiles, settings } = parseBackup(await file.text());
    const db = this.db;
    await db.transaction('rw', db.tables, async () => {
      if (mode === 'replace') {
        await Promise.all(db.tables.map((table) => table.clear()));
      }
      await db.symbols.bulkPut(symbols);
      await db.boards.bulkPut(boards);
      await db.childProfiles.bulkPut(childProfiles);
      if (settings) await db.settings.put(settings);
    });
  }
}
