import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contentTime } from '../content-edit';
import type { AppDb } from '../db';
import { backupSchemaVersionFor } from '../models';
import { assertIntegrity } from '../testing/integrity';
import {
  audioBlob,
  PHOTO_ID,
  photoRecord,
  PICTOGRAM_ID,
  seedRichData,
  snapshot,
} from '../testing/seed';
import { BoardConflictError, BoardRepository } from './board-repository';
import { SYMBOL_OWNERS, SYMBOL_USAGE_KEYS } from './symbol-owners';
import { SymbolLibraryService } from './symbol-library.service';
import { setupTestDb } from './test-db';

const VOICE = 'board-clip';

describe('deleting a picture', () => {
  let db: AppDb;
  let world: Awaited<ReturnType<typeof seedRichData>>;
  let library: SymbolLibraryService;
  const remove = async (id = PHOTO_ID) => {
    const usage = await library.findUsage(id);
    return library.deleteSafely(id, {
      confirmedBoardIds: usage.boardIds,
      confirmedStoryIds: usage.storyIds,
      confirmedTalkBoardIds: usage.talkBoardIds,
      confirmedScaleIds: usage.scaleIds,
      confirmedPassportIds: usage.passportIds,
      confirmedKeyringSetIds: usage.keyringSetIds,
      confirmedWorksheetIds: usage.worksheetIds,
    });
  };
  const all = () => snapshot(db, ['updatedAt', 'contentEdit']);

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    world = await seedRichData(db, { favourites: true });
    await db.symbols.update(PHOTO_ID, { favourite: true, lastUsedAt: 5 });
    // A card without a caption has a voice: it goes together with the picture.
    const clip = (await db.recordings.get(world.clips.talk))!;
    await db.recordings.add({ ...clip, id: VOICE, blob: audioBlob(1500, 9) });
    await db.boards.update(world.boards.week.id, {
      items: [{ symbolId: PHOTO_ID, done: false, recordingId: VOICE }, world.boards.week.items[1]],
    });
    library = TestBed.inject(SymbolLibraryService);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await assertIntegrity(db);
    await db.delete();
  });

  it('leaves the communication boards with their words and voice', async () => {
    const before = await db.talkBoards.toArray();
    expect(before[0].cells[0]).toMatchObject({ symbolId: PHOTO_ID, recordingId: world.clips.talk });
    await remove();
    expect(await db.talkBoards.toArray()).toEqual(before);
    expect(await db.recordings.get(world.clips.talk)).toBeDefined();
  });

  it('tells what a delete changes', async () => {
    const { places, loss } = await library.describeUsage(PHOTO_ID);
    // Of the token board a token and the reward, beside the token shape.
    expect(places).toMatchObject({ boardIds: 4, storyIds: 1, talkBoardIds: 1 });
    for (const key of SYMBOL_USAGE_KEYS) expect(places[key], key).toBeGreaterThan(0);
    expect(loss).toEqual({
      blankCards: 3,
      voices: 1,
      blankPages: 0,
      passportItems: 1,
      tokenBoards: 1,
      worksheetSteps: 0,
    });
  });

  it('counts the story pages that show nothing without the picture', async () => {
    const page = { symbolIds: [PHOTO_ID], text: ' ' };
    await db.stories.update(world.story.id, {
      pages: [
        page,
        { ...page, recordingId: world.clips.story },
        { ...page, text: 'Є текст' },
        { ...page, symbolIds: [PHOTO_ID, PICTOGRAM_ID] },
        { ...page, symbolIds: [] },
      ],
    });
    const { places, loss } = await library.describeUsage(PHOTO_ID);
    expect(places.storyIds).toBe(4);
    expect(loss.blankPages).toBe(2);
  });

  it('gives back the picture, its star, every place and the voice', async () => {
    const before = await all();
    const undo = (await remove())!;
    expect(await db.symbols.get(PHOTO_ID)).toBeUndefined();
    expect(await db.recordings.get(VOICE)).toBeUndefined();
    await assertIntegrity(db);
    expect((await undo()).skipped).toBe(0);
    expect(await all()).toEqual(before);
  });

  it.each([
    ['the cancelled step', 0, [{}, {}, {}], 5],
    ['the step in its stead', 1, [{ cancelled: true }, { replaces: true }, {}], 12],
  ])('keeps the marks of a changed plan right: %s', async (_, at, marks, schema) => {
    const items = [
      { symbolId: 'photo:a', done: false, cancelled: true as const },
      { symbolId: 'photo:b', done: false, replaces: true as const },
      { symbolId: 'photo:c', done: false },
    ];
    for (const { symbolId } of items) await db.symbols.add({ ...photoRecord(3), id: symbolId });
    const board = await TestBed.inject(BoardRepository).create('schedule', {}, (empty) => ({
      ...empty,
      items,
    }));
    const stored = async () => (await db.boards.get(board.id))!;
    expect((await stored()).items).toEqual(items);
    const undo = (await remove(items[at].symbolId))!;
    expect((await stored()).items).toEqual(
      items.map(({ symbolId }, i) => ({
        symbolId: i === at ? null : symbolId,
        done: false,
        ...marks[i],
      })),
    );
    expect(backupSchemaVersionFor([await stored()])).toBe(schema);
    expect((await undo()).skipped).toBe(0);
    expect((await stored()).items).toEqual(items);
  });

  it('gives back a picture that is used nowhere', async () => {
    const spare = { ...photoRecord(3), id: 'photo:spare', favourite: true };
    await db.symbols.add(spare);
    const before = await snapshot(db);
    const undo = (await library.delete('photo:spare'))!;
    expect(await undo()).toEqual({ restored: 0, skipped: 0 });
    expect(await snapshot(db)).toEqual(before);
    expect(await library.delete('photo:none')).toBeUndefined();
  });

  it('keeps the order of the lists', async () => {
    const order = () => db.boards.orderBy('updatedAt').primaryKeys();
    const ids = Object.values(world.boards).map(({ id }) => id);
    for (const [i, id] of ids.entries()) await db.boards.update(id, { updatedAt: 9000 - i * 1000 });
    const before = await order();
    const date = async () => (await db.boards.get(ids[0]))!.updatedAt;
    const undo = (await remove())!;
    expect(await order()).toEqual(before);
    // By the least step only: a delete in the library is not an edit of the board.
    expect(await date()).toBe(9001);
    await undo();
    expect(await date()).toBe(9002);
    expect(await order()).toEqual(before);
  });

  it('is no edit for a merge with another device, and neither is the undo', async () => {
    const edits = async () => {
      const kinds = SYMBOL_USAGE_KEYS.map((key) => SYMBOL_OWNERS[key].table(db).toArray());
      return (await Promise.all(kinds)).flat().map((item) => [item.id, contentTime(item)] as const);
    };
    // Written later than edited, as after a tick: the date alone would tell too late a time.
    const ticked = { updatedAt: 9000, contentEdit: { at: 5000, revision: 9000 } };
    for (const key of SYMBOL_USAGE_KEYS) {
      await SYMBOL_OWNERS[key].table(db).toCollection().modify(ticked);
    }
    const before = new Map(await edits());
    const { boardIds, keyringSetIds } = await library.findUsage(PHOTO_ID);
    const undo = (await remove())!;
    const deleted = new Map(await edits());
    await undo();
    const back = new Map(await edits());
    for (const [id, time] of before) {
      // Newer than the same item untouched elsewhere, older than any edit made there.
      expect(deleted.get(id)! - time, id).toBeLessThanOrEqual(1);
      expect(back.get(id)! - time, id).toBeLessThanOrEqual(2);
    }
    for (const id of [...boardIds, ...keyringSetIds]) {
      expect(back.get(id)! - before.get(id)!, id).toBe(2);
    }
  });

  it('stores copies in memory, never a Blob the database gave', async () => {
    const read = new Set<Blob | undefined>();
    db.symbols.hook('reading', (item) => (read.add(item?.imageBlob), item));
    db.recordings.hook('reading', (item) => (read.add(item?.blob), item));
    const undo = (await remove())!;
    const picture = vi.spyOn(db.symbols, 'add');
    const voice = vi.spyOn(db.recordings, 'add');
    await undo();
    expect(picture).toHaveBeenCalledOnce();
    expect(voice).toHaveBeenCalledOnce();
    expect(read.size).toBeGreaterThan(1);
    expect(read.has(picture.mock.calls[0][0].imageBlob)).toBe(false);
    expect(read.has(voice.mock.calls[0][0].blob)).toBe(false);
  });

  it('leaves alone what was changed or deleted meanwhile, also by a second undo', async () => {
    const boards = TestBed.inject(BoardRepository);
    const { schedule, week } = world.boards;
    const undo = (await remove())!;
    const edited = await boards.setDone((await boards.get(schedule.id))!, 1, false);
    await boards.delete(week.id);
    const { skipped } = await undo();
    expect(skipped).toBe(2);
    expect(await boards.get(schedule.id)).toEqual(edited);
    expect(await boards.get(week.id)).toBeUndefined();
    expect(await db.recordings.get(VOICE)).toBeUndefined();
    expect((await db.stories.get(world.story.id))!.pages).toEqual(world.story.pages);

    const after = await snapshot(db);
    expect((await undo()).restored).toBe(0);
    expect(await snapshot(db)).toEqual(after);
  });

  it('gives a shared voice back to the board nobody changed, and does not take it from a copy', async () => {
    const boards = TestBed.inject(BoardRepository);
    const { week } = world.boards;
    const copy = await boards.duplicate(week.id);
    const undo = (await remove())!;
    expect(await db.recordings.get(VOICE)).toBeUndefined();
    const edited = await boards.save({ ...(await boards.get(week.id))!, title: 'Інша назва' });
    expect((await undo()).skipped).toBe(1);
    expect(await boards.get(week.id)).toEqual(edited);
    expect((await boards.get(copy.id))!.items[0]).toMatchObject({
      symbolId: PHOTO_ID,
      recordingId: VOICE,
    });
    expect(await db.recordings.get(VOICE)).toBeDefined();
  });

  it('two pictures deleted one after the other come back, the last one first', async () => {
    const second = { ...photoRecord(3), id: 'photo:second' };
    await db.symbols.add(second);
    const { week } = world.boards;
    const items = [(await db.boards.get(week.id))!.items[0], { symbolId: second.id, done: true }];
    await db.boards.update(week.id, { items });
    const before = await all();
    const undoFirst = (await remove())!;
    const undoSecond = (await remove(second.id))!;
    // The board has changed since the first delete: that undo gives back only the picture there.
    const between = await db.boards.get(week.id);
    expect(await undoSecond()).toEqual({ restored: 1, skipped: 0 });
    expect((await db.boards.get(week.id))!.items[1]).toEqual(items[1]);
    expect(between!.items[1].symbolId).toBeNull();
    // Its date has moved on, so the first undo leaves it alone rather than guess.
    expect((await undoFirst()).skipped).toBe(1);
    expect(await db.symbols.count()).toBe(before['symbols'].length);
    expect((await db.boards.get(week.id))!.items[1]).toEqual(items[1]);
  });

  it('never replaces a picture that is back already, but fills the places', async () => {
    const undo = (await remove())!;
    const newer = { ...photoRecord(1), labelUk: 'нове' };
    await db.symbols.add(newer);
    await undo();
    expect((await db.symbols.get(PHOTO_ID))!.labelUk).toBe('нове');
    expect((await db.boards.get(world.boards.week.id))!.items[0].symbolId).toBe(PHOTO_ID);
  });

  it('an editor open in another tab cannot save over the delete, nor over the undo', async () => {
    const boards = TestBed.inject(BoardRepository);
    const { schedule } = world.boards;
    const undo = (await remove())!;
    await expect(boards.save(schedule)).rejects.toBeInstanceOf(BoardConflictError);
    const loaded = (await boards.get(schedule.id))!;
    await undo();
    await expect(boards.save(loaded)).rejects.toBeInstanceOf(BoardConflictError);
  });

  it.each(['delete', 'undo'])(
    'a failed %s changes nothing, and can be tried again',
    async (what) => {
      const before = await all();
      const undo = what === 'undo' ? (await remove())! : undefined;
      const now = await snapshot(db);
      vi.spyOn(SYMBOL_OWNERS.keyringSetIds.table(db), 'put').mockImplementationOnce(() => {
        throw new Error('full');
      });
      await expect(undo ? undo() : remove()).rejects.toThrow('full');
      expect(await snapshot(db)).toEqual(now);
      await (undo ?? (await remove())!)();
      expect(await all()).toEqual(before);
    },
  );
});
