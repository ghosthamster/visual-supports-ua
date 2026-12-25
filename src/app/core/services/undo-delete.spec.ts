import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import { assertIntegrity } from '../testing/integrity';
import { audioBlob, PHOTO_ID, seedRichData, snapshot } from '../testing/seed';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { ChildProfileRepository } from './child-profile-repository';
import { KeyringRepository } from './keyring-repository';
import { PassportRepository } from './passport-repository';
import { ScaleRepository } from './scale-repository';
import { StoryRepository } from './story-repository';
import { SymbolLibraryService } from './symbol-library.service';
import { TalkBoardRepository } from './talk-board-repository';
import { WorksheetRepository } from './worksheet-repository';
import { setupTestDb } from './test-db';
import type { UndoDelete } from './undo-delete';

/** A copy without recordings: a clip belongs to the item under test only. */
function voiceless<T extends object>(item: T): T {
  return JSON.parse(
    JSON.stringify(item, (key, value) => (key === 'recordingId' ? undefined : value)),
  );
}

type World = Awaited<ReturnType<typeof seedRichData>>;

type Deletes = Type<{ delete(id: string): Promise<UndoDelete | undefined> }>;

const KINDS = [
  { kind: 'board', store: 'boards', repo: BoardRepository, of: (w: World) => w.boards.schedule },
  { kind: 'token board', store: 'boards', repo: BoardRepository, of: (w: World) => w.boards.token },
  { kind: 'story', store: 'stories', repo: StoryRepository, of: (w: World) => w.story },
  {
    kind: 'talk board',
    store: 'talkBoards',
    repo: TalkBoardRepository,
    of: (w: World) => w.talkBoard,
  },
  { kind: 'scale', store: 'scales', repo: ScaleRepository, of: (w: World) => w.scale },
  {
    kind: 'keyring set',
    store: 'keyringSets',
    repo: KeyringRepository,
    of: (w: World) => w.keyring,
  },
  { kind: 'passport', store: 'passports', repo: PassportRepository, of: (w: World) => w.passport },
  {
    kind: 'worksheet',
    store: 'worksheets',
    repo: WorksheetRepository,
    of: (w: World) => w.worksheet,
  },
] satisfies { kind: string; store: string; repo: Deletes; of: (w: World) => object }[];

describe.each(KINDS)('undo of a deleted $kind', ({ kind, store, repo, of }) => {
  let db: AppDb;
  let world: World;
  let id: string;
  const remove = async () => (await TestBed.inject<InstanceType<Deletes>>(repo).delete(id))!;
  const record = () => db.table(store).get(id);
  const order = () => db.table(store).orderBy('updatedAt').primaryKeys();

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    world = await seedRichData(db);
    id = of(world).id;
    // A newer and an older item of its kind, so that the place in the list means something.
    const item = of(world);
    await db.table(store).bulkAdd([
      { ...voiceless(item), id: 'newer', updatedAt: item.updatedAt + 1000 },
      { ...voiceless(item), id: 'older', updatedAt: item.updatedAt - 1000 },
    ]);
    // The boards get a voice too.
    const { recordings } = db;
    const clip = (await recordings.get(world.clips.story))!;
    await recordings.add({ ...clip, id: 'board-clip', blob: audioBlob(1500, 9) });
    await db.boards.update(world.boards.schedule.id, {
      items: world.boards.schedule.items.map((item, i) =>
        i === 1 ? { ...item, recordingId: 'board-clip' } : item,
      ),
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await assertIntegrity(db);
    await db.delete();
  });

  it('brings everything back: words, pictures, voice, id, dates and place', async () => {
    const [before, place] = [await snapshot(db), await order()];
    const undo = await remove();
    expect(await record()).toBeUndefined();
    await assertIntegrity(db);
    expect(await undo()).toBe(true);
    expect(await snapshot(db)).toEqual(before);
    expect(await order()).toEqual(place);
  });

  it('stores its recordings from a copy in memory, never the Blob the database gave', async () => {
    const read = new Set<Blob>();
    db.recordings.hook('reading', (item) => (read.add(item.blob), item));
    const undo = await remove();
    const add = vi.spyOn(db.recordings, 'add');
    await undo();
    for (const [item] of add.mock.calls) expect(read.has(item.blob)).toBe(false);
    const withVoice = ['board', 'story', 'talk board', 'scale'].includes(kind);
    expect(add).toHaveBeenCalledTimes(withVoice ? 1 : 0);
  });

  it('leaves out a picture and a child deleted meanwhile, and keeps the date', async () => {
    const { updatedAt } = await record();
    const undo = await remove();
    const library = TestBed.inject(SymbolLibraryService);
    const usage = await library.findUsage(PHOTO_ID);
    await library.deleteSafely(PHOTO_ID, {
      confirmedBoardIds: usage.boardIds,
      confirmedStoryIds: usage.storyIds,
      confirmedTalkBoardIds: usage.talkBoardIds,
      confirmedScaleIds: usage.scaleIds,
      confirmedPassportIds: usage.passportIds,
      confirmedKeyringSetIds: usage.keyringSetIds,
      confirmedWorksheetIds: usage.worksheetIds,
    });
    await TestBed.inject(ChildProfileRepository).delete(world.profile.id);
    await undo();
    const back = await record();
    expect(back.updatedAt).toBe(updatedAt);
    expect(back.childProfileId).toBeUndefined();
    if (kind === 'talk board') {
      // The word the child hears stays, as after an import; it shows without a picture.
      expect(back.cells[0]).toEqual(world.talkBoard.cells[0]);
    } else expect(JSON.stringify(back)).not.toContain(PHOTO_ID);
    await assertIntegrity(db);
  });

  it('never replaces an item that is back already', async () => {
    const original = await record();
    const undo = await remove();
    await db.table(store).add({ ...voiceless(original), updatedAt: original.updatedAt + 5 });
    expect(await undo()).toBe(false);
    expect((await record()).updatedAt).toBe(original.updatedAt + 5);
  });

  it('a second undo, also at the same time, changes nothing', async () => {
    const before = await snapshot(db);
    const undo = await remove();
    expect((await Promise.all([undo(), undo()])).sort()).toEqual([false, true]);
    expect(await undo()).toBe(false);
    expect(await snapshot(db)).toEqual(before);
  });

  it('a failed undo stores nothing and can be tried again', async () => {
    const before = await snapshot(db);
    const undo = await remove();
    const after = await snapshot(db);
    const refuse = () => {
      throw new Error('full');
    };
    db.table(store).hook('creating', refuse);
    await expect(undo()).rejects.toThrow('full');
    db.table(store).hook('creating').unsubscribe(refuse);
    expect(await snapshot(db)).toEqual(after);
    expect(await undo()).toBe(true);
    expect(await snapshot(db)).toEqual(before);
  });

  it('leaves alone what a restored backup has brought back', async () => {
    const backups = TestBed.inject(BackupService);
    const file = await backups.exportBackup();
    const undo = await remove();
    await backups.importBackup(file, 'merge');
    const restored = await snapshot(db);
    expect(await undo()).toBe(false);
    expect(await snapshot(db)).toEqual(restored);
  });

  it('offers nothing for an item that does not exist', async () => {
    expect(await TestBed.inject<InstanceType<Deletes>>(repo).delete('nothing')).toBeUndefined();
  });
});
