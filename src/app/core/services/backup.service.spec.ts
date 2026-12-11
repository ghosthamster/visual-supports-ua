import { TestBed } from '@angular/core/testing';
import { setupTestDb } from './test-db';
import type { AppDb } from '../db';
import {
  ARASAAC_ATTRIBUTION,
  BACKUP_SCHEMA_VERSION,
  type BackupFile,
  type SymbolRecord,
} from '../models';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { SettingsService } from './settings.service';

describe('BackupService', () => {
  let db: AppDb;
  let backups: BackupService;
  let boards: BoardRepository;
  const photo: SymbolRecord = {
    id: 'photo:example',
    source: 'photo',
    sourceId: '',
    labelUk: 'фото',
    keywords: ['фото'],
    favourite: true,
    lastUsedAt: 500,
    attribution: '',
  };
  const empty: BackupFile = {
    app: 'visual-supports-ua',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: '2026-12-11T00:00:00.000Z',
    symbols: [],
    boards: [],
    childProfiles: [],
  };

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    boards = TestBed.inject(BoardRepository);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  it('round-trips every table, including exact bytes, MIME types and uncached symbols', async () => {
    const bytes = Uint8Array.from({ length: 75001 }, (_, i) => i % 256);
    const jpeg = new Blob([bytes], { type: 'image/jpeg' });
    const png = new Blob([new Uint8Array([0, 255, 128])], { type: 'image/png' });
    const pictogram: SymbolRecord = {
      id: 'arasaac:2248',
      source: 'arasaac',
      sourceId: '2248',
      labelUk: 'вода',
      keywords: ['вода'],
      imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
      attribution: ARASAAC_ATTRIBUTION,
    };
    await db.symbols.bulkAdd([
      { ...photo, imageBlob: jpeg },
      { ...pictogram, imageBlob: png },
      { ...pictogram, id: 'arasaac:123', sourceId: '123' },
    ]);
    const board = await boards.create('token');
    board.reward = { symbolId: photo.id, done: true };
    board.childProfileId = 'child';
    const savedBoard = await boards.save(board);
    const profile = {
      id: 'child',
      displayName: 'Саша',
      favouriteRewardSymbolIds: [photo.id],
      preferredSymbolSize: 'M' as const,
      boardColor: 'red',
    };
    await db.childProfiles.add(profile);
    const settings = { ...(await TestBed.inject(SettingsService).load()), pageMarginMm: 12 };
    await db.settings.add(settings);

    const file = await backups.exportBackup();
    expect(file.type).toBe('application/json');
    const json: BackupFile = JSON.parse(await file.text());
    expect(json.app).toBe('visual-supports-ua');
    expect(json.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(json.symbols.find((s) => s.id === photo.id)?.imageBase64).toMatch(
      /^data:image\/jpeg;base64,/,
    );
    expect(json.symbols.every((symbol) => !('imageBlob' in symbol))).toBe(true);
    await Promise.all(db.tables.map((table) => table.clear()));
    await boards.create('choice');
    await backups.importBackup(file, 'replace');
    expect(await boards.list()).toEqual([savedBoard]);
    expect(await db.childProfiles.toArray()).toEqual([profile]);
    expect(await db.settings.toArray()).toEqual([settings]);
    const restored = await db.symbols.get(photo.id);
    expect(restored).toMatchObject(photo);
    expect(restored?.imageBlob?.type).toBe('image/jpeg');
    expect(await restored?.imageBlob?.arrayBuffer()).toEqual(bytes.buffer);
    const image = (await db.symbols.get(pictogram.id))?.imageBlob;
    expect(image?.type).toBe('image/png');
    expect(await image?.arrayBuffer()).toEqual(await png.arrayBuffer());
    expect((await db.symbols.get('arasaac:123'))?.imageBlob).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('merges by id, preserves missing settings and clears omitted data on replace', async () => {
    const original = await boards.create('choice');
    const file = await backups.exportBackup();
    const extra = await boards.create('token');
    await boards.rename(original.id, 'Зміна');
    await db.symbols.add(photo);
    await db.settings.add(await TestBed.inject(SettingsService).load());
    await backups.importBackup(file, 'merge');
    expect(await boards.get(original.id)).toEqual(original);
    expect(await boards.get(extra.id)).toEqual(extra);
    expect(await db.settings.count()).toBe(1);
    expect(await db.symbols.count()).toBe(1);
    await backups.importBackup(file, 'replace');
    expect(await boards.list()).toEqual([original]);
    expect(await db.settings.count()).toBe(0);
    expect(await db.symbols.count()).toBe(0);
  });

  it.each([
    ['{', 'пошкоджено'],
    [JSON.stringify({ ...empty, app: 'other' }), 'не є резервною копією'],
    [JSON.stringify({ ...empty, schemaVersion: BACKUP_SCHEMA_VERSION + 1 }), 'новішій версії'],
    [JSON.stringify({ ...empty, boards: [{ id: 'broken' }] }), 'пошкоджено'],
    [
      JSON.stringify({
        ...empty,
        symbols: [{ ...photo, imageBase64: 'data:image/jpeg;base64,???' }],
      }),
      'пошкоджено',
    ],
    [JSON.stringify({ ...empty, symbols: [photo, photo] }), 'пошкоджено'],
  ])('rejects an invalid file before replacement (#%#)', async (data, message) => {
    const board = await boards.create('schedule');
    await expect(backups.importBackup(new Blob([data]), 'replace')).rejects.toThrow(message);
    expect(await boards.list()).toEqual([board]);
  });

  it('rolls back the entire replacement on a write failure', async () => {
    const board = await boards.create('choice');
    const file = new Blob([JSON.stringify({ ...empty, symbols: [photo] })]);
    vi.spyOn(db.boards, 'bulkPut').mockImplementationOnce(() => {
      throw new Error('quota');
    });
    await expect(backups.importBackup(file, 'replace')).rejects.toThrow('quota');
    expect(await boards.list()).toEqual([board]);
    expect(await db.symbols.count()).toBe(0);
  });
});
