import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findBoards, searchableBoards } from '../../features/library/board-search';
import type { AppDb } from '../db';
import { passportItemText } from '../passport';
import { assertIntegrity } from '../testing/integrity';
import { PHOTO_ID, PICTOGRAM_ID, photoRecord, seedRichData, snapshot } from '../testing/seed';
import { BoardConflictError, BoardRepository } from './board-repository';
import { StoryConflictError, StoryRepository } from './story-repository';
import { SYMBOL_OWNERS, SYMBOL_USAGE_KEYS } from './symbol-owners';
import { SymbolInUseError, SymbolLibraryService } from './symbol-library.service';
import { setupTestDb } from './test-db';

const NEW_ID = 'photo:new';

describe('replacing a picture everywhere', () => {
  let db: AppDb;
  let world: Awaited<ReturnType<typeof seedRichData>>;
  let library: SymbolLibraryService;
  const replace = async (from = PHOTO_ID, to = NEW_ID) =>
    library.replaceEverywhere(from, to, await library.findUsage(from));
  const confirmedFor = async (id: string) => {
    const usage = await library.findUsage(id);
    return {
      confirmedBoardIds: usage.boardIds,
      confirmedStoryIds: usage.storyIds,
      confirmedTalkBoardIds: usage.talkBoardIds,
      confirmedScaleIds: usage.scaleIds,
      confirmedPassportIds: usage.passportIds,
      confirmedKeyringSetIds: usage.keyringSetIds,
      confirmedWorksheetIds: usage.worksheetIds,
    };
  };
  /** Everything but the library itself, without dates. */
  const items = async () => {
    const { symbols, ...rest } = await snapshot(db, ['updatedAt', 'contentEdit']);
    return symbols && rest;
  };

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    world = await seedRichData(db, { favourites: true });
    await db.symbols.put({ ...photoRecord(9), id: NEW_ID, labelUk: 'моя чашка' });
    library = TestBed.inject(SymbolLibraryService);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await assertIntegrity(db);
    await db.delete();
  });

  it('leaves the old picture in no table but the library, and writes no picture', async () => {
    const before = await snapshot(db);
    for (const key of SYMBOL_USAGE_KEYS) {
      expect((await library.findUsage(PHOTO_ID))[key], key).not.toEqual([]);
    }
    const put = vi.spyOn(db.symbols, 'put');
    await replace();
    const after = await snapshot(db);
    expect(put).not.toHaveBeenCalled();
    expect(after['symbols']).toEqual(before['symbols']);
    expect(after['recordings']).toEqual(before['recordings']);
    // Any table, so a new kind that holds pictures and is not in SYMBOL_OWNERS fails here once
    // seedRichData has it.
    for (const [table, rows] of Object.entries(after)) {
      if (table !== 'symbols') expect(JSON.stringify(rows), table).not.toContain(PHOTO_ID);
    }
  });

  it('board: ticks, captions and other cards stay, and a card without a caption gets its word', async () => {
    const { schedule, token, week, choice } = world.boards;
    await db.boards.update(schedule.id, {
      items: [
        { symbolId: PHOTO_ID, done: true, label: 'Моє слово', recordingId: world.clips.story },
        { symbolId: PHOTO_ID, done: true, heading: 'Потім', color: '#dc2626' },
        { symbolId: PICTOGRAM_ID, done: true },
      ],
    });
    await replace();
    expect((await db.boards.get(schedule.id))!.items).toEqual([
      { symbolId: NEW_ID, done: true, label: 'Моє слово', recordingId: world.clips.story },
      { symbolId: NEW_ID, done: true, heading: 'Потім', color: '#dc2626', label: 'фото' },
      { symbolId: PICTOGRAM_ID, done: true },
    ]);
    const tokens = (await db.boards.get(token.id))!;
    expect(tokens.reward).toEqual({ symbolId: NEW_ID, done: false, label: 'фото' });
    expect(tokens.style).toEqual({ ...token.style, tokenShape: NEW_ID });
    expect((await db.boards.get(week.id))!.items[0].symbolId).toBe(NEW_ID);
    expect(await db.boards.get(choice.id)).toEqual(choice);
  });

  it('adds no caption when both pictures have the same name', async () => {
    await db.symbols.put({ ...photoRecord(9), id: NEW_ID });
    await replace();
    expect((await db.boards.get(world.boards.week.id))!.items[0]).toEqual({
      symbolId: NEW_ID,
      done: false,
    });
  });

  it('story: the pages keep text and voice; a page never shows the new picture twice', async () => {
    await replace(PICTOGRAM_ID);
    const { pages } = world.story;
    expect((await db.stories.get(world.story.id))!.pages).toEqual([
      { ...pages[0], symbolIds: [PHOTO_ID, NEW_ID] },
      pages[1],
    ]);
    await replace();
    expect((await db.stories.get(world.story.id))!.pages[0].symbolIds).toEqual([NEW_ID]);
  });

  it('talk board, also a hidden cell, scale and keyring set keep their words and voice', async () => {
    const cells = [...world.talkBoard.cells];
    cells[9] = { symbolId: PHOTO_ID, label: 'сховане', group: 'nouns' };
    await db.talkBoards.update(world.talkBoard.id, { size: '2×2', cells });
    await replace();
    const swapped = <T extends { symbolId: string | null } | null>(list: readonly T[]) =>
      list.map((item) => (item?.symbolId === PHOTO_ID ? { ...item, symbolId: NEW_ID } : item));
    expect((await db.talkBoards.get(world.talkBoard.id))!.cells).toEqual(swapped(cells));
    expect((await db.scales.get(world.scale.id))!.levels).toEqual(swapped(world.scale.levels));
    expect((await db.keyringSets.get(world.keyring.id))!.cards).toEqual(
      swapped(world.keyring.cards),
    );
  });

  it('passport: the photo and the items; one without a text goes on saying the same', async () => {
    await replace();
    const passport = (await db.passports.get(world.passport.id))!;
    expect(passport.photoId).toBe(NEW_ID);
    expect(passport.sections.likes[0]).toEqual({ text: 'м’яч', symbolId: PICTOGRAM_ID });
    expect(passport.sections.likes[1].symbolId).toBe(NEW_ID);
    expect(passportItemText(passport.sections.likes[1])).toBe('фото');
  });

  it('worksheet: the list and the categories; a list never has a picture twice', async () => {
    await replace();
    const { worksheet } = world;
    const stored = (await db.worksheets.get(worksheet.id))!;
    expect(stored.pictures).toEqual([NEW_ID, 'word:яблуко', PICTOGRAM_ID]);
    expect(stored.settings.categories!.map(({ image }) => image)).toEqual([
      NEW_ID,
      PICTOGRAM_ID,
      null,
    ]);
    await replace(PICTOGRAM_ID);
    expect((await db.worksheets.get(worksheet.id))!.pictures).toEqual([NEW_ID, 'word:яблуко']);
  });

  it('a board is still found by its old word, and a copy for another child has the new picture', async () => {
    const boards = TestBed.inject(BoardRepository);
    const { week } = world.boards;
    await replace();
    const words = await new Promise<ReadonlyMap<string, string>>((resolve, reject) => {
      const reading = library.pictureWords.subscribe((value) => {
        resolve(value);
        queueMicrotask(() => reading.unsubscribe());
      }, reject);
    });
    const board = (await boards.get(week.id))!;
    expect(findBoards(searchableBoards([board], new Map(), words), 'фото')).toEqual([
      { board, words: 'фото' },
    ]);
    const copy = await boards.duplicate(week.id, null);
    expect(copy.items).toEqual(board.items);
    expect(copy.items[0]).toEqual({ symbolId: NEW_ID, done: false, label: 'фото' });
  });

  it('a profile’s favourite rewards follow, without doubles', async () => {
    await replace(PHOTO_ID, PICTOGRAM_ID);
    const profile = (await db.childProfiles.get(world.profile.id))!;
    expect(profile.favouriteRewardSymbolIds).toEqual([PICTOGRAM_ID]);
  });

  it('keeps the order of the lists', async () => {
    const order = () => db.boards.orderBy('updatedAt').primaryKeys();
    const ids = Object.values(world.boards).map(({ id }) => id);
    for (const [i, id] of ids.entries()) await db.boards.update(id, { updatedAt: 9000 - i * 1000 });
    const before = await order();
    const { undo } = await replace();
    expect(await order()).toEqual(before);
    await undo();
    expect(await order()).toEqual(before);
  });

  it.each(SYMBOL_USAGE_KEYS)('a failed write (%s) changes nothing at all', async (key) => {
    const usage = await library.findUsage(PHOTO_ID);
    const before = await snapshot(db);
    vi.spyOn(SYMBOL_OWNERS[key].table(db), 'put').mockImplementation(() => {
      throw new Error('full');
    });
    await expect(library.replaceEverywhere(PHOTO_ID, NEW_ID, usage)).rejects.toThrow('full');
    expect(await snapshot(db)).toEqual(before);
  });

  it('asks again when the uses changed, and refuses a picture that is gone or the same', async () => {
    const usage = await library.findUsage(PHOTO_ID);
    await TestBed.inject(BoardRepository).duplicate(world.boards.schedule.id);
    const before = await snapshot(db);
    await expect(library.replaceEverywhere(PHOTO_ID, NEW_ID, usage)).rejects.toBeInstanceOf(
      SymbolInUseError,
    );
    await expect(replace(PHOTO_ID, 'photo:none')).rejects.toThrow('вже видалено');
    await expect(replace(PHOTO_ID, PHOTO_ID)).rejects.toThrow('та сама');
    expect(await snapshot(db)).toEqual(before);
  });

  it('an editor open in another tab cannot save over it, nor over the undo', async () => {
    const { schedule } = world.boards;
    const boards = TestBed.inject(BoardRepository);
    const stories = TestBed.inject(StoryRepository);
    const { undo } = await replace();
    await expect(boards.save(schedule)).rejects.toBeInstanceOf(BoardConflictError);
    await expect(stories.save(world.story)).rejects.toBeInstanceOf(StoryConflictError);
    const loaded = (await boards.get(schedule.id))!;
    await undo();
    await expect(boards.save(loaded)).rejects.toBeInstanceOf(BoardConflictError);
  });

  describe('undo', () => {
    it('brings every item back as it was, once', async () => {
      const before = await items();
      const { undo } = await replace();
      expect(await undo()).toEqual({ restored: 9, skipped: 0, gone: false });
      expect(await items()).toEqual(before);
      expect(await undo()).toEqual({ restored: 0, skipped: 9, gone: false });
      expect(await items()).toEqual(before);
    });

    it('leaves alone what was changed or deleted meanwhile', async () => {
      const boards = TestBed.inject(BoardRepository);
      const { schedule, week } = world.boards;
      const { undo } = await replace();
      const edited = await boards.setDone((await boards.get(schedule.id))!, 0, true);
      await boards.delete(week.id);
      expect(await undo()).toEqual({ restored: 7, skipped: 2, gone: false });
      expect(await boards.get(schedule.id)).toEqual(edited);
      expect(await boards.get(week.id)).toBeUndefined();
      expect((await db.stories.get(world.story.id))!.pages).toEqual(world.story.pages);
    });

    it('leaves alone an item that came back without what was deleted meanwhile', async () => {
      const boards = TestBed.inject(BoardRepository);
      const { schedule } = world.boards;
      const { undo } = await replace();
      // Another tab: the board is deleted, then a picture on it, then the board is brought back
      // with its old date.
      const bringBack = (await boards.delete(schedule.id))!;
      await library.deleteSafely(PICTOGRAM_ID, await confirmedFor(PICTOGRAM_ID));
      await bringBack();
      const returned = await boards.get(schedule.id);
      expect(JSON.stringify(returned)).not.toContain(PICTOGRAM_ID);
      await undo();
      expect(await boards.get(schedule.id)).toEqual(returned);
    });

    it('changes nothing when the old picture was deleted', async () => {
      const { undo } = await replace();
      await library.delete(PHOTO_ID);
      const before = await snapshot(db);
      expect(await undo()).toEqual({ restored: 0, skipped: 0, gone: true });
      expect(await snapshot(db)).toEqual(before);
    });

    it('stores nothing when it fails, and can be tried again', async () => {
      const before = await items();
      const { undo } = await replace();
      const after = await snapshot(db);
      vi.spyOn(db.keyringSets, 'put').mockImplementationOnce(() => {
        throw new Error('full');
      });
      await expect(undo()).rejects.toThrow('full');
      expect(await snapshot(db)).toEqual(after);
      expect((await undo()).restored).toBe(9);
      expect(await items()).toEqual(before);
    });
  });

  it('describes the uses by name, the last changed first', async () => {
    const { schedule, token, week } = world.boards;
    for (const [i, board] of [week, schedule, token].entries()) {
      await db.boards.update(board.id, { title: `Дошка ${i}`, updatedAt: 1000 - i });
    }
    const { titles, usage } = await library.describeUsage(PHOTO_ID);
    expect(titles.boardIds).toEqual(['Дошка 0', 'Дошка 1 — Лев', 'Дошка 2']);
    expect(titles.passportIds).toEqual(['Марійка']);
    expect(usage).toEqual(await library.findUsage(PHOTO_ID));
  });
});
