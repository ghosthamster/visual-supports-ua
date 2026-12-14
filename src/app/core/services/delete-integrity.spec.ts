import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import { defaultScaleLevels } from '../scale';
import { assertIntegrity } from '../testing/integrity';
import {
  audioBlob,
  emptyBackup,
  PHOTO_ID,
  PICTOGRAM_ID,
  pictogramRecord,
  seedRichData,
} from '../testing/seed';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { ChildProfileRepository } from './child-profile-repository';
import { KeyringRepository } from './keyring-repository';
import { PassportRepository } from './passport-repository';
import { RecordingRepository } from './recording-repository';
import { ScaleRepository } from './scale-repository';
import { StoryRepository } from './story-repository';
import { SymbolLibraryService } from './symbol-library.service';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';

/**
 * After every delete the database must hold no broken references and, because no editor is
 * open, no orphan recording either (see `findIntegrityViolations`).
 *
 * Tests titled `[B-n]` are known bugs, kept as `it.fails`: they pass while the bug exists and
 * start failing (so somebody must turn them into plain `it`) the day it is fixed.
 */
describe('delete and duplicate integrity', () => {
  let db: AppDb;
  let boards: BoardRepository;
  let stories: StoryRepository;
  let talk: TalkBoardRepository;
  let scales: ScaleRepository;
  let passports: PassportRepository;
  let keyrings: KeyringRepository;
  let profiles: ChildProfileRepository;
  let recordings: RecordingRepository;
  let library: SymbolLibraryService;

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    boards = TestBed.inject(BoardRepository);
    stories = TestBed.inject(StoryRepository);
    talk = TestBed.inject(TalkBoardRepository);
    scales = TestBed.inject(ScaleRepository);
    passports = TestBed.inject(PassportRepository);
    keyrings = TestBed.inject(KeyringRepository);
    profiles = TestBed.inject(ChildProfileRepository);
    recordings = TestBed.inject(RecordingRepository);
    library = TestBed.inject(SymbolLibraryService);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  /** Deletes the symbol after confirming every owner the library reports. */
  async function deleteSymbol(id: string) {
    const usage = await library.findUsage(id);
    await library.deleteSafely(id, {
      confirmedBoardIds: usage.boardIds,
      confirmedStoryIds: usage.storyIds,
      confirmedTalkBoardIds: usage.talkBoardIds,
      confirmedScaleIds: usage.scaleIds,
      confirmedPassportIds: usage.passportIds,
      confirmedKeyringSetIds: usage.keyringSetIds,
    });
  }

  it('starts from a consistent database', async () => {
    await seedRichData(db, { favourites: true });
    await assertIntegrity(db);
  });

  describe('repository deletes', () => {
    it('deletes every kind of board one by one', async () => {
      const world = await seedRichData(db);
      for (const board of Object.values(world.boards)) {
        await boards.delete(board.id);
        await assertIntegrity(db);
      }
      expect(await db.boards.count()).toBe(0);
    });

    it('deletes a story with the clip only it uses', async () => {
      const world = await seedRichData(db);
      await stories.delete(world.story.id);
      expect(await recordings.get(world.clips.story)).toBeUndefined();
      await assertIntegrity(db);
    });

    it('deleting a story twice, or one that never existed, changes nothing', async () => {
      const world = await seedRichData(db);
      await stories.delete(world.story.id);
      await stories.delete(world.story.id);
      await talk.delete('nothing');
      await scales.delete('nothing');
      await keyrings.delete('nothing');
      await passports.delete('nothing');
      await boards.delete('nothing');
      await assertIntegrity(db);
    });

    it('deletes a talk board with the clip only it uses', async () => {
      const world = await seedRichData(db);
      await talk.delete(world.talkBoard.id);
      expect(await recordings.get(world.clips.talk)).toBeUndefined();
      await assertIntegrity(db);
    });

    it('deletes a scale with the clip only it uses', async () => {
      const world = await seedRichData(db);
      await scales.delete(world.scale.id);
      expect(await recordings.get(world.clips.scale)).toBeUndefined();
      await assertIntegrity(db);
    });

    it('deletes a keyring set without touching its pictures', async () => {
      const world = await seedRichData(db);
      await keyrings.delete(world.keyring.id);
      expect(await db.keyringSets.count()).toBe(0);
      expect(await db.symbols.get(PHOTO_ID)).toBeDefined();
      await assertIntegrity(db);
    });

    it('deleting a child profile detaches its boards and stories', async () => {
      const world = await seedRichData(db, { favourites: true });
      expect(world.boards.schedule.childProfileId).toBe(world.profile.id);
      expect(world.story.childProfileId).toBe(world.profile.id);
      await profiles.delete(world.profile.id);
      expect((await boards.get(world.boards.schedule.id))?.childProfileId).toBeUndefined();
      expect((await stories.get(world.story.id))?.childProfileId).toBeUndefined();
      await assertIntegrity(db);
    });

    it('a clip two owners share survives until the last of them is deleted', async () => {
      const clip = await recordings.add(audioBlob(1500, 8), 1000);
      await db.symbols.bulkPut([pictogramRecord()]);
      const board = await talk.create('Дошка', [
        { symbolId: PICTOGRAM_ID, label: 'м’яч', recordingId: clip },
      ]);
      const scale = await scales.create({
        levelCount: 3,
        levels: defaultScaleLevels(3).map((level, i) =>
          i === 0 ? { ...level, recordingId: clip } : level,
        ),
      });
      const story = await stories.create({}, (draft) => ({
        ...draft,
        pages: [{ symbolIds: [], text: 'а', recordingId: clip }],
      }));
      await talk.delete(board.id);
      await assertIntegrity(db);
      await scales.delete(scale.id);
      await assertIntegrity(db);
      expect(await recordings.get(clip)).toBeDefined();
      await stories.delete(story.id);
      expect(await recordings.get(clip)).toBeUndefined();
      await assertIntegrity(db);
    });

    it('deleteUnreferenced keeps a used clip and deletes an unused one; delete is for unsaved clips', async () => {
      const world = await seedRichData(db);
      const spare = await recordings.add(audioBlob(1600, 4), 1000);
      await recordings.deleteUnreferenced([world.clips.story, world.clips.talk, spare]);
      expect(await recordings.get(spare)).toBeUndefined();
      expect(await recordings.get(world.clips.story)).toBeDefined();
      const unsaved = await recordings.add(audioBlob(1700, 4), 1000);
      await recordings.delete(unsaved, undefined);
      await assertIntegrity(db);
    });

    it('leaves nothing behind once everything is deleted', async () => {
      const world = await seedRichData(db, { favourites: true });
      for (const board of Object.values(world.boards)) await boards.delete(board.id);
      await stories.delete(world.story.id);
      await talk.delete(world.talkBoard.id);
      await scales.delete(world.scale.id);
      await passports.delete(world.passport.id);
      await keyrings.delete(world.keyring.id);
      await profiles.delete(world.profile.id);
      await assertIntegrity(db);
      expect(await db.recordings.count()).toBe(0);
    });
  });

  describe('duplicates', () => {
    it('duplicates a passport, then deletes the original: the copy keeps its pictures', async () => {
      const world = await seedRichData(db);
      const copy = await passports.duplicate(world.passport.id);
      expect(copy.id).not.toBe(world.passport.id);
      expect(copy.photoId).toBe(PHOTO_ID);
      await assertIntegrity(db);
      await passports.delete(world.passport.id);
      await assertIntegrity(db);
      const kept = (await passports.get(copy.id))!;
      expect(kept.photoId).toBe(PHOTO_ID);
      expect(await passports.pictures(kept)).toHaveProperty('size', 2);
      // The copy is the only owner left, so a symbol delete clears exactly it.
      expect((await library.findUsage(PHOTO_ID)).passportIds).toEqual([copy.id]);
      await deleteSymbol(PHOTO_ID);
      expect((await passports.get(copy.id))?.photoId).toBeNull();
      await assertIntegrity(db);
    });

    it('duplicates every board kind and a story, then deletes the originals', async () => {
      const world = await seedRichData(db);
      const copies = [];
      for (const board of Object.values(world.boards))
        copies.push(await boards.duplicate(board.id));
      const storyCopy = await stories.duplicate(world.story.id);
      expect(storyCopy.pages[0].recordingId).toBe(world.clips.story);
      await assertIntegrity(db);
      for (const board of Object.values(world.boards)) await boards.delete(board.id);
      await stories.delete(world.story.id);
      await assertIntegrity(db);
      expect(await recordings.get(world.clips.story)).toBeDefined();
      expect((await boards.get(copies[0].id))?.items[0].symbolId).toBe(PHOTO_ID);
      await stories.delete(storyCopy.id);
      expect(await recordings.get(world.clips.story)).toBeUndefined();
      await assertIntegrity(db);
    });
  });

  describe('deleting a library symbol', () => {
    it.each([PHOTO_ID, PICTOGRAM_ID])(
      "clears %s from every owner, and takes cleared talk cells' clips with them",
      async (symbolId) => {
        const world = await seedRichData(db);
        await deleteSymbol(symbolId);
        expect(await db.symbols.get(symbolId)).toBeUndefined();
        await assertIntegrity(db);
        // The integrity check tolerates a talk cell with a missing picture (an import keeps one on
        // purpose), so deleting the symbol must be shown to clear its cells here.
        const cells = (await db.talkBoards.toArray()).flatMap((board) => board.cells);
        expect(cells.filter((cell) => cell?.symbolId === symbolId)).toEqual([]);
        // The scale level keeps its label and its clip; only its picture goes.
        expect((await scales.get(world.scale.id))?.levels[0].recordingId).toBe(world.clips.scale);
        expect((await recordings.get(world.clips.talk)) === undefined).toBe(symbolId === PHOTO_ID);
      },
    );

    it('keeps the labels of keyring cards and the texts of passport items', async () => {
      const world = await seedRichData(db);
      await deleteSymbol(PICTOGRAM_ID);
      expect((await keyrings.get(world.keyring.id))?.cards.map((card) => card.label)).toEqual([
        'фото',
        'м’яч',
        'без картинки',
      ]);
      const passport = (await passports.get(world.passport.id))!;
      expect(passport.sections.likes.map((item) => item.text)).toEqual(['м’яч', '']);
      await assertIntegrity(db);
    });

    it('resets a token board whose shape was the deleted picture', async () => {
      const world = await seedRichData(db);
      await deleteSymbol(PHOTO_ID);
      expect((await boards.get(world.boards.token.id))?.style.tokenShape).toBe('star');
      await assertIntegrity(db);
    });

    it("[B-3] deleting a symbol removes it from a child profile's favouriteRewardSymbolIds", async () => {
      const world = await seedRichData(db, { favourites: true });
      expect((await db.childProfiles.get(world.profile.id))?.favouriteRewardSymbolIds).toContain(
        PHOTO_ID,
      );
      await deleteSymbol(PHOTO_ID);
      const kept = (await db.childProfiles.get(world.profile.id))?.favouriteRewardSymbolIds;
      expect(kept).not.toContain(PHOTO_ID);
      expect(kept?.length).toBeGreaterThan(0);
      await assertIntegrity(db);
    });
  });

  describe('clips made by an editor that was closed without saving', () => {
    it("the editor's own clean-up removes a clip it made and never saved", async () => {
      await seedRichData(db);
      const made = await recordings.add(audioBlob(1600, 33), 1000);
      await recordings.deleteUnreferenced([made]);
      await assertIntegrity(db);
    });

    it('[B-4] a clip saved by an editor whose tab was closed is swept after a day', async () => {
      const world = await seedRichData(db);
      // The recorder stores a clip as soon as it is made; the owner is saved later. When the
      // tab closes in between, the editor's destroy hook (the only clean-up) never runs.
      const lost = await recordings.add(audioBlob(1600, 33), 1000);
      // Every other clean-up the app has: ordinary saves and deletes, an import, a full export.
      await talk.save(world.talkBoard);
      await stories.rename(world.story.id, 'Нова назва');
      await boards.delete(world.boards.choice.id);
      await recordings.deleteUnreferenced([]);
      const backups = TestBed.inject(BackupService);
      await backups.importBackup(new Blob([JSON.stringify(emptyBackup())]), 'merge');
      await backups.exportBackup();
      // A fresh clip may belong to an editor that is open right now.
      expect(await recordings.sweepOrphans()).toEqual([]);
      expect(await recordings.get(lost)).toBeDefined();
      // The start-up sweep removes it once it is old, and only it: used clips stay.
      expect(await recordings.sweepOrphans(Date.now() + 25 * 60 * 60 * 1000)).toEqual([lost]);
      expect(await recordings.get(world.clips.story)).toBeDefined();
      expect(await db.recordings.count()).toBe(3);
      await assertIntegrity(db);
    });
  });
});
