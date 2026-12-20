import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import {
  ARASAAC_ATTRIBUTION,
  BACKUP_BASE_SCHEMA_VERSION,
  BACKUP_PASSPORT_SCHEMA_VERSION,
  BACKUP_SCHEMA_VERSION,
  BACKUP_STORY_RECORDING_SCHEMA_VERSION,
  BACKUP_WEEK_SCHEMA_VERSION,
  backupSchemaVersionFor,
  type BackupFile,
  type SymbolRecord,
} from '../models';
import { emptyPassportSections } from '../passport';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { PassportRepository } from './passport-repository';
import { StoryRepository } from './story-repository';
import { setupTestDb } from './test-db';
import { imageBlob } from '../testing/image-fixtures';

const photo: SymbolRecord = {
  id: 'photo:child',
  source: 'photo',
  sourceId: '',
  labelUk: 'Марійка',
  keywords: ['Марійка'],
  attribution: '',
};

const empty: BackupFile = {
  app: 'visual-supports-ua',
  schemaVersion: BACKUP_SCHEMA_VERSION,
  exportedAt: '2026-12-13T00:00:00.000Z',
  symbols: [],
  boards: [],
  stories: [],
  talkBoards: [],
  scales: [],
  childProfiles: [],
};

describe('passports in backups', () => {
  let db: AppDb;
  let backups: BackupService;
  let passports: PassportRepository;

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    passports = TestBed.inject(PassportRepository);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  const json = async (file: Blob): Promise<BackupFile> => JSON.parse(await file.text());

  it('keeps the schema number of a backup without passports, so older apps can still restore it', async () => {
    const plain = await json(await backups.exportBackup());
    expect(plain.schemaVersion).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect('passports' in plain).toBe(false);

    await TestBed.inject(BoardRepository).create('week');
    expect((await json(await backups.exportBackup())).schemaVersion).toBe(
      BACKUP_WEEK_SCHEMA_VERSION,
    );

    await passports.create({ name: 'Марійка' });
    const withPassport = await json(await backups.exportBackup());
    expect(withPassport.schemaVersion).toBe(BACKUP_PASSPORT_SCHEMA_VERSION);
    expect(withPassport.passports).toHaveLength(1);
  });

  it('chooses the schema number from what the file really carries', () => {
    const recorded = [{ pages: [{ recordingId: 'r' }] }];
    expect(backupSchemaVersionFor([], [], [])).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([{ type: 'week' }], [], [])).toBe(BACKUP_WEEK_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([], recorded, [])).toBe(BACKUP_STORY_RECORDING_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([], [], [{}])).toBe(BACKUP_PASSPORT_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([{ type: 'week' }], recorded, [{}])).toBe(
      BACKUP_PASSPORT_SCHEMA_VERSION,
    );
  });

  it('round-trips passports, counts them, and keeps the library photo they use', async () => {
    await db.symbols.add(photo);
    const created = await passports.create({
      name: 'Марійка',
      age: '7 років',
      photoId: photo.id,
      sections: {
        communication: [{ text: 'Показую на картки', symbolId: null }],
        likes: [{ text: '', symbolId: photo.id }],
        important: [{ text: 'Алергія на арахіс', symbolId: null }],
      },
    });
    const file = await backups.exportBackup();
    expect((await json(file)).passports).toEqual([created]);
    expect(await backups.inspectBackup(file)).toMatchObject({ passports: 1 });
    expect(await backups.localCounts()).toMatchObject({ passports: 1 });

    await backups.clearAll();
    expect(await backups.localCounts()).toMatchObject({ passports: 0 });
    await backups.importBackup(file, 'replace');
    expect(await passports.list()).toEqual([created]);
    expect(await db.symbols.get(photo.id)).toMatchObject({ labelUk: 'Марійка' });
  });

  it('remaps a conflicting photo once for the imported passport and all its pictures', async () => {
    const image = (text: string) => imageBlob('image/jpeg', text);
    await db.symbols.add({ ...photo, imageBlob: image('one') });
    const imported = await passports.create({
      photoId: photo.id,
      sections: { likes: [{ text: '', symbolId: photo.id }] },
    });
    const boards = TestBed.inject(BoardRepository);
    const board = await boards.create('choice');
    board.items = [{ symbolId: photo.id, done: false }];
    await boards.save(board);
    const file = await backups.exportBackup();
    await backups.clearAll();
    await db.symbols.add({ ...photo, imageBlob: image('two'), labelUk: 'Локальне' });
    const local = await passports.create({ photoId: photo.id });

    await backups.importBackup(file, 'merge');
    const restored = (await passports.get(imported.id))!;
    const id = restored.photoId!;
    expect(id).not.toBe(photo.id);
    expect(id).toMatch(/^photo:[a-z0-9-]{1,64}$/i);
    expect(restored.sections.likes[0].symbolId).toBe(id);
    expect((await boards.get(board.id))!.items[0].symbolId).toBe(id);
    expect(await (await db.symbols.get(id))!.imageBlob!.text()).toMatch(/one$/);
    expect((await db.symbols.get(id))!.labelUk).toBe(photo.labelUk);
    expect(await passports.get(local.id)).toEqual(local);
    expect(await (await db.symbols.get(photo.id))!.imageBlob!.text()).toMatch(/two$/);
    await backups.importBackup(file, 'merge');
    expect(await db.symbols.count()).toBe(2);
    expect(await passports.get(imported.id)).toEqual(restored);

    await backups.importBackup(file, 'replace');
    expect(await passports.list()).toEqual([imported]);
    expect(await (await db.symbols.get(photo.id))!.imageBlob!.text()).toMatch(/one$/);
  });

  it('does not attach an unrelated local picture when the backup lacks its symbol', async () => {
    const created = await passports.create({
      photoId: photo.id,
      sections: {
        likes: [
          { text: 'Гра', symbolId: photo.id },
          { text: '', symbolId: photo.id },
        ],
      },
    });
    const file = await backups.exportBackup();
    await backups.clearAll();
    await db.symbols.add(photo);
    await backups.importBackup(file, 'merge');
    expect(await passports.get(created.id)).toMatchObject({
      photoId: null,
      sections: { likes: [{ text: 'Гра', symbolId: null }] },
    });
  });

  it('merges by updatedAt and replaces everything on a full restore', async () => {
    const kept = await passports.create({ name: 'Марійка' });
    const file = await backups.exportBackup();

    // The newer local passport wins on merge; an older local one is overwritten.
    const newer = await passports.save({ ...kept, name: 'Марічка' });
    await backups.importBackup(file, 'merge');
    expect(await passports.get(kept.id)).toEqual(newer);

    await db.passports.put({ ...kept, updatedAt: kept.updatedAt - 100, name: 'Дуже старе' });
    await backups.importBackup(file, 'merge');
    expect(await passports.get(kept.id)).toEqual(kept);

    // A passport only the device has survives a merge, and goes on a replace.
    const extra = await passports.create({ name: 'Зайвий' });
    await backups.importBackup(file, 'merge');
    expect((await passports.list()).map((p) => p.id).sort()).toEqual([kept.id, extra.id].sort());
    await backups.importBackup(file, 'replace');
    expect(await passports.list()).toEqual([kept]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])(
    'still imports a schema %i backup that has no passports, in both modes',
    async (schemaVersion) => {
      const board = await TestBed.inject(BoardRepository).create('choice');
      const story = schemaVersion >= 2 ? await TestBed.inject(StoryRepository).create() : undefined;
      // Each older schema only has the tables that existed then.
      const old: Record<string, unknown> = {
        app: empty.app,
        schemaVersion,
        exportedAt: empty.exportedAt,
        symbols: [],
        boards: [board],
        childProfiles: [],
      };
      if (story) old['stories'] = [story];
      if (schemaVersion >= 3) old['talkBoards'] = [];
      if (schemaVersion >= 4) old['scales'] = [];
      if (schemaVersion >= 5) old['recordings'] = [];
      await passports.create({ name: 'Місцевий' });
      const file = new Blob([JSON.stringify(old)]);
      expect(await backups.inspectBackup(file)).toMatchObject({ boards: 1, passports: 0 });

      await backups.importBackup(file, 'merge');
      expect((await passports.list()).map((p) => p.name)).toEqual(['Місцевий']);
      await backups.importBackup(file, 'replace');
      expect(await passports.list()).toEqual([]);
      expect(await db.boards.count()).toBe(1);
    },
  );

  it('migrates a schema 7 file to 8 and accepts one that lists no passports', async () => {
    const created = await passports.create({ name: 'Марійка' });
    for (const passportList of [undefined, [], [created]] as const) {
      const file = new Blob([
        JSON.stringify({
          ...empty,
          schemaVersion: passportList ? BACKUP_PASSPORT_SCHEMA_VERSION : 7,
          passports: passportList,
        }),
      ]);
      expect(await backups.inspectBackup(file)).toMatchObject({
        passports: passportList?.length ?? 0,
      });
    }
  });

  it('rejects a newer file and malformed passports without touching local data', async () => {
    const created = await passports.create({
      name: 'Марійка',
      sections: { likes: [{ text: 'Музика', symbolId: null }] },
    });
    const newer = new Blob([
      JSON.stringify({ ...empty, schemaVersion: BACKUP_SCHEMA_VERSION + 1 }),
    ]);
    await expect(backups.importBackup(newer, 'replace')).rejects.toThrow('новішою версією');

    for (const patch of [
      { name: 5 },
      { name: 'я'.repeat(61) },
      { age: null },
      { photoId: '' },
      { sections: undefined },
      { sections: { ...emptyPassportSections(), likes: [{ text: 1, symbolId: null }] } },
      { sections: { ...emptyPassportSections(), likes: [null] } },
      { sections: { ...emptyPassportSections(), communication: {} } },
      { updatedAt: 'now' },
      { id: '' },
    ]) {
      const bad = new Blob([JSON.stringify({ ...empty, passports: [{ ...created, ...patch }] })]);
      await expect(backups.importBackup(bad, 'replace')).rejects.toThrow('пошкоджено');
      await expect(backups.inspectBackup(bad)).rejects.toThrow('пошкоджено');
    }
    const duplicate = new Blob([JSON.stringify({ ...empty, passports: [created, created] })]);
    await expect(backups.importBackup(duplicate, 'merge')).rejects.toThrow('пошкоджено');
    expect(await passports.list()).toEqual([created]);
  });

  it('keeps every other table intact when the file round-trips with passports', async () => {
    await db.symbols.add({ ...photo, attribution: ARASAAC_ATTRIBUTION });
    await TestBed.inject(BoardRepository).create('choice');
    await passports.create({ name: 'Марійка' });
    const file = await backups.exportBackup();
    await backups.importBackup(file, 'replace');
    expect(await db.boards.count()).toBe(1);
    expect(await db.symbols.count()).toBe(1);
    expect(await db.passports.count()).toBe(1);
  });
});
