import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import { BACKUP_SCHEMA_VERSION, type BackupFile } from '../models';
import { BackupService, cleanSettings } from './backup.service';
import { BoardRepository } from './board-repository';
import { DEFAULT_SETTINGS } from './settings.service';
import { ShelterPackService } from './shelter-pack.service';
import { setupTestDb } from './test-db';

const empty: BackupFile = {
  app: 'visual-supports-ua',
  schemaVersion: BACKUP_SCHEMA_VERSION,
  exportedAt: '2026-12-20T00:00:00.000Z',
  symbols: [],
  boards: [],
  stories: [],
  talkBoards: [],
  scales: [],
  childProfiles: [],
};
const withPack = (shelterPack: unknown): BackupFile => ({
  ...empty,
  settings: { ...DEFAULT_SETTINGS, shelterPack: shelterPack as never },
});
const file = (data: unknown) => new Blob([JSON.stringify(data)]);

describe('shelter pack in a backup', () => {
  describe('cleanSettings', () => {
    it('keeps a valid pack', () => {
      const pack = { boardId: 'b', talkBoardId: 't', scaleId: 's', storyIds: ['a', 'c'] };
      expect(cleanSettings({ ...DEFAULT_SETTINGS, shelterPack: pack })?.shelterPack).toEqual(pack);
    });

    it('drops anything invalid, and a pack with nothing left, without rejecting', () => {
      const clean = (shelterPack: unknown) =>
        cleanSettings({ ...DEFAULT_SETTINGS, shelterPack: shelterPack as never });
      expect(clean({ boardId: 7, storyIds: [1, 2] })).toEqual(DEFAULT_SETTINGS);
      expect(clean('nonsense')).toEqual(DEFAULT_SETTINGS);
      expect(clean({ boardId: 'x'.repeat(500), scaleId: 's' })?.shelterPack).toEqual({
        scaleId: 's',
      });
      expect(clean({ storyIds: ['a', 'b', 'c', 'd', 'e'] })?.shelterPack).toEqual({
        storyIds: ['a', 'b'],
      });
    });

    it('leaves a file without settings alone', () => {
      expect(cleanSettings(undefined)).toBeUndefined();
    });
  });

  describe('restore', () => {
    let db: AppDb;
    let backups: BackupService;
    let shelter: ShelterPackService;

    beforeEach(async () => {
      vi.stubGlobal('Blob', (await new Response().blob()).constructor);
      db = setupTestDb();
      backups = TestBed.inject(BackupService);
      shelter = TestBed.inject(ShelterPackService);
    });
    afterEach(async () => {
      vi.unstubAllGlobals();
      db.close();
    });

    it('an import normalises the pack and never rejects the file for it', async () => {
      await backups.importBackup(
        file(withPack({ boardId: ' b ', scaleId: false, storyIds: ['x', 9, 'y', 'z'] })),
        'replace',
      );
      expect((await db.settings.get('app'))?.shelterPack).toEqual({
        boardId: 'b',
        storyIds: ['x'],
      });
      await backups.importBackup(file(withPack([1, 2, 3])), 'replace');
      expect(await db.settings.get('app')).toEqual(DEFAULT_SETTINGS);
    });

    it('a file from before the pack existed still imports', async () => {
      await backups.importBackup(file({ ...empty, settings: DEFAULT_SETTINGS }), 'replace');
      expect((await db.settings.get('app'))?.shelterPack).toBeUndefined();
    });

    it('a full restore brings the pack back, and a dangling id just leaves an empty slot', async () => {
      await backups.importBackup(
        file(withPack({ boardId: 'not-in-this-file', talkBoardId: 't' })),
        'replace',
      );
      const pack = await shelter.read();
      expect(pack).toEqual({ boardId: 'not-in-this-file', talkBoardId: 't' });
      expect(await shelter.exists('board', pack!.boardId!)).toBe(false);
    });

    it('a backup round trip keeps the pack and the items it points at', async () => {
      const board = await TestBed.inject(BoardRepository).create('schedule');
      await shelter.choose('board', board.id);
      const exported = await backups.exportBackup();
      // A new device: nothing stored.
      await Promise.all(db.tables.map((table) => table.clear()));
      expect(await shelter.read()).toBeUndefined();
      await backups.importBackup(exported, 'replace');
      expect(await shelter.read()).toEqual({ boardId: board.id });
      expect(await shelter.exists('board', board.id)).toBe(true);
    });

    it("a merge keeps this device's own pack", async () => {
      await shelter.setSlot('board', 'mine');
      await backups.importBackup(file(withPack({ boardId: 'theirs' })), 'merge');
      expect(await shelter.read()).toEqual({ boardId: 'mine' });
    });
  });
});
