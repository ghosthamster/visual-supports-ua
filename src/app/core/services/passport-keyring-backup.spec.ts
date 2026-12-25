import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import {
  BACKUP_BASE_SCHEMA_VERSION,
  BACKUP_BOARD_RECORDING_SCHEMA_VERSION,
  BACKUP_KEYRING_SCHEMA_VERSION,
  BACKUP_KID_HOME_SCHEMA_VERSION,
  BACKUP_PASSPORT_SCHEMA_VERSION,
  BACKUP_SCHEMA_VERSION,
  BACKUP_STORY_RECORDING_SCHEMA_VERSION,
  BACKUP_WEEK_SCHEMA_VERSION,
  backupSchemaVersionFor,
  type BackupFile,
  type SymbolRecord,
} from '../models';
import { BackupService } from './backup.service';
import { KeyringRepository } from './keyring-repository';
import { PassportRepository } from './passport-repository';
import { setupTestDb } from './test-db';
import { imageBlob } from '../testing/image-fixtures';

const photo: SymbolRecord = {
  id: 'photo:shared',
  source: 'photo',
  sourceId: '',
  labelUk: 'Спільне фото',
  keywords: [],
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

describe('schema version with passports and keyring sets', () => {
  it('is 9 only when keyring sets exist, 8 only for passports, and the older numbers otherwise', () => {
    const recorded = [{ pages: [{ recordingId: 'r' }] }];
    const week = [{ type: 'week' }];
    expect(BACKUP_BASE_SCHEMA_VERSION).toBe(5);
    expect(BACKUP_WEEK_SCHEMA_VERSION).toBe(6);
    expect(BACKUP_STORY_RECORDING_SCHEMA_VERSION).toBe(7);
    expect(BACKUP_PASSPORT_SCHEMA_VERSION).toBe(8);
    expect(BACKUP_KEYRING_SCHEMA_VERSION).toBe(9);
    expect(BACKUP_KID_HOME_SCHEMA_VERSION).toBe(10);
    expect(BACKUP_BOARD_RECORDING_SCHEMA_VERSION).toBe(11);
    expect(BACKUP_SCHEMA_VERSION).toBe(15);

    expect(backupSchemaVersionFor([], [], [], [])).toBe(5);
    expect(backupSchemaVersionFor(week, [], [], [])).toBe(6);
    expect(backupSchemaVersionFor([], recorded, [], [])).toBe(7);
    expect(backupSchemaVersionFor([], [], [{}], [])).toBe(8);
    expect(backupSchemaVersionFor(week, recorded, [{}], [])).toBe(8);
    expect(backupSchemaVersionFor([], [], [], [{}])).toBe(9);
    expect(backupSchemaVersionFor(week, recorded, [], [{}])).toBe(9);
    expect(backupSchemaVersionFor(week, recorded, [{}], [{}])).toBe(9);
    const voices = [{ type: 'schedule', items: [{}, { recordingId: 'r' }] }];
    expect(backupSchemaVersionFor(voices, [], [], [])).toBe(11);
    expect(backupSchemaVersionFor([...voices, ...week], recorded, [{}], [{}])).toBe(11);
    const changed = [{ type: 'schedule', items: [{ cancelled: true as const }] }];
    expect(backupSchemaVersionFor(changed, [], [], [])).toBe(12);
    expect(backupSchemaVersionFor([], [], [], [], [], [{}])).toBe(13);
    expect(backupSchemaVersionFor([], [], [], [], [], [{}], [{}])).toBe(14);
    expect(backupSchemaVersionFor([], [], [], [], [], [{ kind: 'work' }], [{}])).toBe(15);
    expect(backupSchemaVersionFor([...changed, ...voices], [], [{}], [{}], [{}], [{}])).toBe(13);
    // The keyring schema is newer than the passport one, so an app that only knows passports
    // (BACKUP_SCHEMA_VERSION 8) rejects such a file as «newer» instead of dropping the sets.
    expect(BACKUP_KEYRING_SCHEMA_VERSION).toBeGreaterThan(BACKUP_PASSPORT_SCHEMA_VERSION);
  });
});

describe('passports and keyring sets together in backups', () => {
  let db: AppDb;
  let backups: BackupService;
  let passports: PassportRepository;
  let keyrings: KeyringRepository;

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    passports = TestBed.inject(PassportRepository);
    keyrings = TestBed.inject(KeyringRepository);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  const json = async (file: Blob): Promise<BackupFile> => JSON.parse(await file.text());
  const asFile = (data: unknown) => new Blob([JSON.stringify(data)]);

  it('round-trips both through «replace», counts both, and writes schema 9', async () => {
    await db.symbols.add(photo);
    const passport = await passports.create({ name: 'Марійка', photoId: photo.id });
    const set = await keyrings.create({
      title: 'Прохання',
      cards: [{ symbolId: photo.id, label: 'Пити' }],
    });
    const file = await backups.exportBackup();
    const written = await json(file);
    expect(written.schemaVersion).toBe(9);
    expect(written.passports).toEqual([passport]);
    expect(written.keyringSets).toEqual([set]);
    expect(await backups.inspectBackup(file)).toMatchObject({ passports: 1, keyringSets: 1 });
    expect(await backups.localCounts()).toMatchObject({ passports: 1, keyringSets: 1 });

    await backups.clearAll();
    expect(await backups.localCounts()).toMatchObject({ passports: 0, keyringSets: 0 });
    await backups.importBackup(file, 'replace');
    expect(await passports.list()).toEqual([passport]);
    expect(await keyrings.list()).toEqual([set]);
    expect(await db.symbols.get(photo.id)).toMatchObject({ labelUk: 'Спільне фото' });
  });

  it('writes schema 8 and no keyringSets field when only passports exist', async () => {
    const passport = await passports.create({ name: 'Марійка' });
    const file = await backups.exportBackup();
    const written = await json(file);
    expect(written.schemaVersion).toBe(8);
    expect(written.passports).toEqual([passport]);
    expect('keyringSets' in written).toBe(false);
    expect(await backups.inspectBackup(file)).toMatchObject({ passports: 1, keyringSets: 0 });

    await backups.clearAll();
    await backups.importBackup(file, 'replace');
    expect(await passports.list()).toEqual([passport]);
    expect(await keyrings.list()).toEqual([]);
  });

  it('writes schema 9 and no passports field when only keyring sets exist', async () => {
    const set = await keyrings.create({ title: 'Емоції' });
    const file = await backups.exportBackup();
    const written = await json(file);
    expect(written.schemaVersion).toBe(9);
    expect(written.keyringSets).toEqual([set]);
    expect('passports' in written).toBe(false);
    expect(await backups.inspectBackup(file)).toMatchObject({ passports: 0, keyringSets: 1 });

    await backups.clearAll();
    await backups.importBackup(file, 'replace');
    expect(await keyrings.list()).toEqual([set]);
    expect(await passports.list()).toEqual([]);
  });

  it('goes back to the old schema once both are gone', async () => {
    const passport = await passports.create({ name: 'Марійка' });
    const set = await keyrings.create({ title: 'Емоції' });
    expect((await json(await backups.exportBackup())).schemaVersion).toBe(9);
    await keyrings.delete(set.id);
    expect((await json(await backups.exportBackup())).schemaVersion).toBe(8);
    await passports.delete(passport.id);
    expect((await json(await backups.exportBackup())).schemaVersion).toBe(5);
  });

  it('merges both by updatedAt and keeps local items the file does not mention', async () => {
    const passport = await passports.create({ name: 'Марійка' });
    const set = await keyrings.create({ title: 'Правила' });
    const localOnlyPassport = await passports.create({ name: 'Лише тут' });
    const localOnlySet = await keyrings.create({ title: 'Лише тут' });
    const file = asFile({
      ...empty,
      passports: [{ ...passport, name: 'Марічка', updatedAt: passport.updatedAt + 10 }],
      keyringSets: [{ ...set, title: 'Новіші правила', updatedAt: set.updatedAt + 10 }],
    });
    await backups.importBackup(file, 'merge');
    expect((await passports.get(passport.id))?.name).toBe('Марічка');
    expect((await keyrings.get(set.id))?.title).toBe('Новіші правила');
    expect(await passports.get(localOnlyPassport.id)).toEqual(localOnlyPassport);
    expect(await keyrings.get(localOnlySet.id)).toEqual(localOnlySet);

    await backups.importBackup(file, 'replace');
    expect((await passports.list()).map((p) => p.id)).toEqual([passport.id]);
    expect((await keyrings.list()).map((s) => s.id)).toEqual([set.id]);
  });

  it('remaps a conflicting photo for passports and keyring cards alike', async () => {
    const image = (text: string) => imageBlob('image/jpeg', text);
    await db.symbols.add({ ...photo, imageBlob: image('one') });
    const passport = await passports.create({ photoId: photo.id });
    const set = await keyrings.create({
      title: 'Прохання',
      cards: [{ symbolId: photo.id, label: 'Пити' }],
    });
    const file = await backups.exportBackup();
    await backups.clearAll();
    await db.symbols.add({ ...photo, imageBlob: image('two'), labelUk: 'Локальне' });

    await backups.importBackup(file, 'merge');
    const id = (await passports.get(passport.id))!.photoId!;
    expect(id).not.toBe(photo.id);
    expect((await keyrings.get(set.id))!.cards[0]).toMatchObject({ symbolId: id, label: 'Пити' });
    expect(await (await db.symbols.get(id))!.imageBlob!.text()).toMatch(/one$/);
    expect(await (await db.symbols.get(photo.id))!.imageBlob!.text()).toMatch(/two$/);
  });

  it('does not bind a keyring card to an unrelated local picture when the backup lacks it', async () => {
    const set = await keyrings.create({
      title: 'Прохання',
      cards: [{ symbolId: photo.id, label: 'Пити' }],
    });
    const file = await backups.exportBackup();
    await backups.clearAll();
    await db.symbols.add(photo);
    await backups.importBackup(file, 'merge');
    expect((await keyrings.get(set.id))!.cards[0]).toMatchObject({ symbolId: null, label: 'Пити' });
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'imports a schema %i file in both modes and keeps the right local data on merge',
    async (schemaVersion) => {
      const local = await passports.create({ name: 'Місцевий' });
      const localSet = await keyrings.create({ title: 'Місцевий' });
      const old: Record<string, unknown> = {
        app: empty.app,
        schemaVersion,
        exportedAt: empty.exportedAt,
        symbols: [],
        boards: [],
        childProfiles: [],
      };
      if (schemaVersion >= 2) old['stories'] = [];
      if (schemaVersion >= 3) old['talkBoards'] = [];
      if (schemaVersion >= 4) old['scales'] = [];
      if (schemaVersion >= 5) old['recordings'] = [];
      if (schemaVersion >= 8) old['passports'] = [local];
      const file = asFile(old);
      expect(await backups.inspectBackup(file)).toMatchObject({
        passports: schemaVersion >= 8 ? 1 : 0,
        keyringSets: 0,
      });

      await backups.importBackup(file, 'merge');
      expect(await passports.get(local.id)).toEqual(local);
      expect(await keyrings.get(localSet.id)).toEqual(localSet);
      await backups.importBackup(file, 'replace');
      expect(await passports.list()).toEqual(schemaVersion >= 8 ? [local] : []);
      expect(await keyrings.list()).toEqual([]);
    },
  );

  it('rejects a file from a newer app and leaves both features untouched', async () => {
    const passport = await passports.create({ name: 'Марійка' });
    const set = await keyrings.create({ title: 'Емоції' });
    await expect(
      backups.importBackup(
        asFile({ ...empty, schemaVersion: BACKUP_SCHEMA_VERSION + 1 }),
        'replace',
      ),
    ).rejects.toThrow('новішою версією');
    expect(await passports.list()).toEqual([passport]);
    expect(await keyrings.list()).toEqual([set]);
  });
});
