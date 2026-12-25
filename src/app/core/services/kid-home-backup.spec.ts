import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBoardTile,
  createStoryTile,
  createTimerTile,
  GAMES_TILE,
  SHELTER_TILE,
} from '../../features/kid-home/kid-home-config';
import { KidHomeStore } from '../../features/kid-home/kid-home-store';
import { KidSession } from '../../features/kid-home/kid-session';
import type { AppDb } from '../db';
import {
  BACKUP_BASE_SCHEMA_VERSION,
  BACKUP_KID_HOME_SCHEMA_VERSION,
  BACKUP_KID_SETS_SCHEMA_VERSION,
  type BackupFile,
  backupSchemaVersionFor,
} from '../models';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { ChildProfileRepository } from './child-profile-repository';
import { setupTestDb } from './test-db';

const asFile = (data: unknown) => new Blob([JSON.stringify(data)]);

describe('the child screen in backups', () => {
  let db: AppDb;
  let backups: BackupService;
  let kid: KidHomeStore;
  let boardId: string;

  beforeEach(async () => {
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    localStorage.clear();
    sessionStorage.clear();
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    kid = TestBed.inject(KidHomeStore);
    boardId = (await TestBed.inject(BoardRepository).create('schedule')).id;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    await db.delete();
  });

  const exported = async (): Promise<BackupFile> =>
    JSON.parse(await (await backups.exportBackup()).text());
  const ids = () => kid.tiles().map((tile) => tile.id);

  it('carries the chosen tiles to another device, in their order', async () => {
    kid.setTiles([createTimerTile(120), createBoardTile(boardId), GAMES_TILE]);
    const file = await exported();
    expect(file.schemaVersion).toBe(BACKUP_KID_HOME_SCHEMA_VERSION);
    expect((await backups.inspectBackup(asFile(file))).kidTiles).toBe(3);

    // A new device: nothing in the database or the browser storage.
    await backups.clearAll();
    kid.setTiles([]);
    expect(await backups.importBackup(asFile(file), 'merge')).toMatchObject({
      kidHome: 'restored',
    });
    expect(ids()).toEqual(['timer:120', `board:${boardId}`, 'games']);
    kid.reloadFromStorage();
    expect(ids()).toHaveLength(3);
  });

  it('gives only a file with tiles the new version, so older apps refuse just that one', async () => {
    expect((await exported()).schemaVersion).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect('kidHome' in (await exported())).toBe(false);
    // Every chosen item was deleted: nothing to carry either.
    kid.setTiles([createBoardTile('deleted')]);
    expect((await exported()).schemaVersion).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect(backupSchemaVersionFor([], [], [{}], [{}], [{}])).toBe(10);
  });

  it('drops tiles whose items are missing and anything it does not know', async () => {
    const file = {
      ...(await exported()),
      schemaVersion: BACKUP_KID_HOME_SCHEMA_VERSION,
      kidHome: {
        pin: 'pin-1234',
        tiles: [
          { kind: 'board', boardId, title: '<b>x</b>' },
          createStoryTile('missing'),
          SHELTER_TILE,
          { kind: 'link', url: 'https://example.com' },
          null,
          { kind: 'timer', durationSec: 60 },
        ],
      },
    };
    await backups.importBackup(asFile(file), 'replace');
    expect(kid.tiles()).toEqual([createBoardTile(boardId), createTimerTile(60)]);
    expect(JSON.stringify({ ...localStorage })).not.toContain('pin-1234');
  });

  it.each([null, 'x', { tiles: 'x' }, []])(
    'restores the rest of a file with %j',
    async (kidHome) => {
      const file = { ...(await exported()), schemaVersion: 10, kidHome };
      expect(await backups.importBackup(asFile(file), 'replace')).toMatchObject({
        kidHome: 'none',
      });
      expect(await db.boards.count()).toBe(1);
    },
  );

  it('keeps this device’s own tiles on a merge and takes the file’s on a full restore', async () => {
    kid.setTiles([createBoardTile(boardId)]);
    const file = await exported();
    kid.setTiles([GAMES_TILE]);
    expect(await backups.importBackup(asFile(file), 'merge')).toMatchObject({ kidHome: 'kept' });
    expect(ids()).toEqual(['games']);
    expect(await backups.importBackup(asFile(file), 'replace')).toMatchObject({
      kidHome: 'restored',
    });
    expect(ids()).toEqual([`board:${boardId}`]);
  });

  it('takes the file’s tiles on a merge when the local ones point at nothing', async () => {
    kid.setTiles([GAMES_TILE]);
    const file = await exported();
    kid.setTiles([createBoardTile('deleted')]);
    expect(await backups.importBackup(asFile(file), 'merge')).toMatchObject({
      kidHome: 'restored',
    });
    expect(ids()).toEqual(['games']);
  });

  it('keeps the tiles that still work after a full restore of an older file', async () => {
    const old = { ...(await exported()), schemaVersion: 9 };
    kid.setTiles([createBoardTile(boardId), createBoardTile('other'), GAMES_TILE]);
    expect(await backups.importBackup(asFile(old), 'replace')).toMatchObject({ kidHome: 'none' });
    expect(ids()).toEqual([`board:${boardId}`, 'games']);
  });

  it('says so when the browser cannot store the tiles', async () => {
    kid.setTiles([GAMES_TILE]);
    const file = await exported();
    kid.setTiles([]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(await backups.importBackup(asFile(file), 'merge')).toMatchObject({ kidHome: 'unsaved' });
    expect(ids()).toEqual(['games']);
    // The same tiles again: they are on the screen, but still not stored.
    expect(await backups.importBackup(asFile(file), 'replace')).toMatchObject({
      kidHome: 'unsaved',
    });
  });

  it('never puts the running child session into the file', async () => {
    kid.setTiles([GAMES_TILE]);
    TestBed.inject(KidSession).start();
    const file = await exported();
    expect(file.kidHome).toEqual({ tiles: [GAMES_TILE] });
    expect(JSON.stringify(file)).not.toContain('session');
  });

  describe('tiles of single children', () => {
    let anna: string;
    let ben: string;
    beforeEach(async () => {
      const profiles = TestBed.inject(ChildProfileRepository);
      const details = { boardColor: '#ffffff', preferredSymbolSize: 'M' as const };
      anna = (await profiles.create({ ...details, displayName: 'Аня' })).id;
      ben = (await profiles.create({ ...details, displayName: 'Лев' })).id;
    });
    const own = () =>
      Object.fromEntries([...kid.sets()].map(([id, t]) => [id, t.map((x) => x.id)]));

    it('go to another device and give the file its number', async () => {
      kid.setTiles([GAMES_TILE]);
      expect((await exported()).schemaVersion).toBe(BACKUP_KID_HOME_SCHEMA_VERSION);
      kid.setTiles([createBoardTile(boardId), createBoardTile('deleted')], anna);
      // Nothing usable, and a child who is gone: not in the file.
      kid.setTiles([createBoardTile('deleted')], ben);
      kid.setTiles([GAMES_TILE], 'gone');
      const file = await exported();
      expect(file.schemaVersion).toBe(BACKUP_KID_SETS_SCHEMA_VERSION);
      expect(file.kidHomeSets).toEqual([
        { childProfileId: anna, tiles: [createBoardTile(boardId)] },
      ]);
      expect((await backups.inspectBackup(asFile(file))).kidSets).toBe(1);

      await backups.clearAll();
      kid.reset();
      expect(await backups.importBackup(asFile(file), 'merge')).toMatchObject({
        kidHome: 'restored',
        kidSets: { taken: 1, kept: 0, saved: true },
      });
      kid.reloadFromStorage();
      expect(own()).toEqual({ [anna]: [`board:${boardId}`] });
    });

    it('stay as they are here on a merge, which adds those of other children', async () => {
      kid.setTiles([createTimerTile(60)], anna);
      kid.setTiles([createTimerTile(120)], ben);
      const file = await exported();
      kid.setTiles([GAMES_TILE], anna);
      kid.dropSet(ben);
      expect((await backups.importBackup(asFile(file), 'merge')).kidSets).toEqual({
        taken: 1,
        kept: 1,
        saved: true,
      });
      expect(own()).toEqual({ [anna]: ['games'], [ben]: ['timer:120'] });
    });

    it('are those of the file after a full restore; an older file leaves what works', async () => {
      const old = { ...(await exported()), schemaVersion: 9 };
      kid.setTiles([createTimerTile(60)], anna);
      const file = await exported();
      kid.setTiles([GAMES_TILE], ben);
      kid.setTiles([GAMES_TILE], 'gone');
      const outcome = await backups.importBackup(asFile(old), 'replace');
      expect(outcome).toEqual({ kidHome: 'none' });
      expect(own()).toEqual({ [anna]: ['timer:60'], [ben]: ['games'] });
      await backups.importBackup(asFile(file), 'replace');
      expect(own()).toEqual({ [anna]: ['timer:60'] });
    });

    it('are untrusted: unknown children, items and fields are dropped', async () => {
      const file = {
        ...(await exported()),
        schemaVersion: 14,
        kidHomeSets: [
          { childProfileId: 'unknown', tiles: [GAMES_TILE] },
          { childProfileId: anna, pin: 'pin-1234', tiles: [createStoryTile('no'), GAMES_TILE, 5] },
          { childProfileId: ben, tiles: 'x' },
          'x',
        ],
      };
      await backups.importBackup(asFile(file), 'merge');
      expect(own()).toEqual({ [anna]: ['games'] });
      expect(JSON.stringify({ ...localStorage })).not.toContain('pin-1234');
      const broken = { ...file, kidHomeSets: { a: 1 } };
      expect(await backups.importBackup(asFile(broken), 'merge')).not.toHaveProperty('kidSets');
    });
  });
});
