import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import { ARASAAC_ATTRIBUTION } from '../models';
import { BoardRepository } from './board-repository';
import { SettingsService } from './settings.service';
import { ShelterPackService } from './shelter-pack.service';
import { setupTestDb } from './test-db';

describe('ShelterPackService', () => {
  let db: AppDb;
  let service: ShelterPackService;

  beforeEach(() => {
    db = setupTestDb();
    service = TestBed.inject(ShelterPackService);
  });
  afterEach(async () => {
    await db.delete();
  });

  it('has no pack on a fresh device and stores the defaults beside the first one', async () => {
    expect(await service.read()).toBeUndefined();
    expect(await db.settings.get('app')).toBeUndefined();
    await service.setSlot('board', 'b1');
    const stored = await db.settings.get('app');
    // A complete settings row, so a backup of this device stays valid.
    expect(stored).toMatchObject({
      id: 'app',
      fontFamily: 'Nunito',
      attributionText: ARASAAC_ATTRIBUTION,
      shelterPack: { boardId: 'b1' },
    });
  });

  it('adds one slot at a time and keeps the rest', async () => {
    await service.setSlot('board', 'b');
    await service.setSlot('story1', 'second');
    await service.setSlot('talk', 't');
    expect(await service.read()).toEqual({
      boardId: 'b',
      talkBoardId: 't',
      storyIds: ['', 'second'],
    });
    await service.setSlot('board', undefined);
    expect(await service.read()).toEqual({ talkBoardId: 't', storyIds: ['', 'second'] });
  });

  it('never loses a write when several happen at once (one transaction each)', async () => {
    await Promise.all([
      service.setSlot('board', 'b'),
      service.setSlot('talk', 't'),
      service.setSlot('scale', 's'),
      service.setSlot('story0', 'a'),
      service.setSlot('story1', 'c'),
    ]);
    expect(await service.read()).toEqual({
      boardId: 'b',
      talkBoardId: 't',
      scaleId: 's',
      storyIds: ['a', 'c'],
    });
  });

  it('survives a save of the general settings made from an older copy of the form', async () => {
    const settings = TestBed.inject(SettingsService);
    const old = await settings.load();
    await service.setSlot('board', 'b');
    await settings.save({ ...old, letterCase: 'upper' });
    expect(await service.read()).toEqual({ boardId: 'b' });
    expect((await settings.load()).letterCase).toBe('upper');
    // The form never writes the pack, even when its copy carries one.
    await settings.save({ ...old, shelterPack: { boardId: 'from-the-form' } });
    expect(await service.read()).toEqual({ boardId: 'b' });
  });

  it('ignores a damaged stored pack instead of failing', async () => {
    await db.settings.put({
      ...(await TestBed.inject(SettingsService).load()),
      shelterPack: { boardId: 42 } as never,
    });
    expect(await service.read()).toBeUndefined();
    await service.setSlot('scale', 's');
    expect(await service.read()).toEqual({ scaleId: 's' });
  });

  describe('choose existing', () => {
    it('points the slot at an item that exists, without creating anything', async () => {
      const board = await TestBed.inject(BoardRepository).create('schedule');
      expect(await service.choose('board', board.id)).toBe(true);
      expect(await service.read()).toEqual({ boardId: board.id });
      expect(await db.boards.count()).toBe(1);
    });

    it('refuses an item that is gone, and leaves the slot as it was', async () => {
      await service.setSlot('board', 'old');
      expect(await service.choose('board', 'deleted')).toBe(false);
      expect(await service.read()).toEqual({ boardId: 'old' });
    });

    it('looks in the table of the slot: a board id is not a story', async () => {
      const board = await TestBed.inject(BoardRepository).create('schedule');
      expect(await service.choose('story0', board.id)).toBe(false);
      expect(await service.exists('board', board.id)).toBe(true);
      expect(await service.exists('story0', board.id)).toBe(false);
    });
  });
});
