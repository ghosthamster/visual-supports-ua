import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contentTime } from '../content-edit';
import type { AppDb } from '../db';
import type { BackupFile, Board } from '../models';
import { assertIntegrity } from '../testing/integrity';
import {
  audioBlob,
  photoRecord,
  PICTOGRAM_ID,
  pictogramRecord,
  seedRichData,
  snapshot,
} from '../testing/seed';
import type { MergeChoice } from './backup-merge';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { ChildProfileRepository } from './child-profile-repository';
import { KeyringRepository } from './keyring-repository';
import { WorksheetRepository } from './worksheet-repository';
import { PassportRepository } from './passport-repository';
import { RecordingRepository } from './recording-repository';
import { ScaleRepository } from './scale-repository';
import { StoryRepository } from './story-repository';
import { SymbolLibraryService } from './symbol-library.service';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';

/** Two devices that once had the same data: `file` is what the other one exported. */
describe('merging two devices that both went on', () => {
  let db: AppDb;
  let backups: BackupService;
  let boards: BoardRepository;
  let stories: StoryRepository;
  let talk: TalkBoardRepository;
  let scales: ScaleRepository;
  let passports: PassportRepository;
  let keyrings: KeyringRepository;
  let recordings: RecordingRepository;
  let now: number;

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    now = 1_000_000;
    // Every write is later than the one before, as in life.
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    boards = TestBed.inject(BoardRepository);
    stories = TestBed.inject(StoryRepository);
    talk = TestBed.inject(TalkBoardRepository);
    scales = TestBed.inject(ScaleRepository);
    passports = TestBed.inject(PassportRepository);
    keyrings = TestBed.inject(KeyringRepository);
    recordings = TestBed.inject(RecordingRepository);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  const asBlob = (file: unknown) => new Blob([JSON.stringify(file)], { type: 'application/json' });
  const exported = async (options?: { recordings: 'omit' }) => backups.exportBackup(options);
  const parsed = async (file: Blob): Promise<BackupFile> => JSON.parse(await file.text());
  const merge = async (file: Blob, choice?: MergeChoice) =>
    (await backups.importBackup(file, 'merge', choice)).merged;
  const question = async (file: Blob) => (await backups.inspectBackup(file)).merge;

  /** Runs `there` on the other device and `here` on this one, both from the data stored now. */
  async function diverge(there: () => Promise<unknown>, here: () => Promise<unknown>) {
    const common = await exported();
    await there();
    const file = await exported();
    await backups.importBackup(common, 'replace');
    await here();
    return file;
  }
  const nothing = async () => undefined;

  /** A schedule with a recording on its first card. */
  async function schedule() {
    await db.symbols.bulkPut([photoRecord(), pictogramRecord()]);
    const clip = await recordings.add(audioBlob(1500, 1), 1000);
    const board = await boards.create('schedule', {}, (draft) => ({
      ...draft,
      title: 'Ранок',
      items: [
        { symbolId: PICTOGRAM_ID, label: 'вмитися', recordingId: clip, done: false },
        { symbolId: PICTOGRAM_ID, label: 'снідати', done: false },
      ],
    }));
    return { clip, board };
  }
  /** The teacher gives the first card another word and another recording. */
  async function edit(board: Board, label = 'чистити зуби', tweak = 2) {
    const stored = (await boards.get(board.id))!;
    const recordingId = await recordings.add(audioBlob(1500, tweak), 1000);
    const items = [{ ...stored.items[0], label, recordingId }, ...stored.items.slice(1)];
    await boards.save({ ...stored, items }, stored.updatedAt, new Map());
    return recordingId;
  }
  const tick = async (board: Board, index = 1) =>
    boards.setDone((await boards.get(board.id))!, index, true);
  const firstCard = async (id: string) => (await boards.get(id))!.items[0];
  const sound = async (id: string) =>
    new Uint8Array(await (await recordings.get(id))!.blob.arrayBuffer()).at(-1);

  describe('a card and its recording changed on one device, a step ticked on the other', () => {
    it('takes the edit from the file, with its recording', async () => {
      const { board, clip } = await schedule();
      let next = '';
      const file = await diverge(
        async () => (next = await edit(board)),
        () => tick(board),
      );
      expect(await question(file)).toEqual({
        fresh: 0,
        differing: [{ kind: 'boards', title: 'Ранок', newer: 'file' }],
      });
      expect(await merge(file)).toEqual({ added: 0, replaced: ['Ранок'], kept: 0, copies: 0 });
      expect(await firstCard(board.id)).toMatchObject({ label: 'чистити зуби', recordingId: next });
      expect(await sound(next)).toBe(2);
      expect(await recordings.get(clip)).toBeUndefined();
      await assertIntegrity(db);
    });

    it('says whose the boards are: copies for several children share a title', async () => {
      const profiles = TestBed.inject(ChildProfileRepository);
      const child = (displayName: string) =>
        profiles.create({ displayName, preferredSymbolSize: 'M', boardColor: '#ffffff' });
      const [lev, ada] = [await child('Лев'), await child('Ада')];
      const { board } = await schedule();
      const copies = await boards.duplicateForEach(board.id, [lev.id, ada.id]);
      const file = await diverge(async () => {
        for (const copy of copies) await edit(copy);
      }, nothing);
      const names = ['Ранок — Ада', 'Ранок — Лев'];
      expect((await question(file)).differing.map(({ title }) => title).sort()).toEqual(names);
      expect((await merge(file))!.replaced.sort()).toEqual(names);
      // Only a message: the stored titles stay without a name.
      expect((await db.boards.toArray()).map(({ title }) => title)).toEqual(Array(3).fill('Ранок'));
    });

    it('moves the date on, so that an editor open in another tab notices', async () => {
      const { board } = await schedule();
      const file = await diverge(
        () => edit(board),
        () => tick(board),
      );
      const ticked = (await boards.get(board.id))!;
      const [incoming] = (await parsed(file)).boards;
      expect(incoming.updatedAt).toBeLessThan(ticked.updatedAt);
      await merge(file);
      const merged = (await boards.get(board.id))!;
      expect(merged.updatedAt).toBeGreaterThan(ticked.updatedAt);
      // Only the date of the write: the edit is as old as it was.
      expect(contentTime(merged)).toBe(contentTime(incoming));
      await expect(boards.save({ ...ticked, title: 'Стара' })).rejects.toThrow();
    });

    it('keeps the edit made here, with its recording', async () => {
      const { board } = await schedule();
      let mine = '';
      const file = await diverge(
        () => tick(board),
        async () => (mine = await edit(board)),
      );
      // The tick is the later write.
      const late = await parsed(file);
      late.boards[0].updatedAt += 10_000_000;
      late.boards[0].contentEdit!.revision = late.boards[0].updatedAt;
      expect((await question(asBlob(late))).differing[0].newer).toBe('here');
      expect(await merge(asBlob(late))).toMatchObject({ replaced: [], kept: 1 });
      expect(await firstCard(board.id)).toMatchObject({ label: 'чистити зуби', recordingId: mine });
      expect(await sound(mine)).toBe(2);
      await assertIntegrity(db);
    });
  });

  describe('a card changed on both devices', () => {
    async function both() {
      const { board } = await schedule();
      const clips = { theirs: '', mine: '' };
      const file = await diverge(
        async () => (clips.theirs = await edit(board, 'там', 3)),
        async () => (clips.mine = await edit(board, 'тут', 4)),
      );
      return { board, file, clips };
    }

    it('newer: the later edit stays', async () => {
      const { board, file, clips } = await both();
      expect(await merge(file)).toMatchObject({ replaced: [], kept: 1 });
      expect(await firstCard(board.id)).toMatchObject({ label: 'тут', recordingId: clips.mine });
      await assertIntegrity(db);
    });

    it('mine: this device stays as it is, even when the file is newer', async () => {
      const { board, file, clips } = await both();
      const later = await parsed(file);
      later.boards[0].updatedAt += 10_000_000;
      const before = await snapshot(db);
      expect(await merge(asBlob(later), 'mine')).toMatchObject({ replaced: [], kept: 1 });
      expect(await snapshot(db)).toEqual(before);
      expect(await recordings.get(clips.mine)).toBeDefined();
      await merge(asBlob(later));
      expect((await firstCard(board.id)).label).toBe('там');
      await assertIntegrity(db);
    });

    it('both: the version of the file is added under a name of its own, once', async () => {
      const { board, file, clips } = await both();
      expect(await merge(file, 'both')).toEqual({ added: 0, replaced: [], kept: 0, copies: 1 });
      const all = await boards.list();
      expect(all.map(({ title }) => title).sort()).toEqual(['Ранок', 'Ранок (з файлу)']);
      const copy = all.find(({ id }) => id !== board.id)!;
      expect(await firstCard(board.id)).toMatchObject({ label: 'тут', recordingId: clips.mine });
      expect(copy.items[0]).toMatchObject({ label: 'там', recordingId: clips.theirs });
      expect(await sound(clips.theirs)).toBe(3);
      await assertIntegrity(db);
      expect(await merge(file, 'both')).toEqual({ added: 0, replaced: [], kept: 1, copies: 0 });
      expect(await db.boards.count()).toBe(2);
      await assertIntegrity(db);
    });
  });

  describe('progress only', () => {
    it('keeps what was ticked here and asks nothing', async () => {
      const { board } = await schedule();
      const file = await diverge(
        () => tick(board, 0),
        () => tick(board, 1),
      );
      const before = await snapshot(db);
      expect(await question(file)).toEqual({ fresh: 0, differing: [] });
      expect(await merge(file)).toEqual({ added: 0, replaced: [], kept: 0, copies: 0 });
      expect(await snapshot(db)).toEqual(before);
    });

    it('keeps the progress here also against a later write there', async () => {
      const { board } = await schedule();
      const file = await parsed(await diverge(() => tick(board, 0), nothing));
      expect(file.boards[0].updatedAt).toBeGreaterThan((await boards.get(board.id))!.updatedAt);
      await merge(asBlob(file));
      expect((await boards.get(board.id))!.items.map(({ done }) => done)).toEqual([false, false]);
    });

    it.each<[string, (board: Board) => Promise<unknown>]>([
      ['a reset', (board) => boards.resetDone(board)],
      ['a choice', (board) => boards.setChoice(board, 0)],
      ['the view of show mode', (board) => boards.setShowMode(board, 'step')],
      [
        'the paper of the last print',
        (board) => boards.save({ ...board, style: { ...board.style, paperSize: 'a5' } }),
      ],
    ])('is not an edit: %s', async (_name, write) => {
      const { board } = await schedule();
      await tick(board);
      const before = (await boards.get(board.id))!;
      await write(before);
      const after = (await boards.get(board.id))!;
      expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
      expect(contentTime(after)).toBe(contentTime(before));
    });
  });

  describe('every kind', () => {
    type World = Awaited<ReturnType<typeof seedRichData>>;
    const kinds: [string, (w: World) => Promise<unknown>, (w: World) => Promise<unknown>][] = [
      [
        'stories',
        async ({ story }) => stories.rename(story.id, 'Зміна'),
        async ({ story }) => {
          const stored = (await stories.get(story.id))!;
          await stories.save(stored);
        },
      ],
      [
        'talkBoards',
        async ({ talkBoard }) =>
          talk.save({ ...(await talk.get(talkBoard.id))!, title: 'Зміна', sentence: true }),
        async ({ talkBoard }) => {
          const stored = (await talk.get(talkBoard.id))!;
          await talk.save({ ...stored, sound: !stored.sound });
        },
      ],
      [
        'scales',
        async ({ scale }) => scales.save({ ...(await scales.get(scale.id))!, title: 'Зміна' }),
        async ({ scale }) => {
          const stored = (await scales.get(scale.id))!;
          await scales.save({ ...stored, sound: !stored.sound });
        },
      ],
      [
        'passports',
        async ({ passport }) =>
          passports.save({ ...(await passports.get(passport.id))!, name: 'Зміна' }),
        async ({ passport }) => passports.save((await passports.get(passport.id))!),
      ],
      [
        'keyringSets',
        async ({ keyring }) =>
          keyrings.save({ ...(await keyrings.get(keyring.id))!, title: 'Зміна' }),
        async ({ keyring }) => keyrings.save((await keyrings.get(keyring.id))!),
      ],
      [
        'worksheets',
        async ({ worksheet }) => saveWorksheet(worksheet.id, 'Зміна'),
        async ({ worksheet }) => saveWorksheet(worksheet.id),
      ],
    ];
    const saveWorksheet = async (id: string, title?: string) => {
      const worksheets = TestBed.inject(WorksheetRepository);
      const stored = (await worksheets.get(id))!;
      return worksheets.save(id, { ...stored, title: title ?? stored.title }, stored.updatedAt);
    };
    const name = (row: object) => ('title' in row ? row.title : 'name' in row ? row.name : '');

    describe.each(kinds)('%s', (kind, change, touch) => {
      const table = () => db.table<{ id: string }>(kind);

      it('an edit there wins over a later write without an edit here', async () => {
        const world = await seedRichData(db);
        const file = await diverge(
          () => change(world),
          () => touch(world),
        );
        expect((await question(file)).differing).toMatchObject([{ kind, newer: 'file' }]);
        await merge(file);
        expect((await table().toArray()).map(name)).toEqual(['Зміна']);
        await assertIntegrity(db);
      });

      it('an edit here stays against a later write without an edit there', async () => {
        const world = await seedRichData(db);
        const common = await exported();
        await change(world);
        const edited = await exported();
        await backups.importBackup(common, 'replace');
        await touch(world);
        const file = await exported();
        await backups.importBackup(edited, 'replace');
        const before = await snapshot(db);
        expect(await merge(file)).toMatchObject({ kept: 1, replaced: [] });
        expect(await snapshot(db)).toEqual(before);
      });

      it('both: adds the version of the file under its own name', async () => {
        const world = await seedRichData(db);
        const file = await diverge(() => change(world), nothing);
        expect(await merge(file, 'both')).toMatchObject({ copies: 1 });
        expect(await table().count()).toBe(2);
        expect((await table().toArray()).map(name)).toContain('Зміна (з файлу)');
        await merge(file, 'both');
        expect(await table().count()).toBe(2);
        await assertIntegrity(db);
      });
    });

    it('a profile and the name of a picture stay as they are here', async () => {
      const { profile } = await seedRichData(db);
      const profiles = TestBed.inject(ChildProfileRepository);
      const library = TestBed.inject(SymbolLibraryService);
      const file = await diverge(async () => {
        await profiles.update(profile.id, { ...profile, displayName: 'Там' });
        await library.rename(PICTOGRAM_ID, 'там');
      }, nothing);
      const before = await snapshot(db);
      expect((await question(file)).differing).toEqual([]);
      await merge(file);
      expect(await snapshot(db)).toEqual(before);
    });

    it.each([
      ['a deleted picture does', false],
      ['a deleted picture and its undo do', true],
    ])('%s not make its items newer than an edit made there', async (_, undone) => {
      const { boards: seeded } = await seedRichData(db);
      const library = TestBed.inject(SymbolLibraryService);
      const file = await diverge(
        () => boards.rename(seeded.schedule.id, 'Зміна'),
        async () => {
          await boards.setDone(seeded.schedule, 0, true);
          const usage = await library.findUsage('photo:p');
          const undo = await library.deleteSafely('photo:p', {
            confirmedBoardIds: usage.boardIds,
            confirmedStoryIds: usage.storyIds,
            confirmedTalkBoardIds: usage.talkBoardIds,
            confirmedScaleIds: usage.scaleIds,
            confirmedPassportIds: usage.passportIds,
            confirmedKeyringSetIds: usage.keyringSetIds,
            confirmedWorksheetIds: usage.worksheetIds,
          });
          if (undone) expect((await undo!()).skipped).toBe(0);
        },
      );
      await merge(file);
      expect((await boards.get(seeded.schedule.id))!.title).toBe('Зміна');
      await assertIntegrity(db);
    });

    it('a deleted profile does not make its boards newer than an edit made there', async () => {
      const { profile, boards: seeded } = await seedRichData(db);
      const file = await diverge(
        () => boards.rename(seeded.schedule.id, 'Зміна'),
        () => TestBed.inject(ChildProfileRepository).delete(profile.id),
      );
      await merge(file);
      expect((await boards.get(seeded.schedule.id))!.title).toBe('Зміна');
      await assertIntegrity(db);
    });
  });

  describe('«Замінити скрізь»', () => {
    const replace = async () => {
      const library = TestBed.inject(SymbolLibraryService);
      const usage = await library.findUsage(PICTOGRAM_ID);
      return library.replaceEverywhere(PICTOGRAM_ID, 'photo:p', usage);
    };

    it('does not win over an edit made on the other device before a tick here', async () => {
      const { board } = await schedule();
      const file = await diverge(
        () => edit(board),
        async () => {
          await tick(board);
          await replace();
        },
      );
      await merge(file);
      expect((await firstCard(board.id)).label).toBe('чистити зуби');
    });

    it('reaches a device where the board was only ticked', async () => {
      const { board } = await schedule();
      const file = await diverge(replace, () => tick(board));
      await merge(file);
      expect((await firstCard(board.id)).symbolId).toBe('photo:p');
    });
  });

  describe('files and records from before this field', () => {
    it('an old record that was never written since counts by updatedAt', async () => {
      const { board } = await schedule();
      const file = await parsed(await exported());
      file.boards[0] = { ...file.boards[0], title: 'Файл', updatedAt: board.updatedAt + 1 };
      await merge(asBlob(file));
      expect((await boards.get(board.id))!.title).toBe('Файл');
      file.boards[0] = { ...file.boards[0], title: 'Старий', updatedAt: board.updatedAt };
      await merge(asBlob(file));
      expect((await boards.get(board.id))!.title).toBe('Файл');
    });

    it('an edit made by an older app wins, though it copied the field along', async () => {
      const { board } = await schedule();
      await tick(board);
      const file = await parsed(await exported());
      expect(file.boards[0].contentEdit).toBeDefined();
      file.boards[0].title = 'Стара версія застосунку';
      file.boards[0].updatedAt += 5000;
      await merge(asBlob(file));
      expect((await boards.get(board.id))!.title).toBe('Стара версія застосунку');
    });

    it('does not raise the schema number, so older apps still read the file', async () => {
      const board = await boards.create('schedule');
      const before = (await parsed(await exported())).schemaVersion;
      await boards.setShowMode(board, 'step');
      const file = await parsed(await exported());
      expect(file.boards[0].contentEdit).toBeDefined();
      expect(file.schemaVersion).toBe(before);
    });
  });

  describe('recordings', () => {
    it('a file without recordings does not differ by them alone', async () => {
      await schedule();
      const file = await exported({ recordings: 'omit' });
      expect((await question(file)).differing).toEqual([]);
    });

    it('only another recording is a difference, and the later one stays', async () => {
      const { board, clip } = await schedule();
      let next = '';
      const file = await diverge(async () => (next = await edit(board, 'вмитися')), nothing);
      expect((await question(file)).differing).toHaveLength(1);
      await merge(file);
      expect((await firstCard(board.id)).recordingId).toBe(next);
      expect(await recordings.get(clip)).toBeUndefined();
      await assertIntegrity(db);
    });

    it('never deletes a clip of a replaced version that a kept copy still uses', async () => {
      const { board, clip } = await schedule();
      let copy = '';
      const file = await diverge(
        () => edit(board),
        async () => (copy = (await boards.duplicate(board.id)).id),
      );
      await merge(file);
      expect((await firstCard(copy)).recordingId).toBe(clip);
      expect(await sound(clip)).toBe(1);
      await assertIntegrity(db);
    });

    it('gives a card without a caption the word its recording says', async () => {
      const { board } = await schedule();
      const library = TestBed.inject(SymbolLibraryService);
      const file = await diverge(
        async () => {
          await library.rename(PICTOGRAM_ID, 'собака');
          await edit(board, '');
        },
        () => library.rename(PICTOGRAM_ID, 'песик'),
      );
      await merge(file);
      expect((await firstCard(board.id)).label).toBe('собака');
      expect((await db.symbols.get(PICTOGRAM_ID))!.labelUk).toBe('песик');
      // The word it got is no difference.
      expect((await question(file)).differing).toEqual([]);
    });
  });

  it('counts what is new, and a second merge of the same file finds nothing', async () => {
    const world = await seedRichData(db);
    const file = await exported();
    await backups.clearAll();
    expect(await question(file)).toEqual({ fresh: 10, differing: [] });
    expect(await merge(file)).toEqual({ added: 10, replaced: [], kept: 0, copies: 0 });
    expect(await question(file)).toEqual({ fresh: 0, differing: [] });
    expect(await boards.get(world.boards.token.id)).toBeDefined();
  });

  it('a merge that fails halfway leaves everything as it was', async () => {
    const { board } = await schedule();
    const file = await diverge(
      () => edit(board),
      () => tick(board),
    );
    const before = await snapshot(db);
    vi.spyOn(db.keyringSets, 'bulkPut').mockImplementationOnce(() => {
      throw new Error('quota');
    });
    await expect(merge(file)).rejects.toThrow('quota');
    expect(await snapshot(db)).toEqual(before);
  });
});
