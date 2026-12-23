import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import type { KeyringSet } from '../keyring';
import {
  BACKUP_BASE_SCHEMA_VERSION,
  BACKUP_KEYRING_SCHEMA_VERSION,
  BACKUP_SCHEMA_VERSION,
  BACKUP_STORY_RECORDING_SCHEMA_VERSION,
  BACKUP_WEEK_SCHEMA_VERSION,
  type BackupFile,
  backupSchemaVersionFor,
} from '../models';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { KeyringRepository } from './keyring-repository';
import { setupTestDb } from './test-db';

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

const asFile = (data: unknown) => new Blob([JSON.stringify(data)]);

describe('keyring sets in backups', () => {
  let db: AppDb;
  let backups: BackupService;
  let repo: KeyringRepository;

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    repo = TestBed.inject(KeyringRepository);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  async function exported(): Promise<BackupFile> {
    return JSON.parse(await (await backups.exportBackup()).text());
  }

  it('picks the backup schema version only from what the file really holds', () => {
    expect(BACKUP_SCHEMA_VERSION).toBeGreaterThan(BACKUP_KEYRING_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([])).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([], [], [], [])).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([{ type: 'week' }])).toBe(BACKUP_WEEK_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([], [{ pages: [{ recordingId: 'r' }] }])).toBe(
      BACKUP_STORY_RECORDING_SCHEMA_VERSION,
    );
    expect(backupSchemaVersionFor([], [], [], [{}])).toBe(BACKUP_KEYRING_SCHEMA_VERSION);
    // Keyring sets win over everything older (passports included): nothing older reads them.
    expect(backupSchemaVersionFor([{ type: 'week' }], [{ pages: [] }], [{}], [{}])).toBe(
      BACKUP_KEYRING_SCHEMA_VERSION,
    );
  });

  it('keeps an ordinary backup at the old version and omits the field, so older apps can restore it', async () => {
    await TestBed.inject(BoardRepository).create('schedule');
    const file = await exported();
    expect(file.schemaVersion).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect('keyringSets' in file).toBe(false);
  });

  it('writes version 9 with the sets, and goes back to the old version once none are left', async () => {
    const set = await repo.create({
      title: 'Мої прохання',
      cards: [{ symbolId: null, label: 'Допоможіть' }],
      defaults: { size: 'L', holeCorner: 'br' },
    });
    const file = await exported();
    expect(file.schemaVersion).toBe(BACKUP_KEYRING_SCHEMA_VERSION);
    expect(file.keyringSets).toEqual([set]);
    await repo.delete(set.id);
    expect((await exported()).schemaVersion).toBe(BACKUP_BASE_SCHEMA_VERSION);
  });

  it('round-trips sets through «replace» and counts them', async () => {
    const set = await repo.create({
      title: 'Емоції',
      cards: [
        { symbolId: null, label: 'Мені весело' },
        { symbolId: null, label: 'Мені сумно' },
      ],
      defaults: { size: 'S', letterCase: 'upper', fontFamily: 'Andika' },
    });
    const saved = await repo.save({ ...set, sides: 'fold', rounded: false });
    const blob = await backups.exportBackup();
    expect(await backups.inspectBackup(blob)).toMatchObject({ keyringSets: 1 });
    expect(await backups.localCounts()).toMatchObject({ keyringSets: 1 });

    await backups.clearAll();
    expect(await repo.list()).toEqual([]);
    await backups.importBackup(blob, 'replace');
    expect(await repo.get(set.id)).toEqual(saved);
  });

  it('merges by revision: a newer import wins, an older or equal one keeps the local set', async () => {
    const set = await repo.create({
      title: 'Правила',
      cards: [{ symbolId: null, label: 'Слухаю' }],
    });
    const other = await repo.create({ title: 'Інший' });
    const newer: KeyringSet = { ...set, title: 'З іншого пристрою', updatedAt: set.updatedAt + 10 };
    const older: KeyringSet = { ...other, title: 'Старіший', updatedAt: other.updatedAt - 10 };
    const fresh: KeyringSet = { ...set, id: 'new-on-other-device', title: 'Новий', updatedAt: 5 };
    await backups.importBackup(
      asFile({
        ...empty,
        keyringSets: [newer, older, fresh],
      }),
      'merge',
    );
    expect((await repo.get(set.id))?.title).toBe('З іншого пристрою');
    expect((await repo.get(other.id))?.title).toBe('Інший');
    expect((await repo.get(fresh.id))?.title).toBe('Новий');
    // Merging never touches sets the file does not mention.
    await backups.importBackup(asFile({ ...empty }), 'merge');
    expect(await repo.list()).toHaveLength(3);
  });

  it('replace removes local sets that the file does not have', async () => {
    await repo.create({ title: 'Лише тут' });
    await backups.importBackup(asFile({ ...empty }), 'replace');
    expect(await repo.list()).toEqual([]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'imports a v%i backup (no keyring sets) in both modes and leaves local sets alone on merge',
    async (schemaVersion) => {
      const local = await repo.create({ title: 'Локальний' });
      const old = asFile({
        ...empty,
        schemaVersion,
        keyringSets: undefined,
        stories: schemaVersion >= 2 ? [] : undefined,
        talkBoards: schemaVersion >= 3 ? [] : undefined,
        scales: schemaVersion >= 4 ? [] : undefined,
      });
      expect(await backups.inspectBackup(old)).toMatchObject({ keyringSets: 0 });
      await backups.importBackup(old, 'merge');
      expect(await repo.get(local.id)).toEqual(local);
      await backups.importBackup(old, 'replace');
      expect(await repo.list()).toEqual([]);
    },
  );

  it('rejects a file newer than this app knows', async () => {
    await expect(
      backups.inspectBackup(asFile({ ...empty, schemaVersion: BACKUP_SCHEMA_VERSION + 1 })),
    ).rejects.toThrow('новішою версією');
  });

  it('rejects broken or duplicated sets before anything is replaced', async () => {
    const local = await repo.create({ title: 'Залишиться' });
    await expect(
      backups.importBackup(asFile({ ...empty, keyringSets: null }), 'replace'),
    ).rejects.toThrow('пошкоджено');
    const good: KeyringSet = {
      ...local,
      id: 'ok',
      cards: [{ id: 'c1', symbolId: null, label: 'Так' }],
    };
    const broken: unknown[] = [
      { ...good, size: 'XXL' },
      { ...good, sides: 'both' },
      { ...good, holeCorner: 'middle' },
      { ...good, cards: [{ id: 'c1', symbolId: null, label: '' }] },
      { ...good, cards: 'many' },
      { ...good, id: '' },
    ];
    for (const set of broken) {
      await expect(
        backups.importBackup(asFile({ ...empty, keyringSets: [set] }), 'replace'),
      ).rejects.toThrow('пошкоджено');
    }
    await expect(
      backups.importBackup(asFile({ ...empty, keyringSets: [good, good] }), 'replace'),
    ).rejects.toThrow('пошкоджено');
    expect(await repo.get(local.id)).toEqual(local);
  });
});
