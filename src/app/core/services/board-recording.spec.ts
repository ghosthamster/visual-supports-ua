import { TestBed } from '@angular/core/testing';
import { boardRecordingIds, type RecordingRecord } from '../recording';
import type { AppDb } from '../db';
import type { BackupFile, Board, BoardItem } from '../models';
import { decodeShareFile } from '../share/board-share';
import { assertIntegrity } from '../testing/integrity';
import { audioBlob, PHOTO_ID, photoRecord, PICTOGRAM_ID, pictogramRecord } from '../testing/seed';
import { copyDay } from '../week';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { BoardShareService } from './board-share.service';
import { ORPHAN_RECORDING_GRACE_MS } from './recording-cleanup';
import { RecordingRepository } from './recording-repository';
import { SymbolLibraryService } from './symbol-library.service';
import { setupTestDb } from './test-db';

/** Teacher recordings on board cards: ownership, undo, clean-up, backups and sharing. */
describe('board card recordings', () => {
  let db: AppDb;
  let boards: BoardRepository;
  let recordings: RecordingRepository;
  let backups: BackupService;

  beforeEach(async () => {
    db = setupTestDb();
    boards = TestBed.inject(BoardRepository);
    recordings = TestBed.inject(RecordingRepository);
    backups = TestBed.inject(BackupService);
    await db.symbols.bulkPut([photoRecord(), pictogramRecord()]);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await assertIntegrity(db);
    await db.delete();
  });

  const clip = (tweak = 1) => recordings.add(audioBlob(1500, tweak), 1000);
  const card = (recordingId?: string, more: Partial<BoardItem> = {}): BoardItem => ({
    symbolId: PICTOGRAM_ID,
    done: false,
    ...(recordingId ? { recordingId } : {}),
    ...more,
  });
  const schedule = (...items: BoardItem[]) =>
    boards.create('schedule', {}, (board) => ({ ...board, items }));
  const clipIds = async () => (await db.recordings.toCollection().primaryKeys()).sort();
  const stored = async (id: string) => (await db.boards.get(id))!;
  const json = async (options?: Parameters<BackupService['exportBackup']>[0]) =>
    JSON.parse(await (await backups.exportBackup(options)).text()) as BackupFile;
  const file = (data: unknown) => new Blob([JSON.stringify(data)], { type: 'application/json' });
  const bytes = async (id: string) =>
    new Uint8Array(await (await db.recordings.get(id))!.blob.arrayBuffer()).at(-1);

  describe('editing', () => {
    it('stores a clip from memory together with its card, and Undo and redo keep it', async () => {
      const drafts = new Map<string, RecordingRecord>();
      const before = await schedule(card(), card(), card());
      const id = await recordings.add(audioBlob(1500, 9), 1000, drafts);
      expect(await clipIds()).toEqual([]);

      const items = [card(id), card(), card()];
      let board = await boards.save({ ...before, items }, before.updatedAt, drafts);
      expect(await clipIds()).toEqual([id]);

      // Undo: the clip leaves the database, but not the editor.
      board = await boards.save({ ...board, items: before.items }, board.updatedAt, drafts);
      expect(await clipIds()).toEqual([]);
      board = await boards.save({ ...board, items }, board.updatedAt, drafts);
      expect(await clipIds()).toEqual([id]);
      expect(await bytes(id)).toBe(9);
      expect(boardRecordingIds(board)).toEqual([id]);
    });

    it('brings a clip back after the start-up sweep has run', async () => {
      const drafts = new Map<string, RecordingRecord>();
      const id = await clip();
      const board = await schedule(card(id), card(), card());
      const without = [card(), card(), card()];
      const removed = await boards.save({ ...board, items: without }, board.updatedAt, drafts);
      await recordings.sweepOrphans(Date.now() + 2 * ORPHAN_RECORDING_GRACE_MS);
      await boards.save({ ...removed, items: board.items }, removed.updatedAt, drafts);
      expect(await clipIds()).toEqual([id]);
    });

    it('the sweep keeps the clip of a saved card', async () => {
      const id = await clip();
      await schedule(card(id), card(), card());
      expect(await recordings.sweepOrphans(Date.now() + 2 * ORPHAN_RECORDING_GRACE_MS)).toEqual([]);
      await recordings.deleteUnreferenced([id]);
      expect(await clipIds()).toEqual([id]);
    });

    it('a moved step takes its clip along, and a deleted card takes it away', async () => {
      const [a, b] = [await clip(1), await clip(2)];
      const board = await schedule(card(a, { label: 'А' }), card(b, { label: 'Б' }), card());
      const [first, second, third] = board.items;
      const moved = await boards.save({ ...board, items: [second, first, third] });
      expect(moved.items.map(({ label, recordingId }) => [label, recordingId])).toEqual([
        ['Б', b],
        ['А', a],
        [undefined, undefined],
      ]);
      await boards.save({ ...moved, items: [second, third] });
      expect(await clipIds()).toEqual([b]);
    });

    it('a refused save loses no clip', async () => {
      const id = await clip();
      const board = await schedule(card(id), card(), card());
      await expect(boards.save({ ...board, items: [card(), card(), card()] }, 1)).rejects.toThrow();
      expect(await clipIds()).toEqual([id]);
    });

    it('drops the reference to a clip that exists nowhere', async () => {
      const board = await schedule(card(), card(), card());
      const saved = await boards.save({ ...board, items: [card('gone'), card(), card()] });
      expect(saved.items[0]).toEqual(card());
    });

    it('progress taps and a rename keep the clip', async () => {
      const id = await clip();
      const board = await schedule(card(id), card(), card());
      await boards.setDone(board, 0, true);
      await boards.resetDone(board);
      await boards.rename(board.id, 'Ранок');
      expect((await stored(board.id)).items[0].recordingId).toBe(id);
    });
  });

  describe('copies and deletion', () => {
    it('a copy shares the clip, and it goes with the last board that uses it', async () => {
      const id = await clip();
      const board = await schedule(card(id), card(), card());
      const copy = await boards.duplicate(board.id);
      expect(boardRecordingIds(copy)).toEqual([id]);
      await boards.delete(board.id);
      expect(await clipIds()).toEqual([id]);
      await boards.delete(copy.id);
      expect(await clipIds()).toEqual([]);
    });

    it('«Повернути дошку» brings the voice back', async () => {
      const id = await clip(5);
      const board = await schedule(card(id), card(), card());
      const undo = await boards.delete(board.id);
      expect(await clipIds()).toEqual([]);
      await undo!();
      expect((await stored(board.id)).items[0].recordingId).toBe(id);
      expect(await bytes(id)).toBe(5);
    });

    it('a returned board whose clip is lost comes back without it', async () => {
      const board = await schedule(card(await clip()), card(), card());
      vi.spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValue(new DOMException('gone'));
      const undo = await boards.delete(board.id);
      await undo!();
      expect((await stored(board.id)).items[0]).toEqual(card());
    });

    it('returns a shared clip that lost its other owner meanwhile', async () => {
      const id = await clip();
      const board = await schedule(card(id), card(), card());
      const copy = await boards.duplicate(board.id);
      const undo = await boards.delete(board.id);
      await boards.delete(copy.id);
      await undo!();
      expect(await clipIds()).toEqual([id]);
    });

    it('a deleted picture takes the clip of its word, but not of a card with its own caption', async () => {
      const [word, phrase] = [await clip(1), await clip(2)];
      const board = await schedule(
        card(word, { symbolId: PHOTO_ID }),
        card(phrase, { symbolId: PHOTO_ID, label: 'Одягаємо синю куртку' }),
        card(),
      );
      await TestBed.inject(SymbolLibraryService).deleteSafely(PHOTO_ID, {
        confirmedBoardIds: [board.id],
      });
      const { items } = await stored(board.id);
      expect(items[0].recordingId).toBeUndefined();
      expect(items[1].recordingId).toBe(phrase);
      expect(await clipIds()).toEqual([phrase]);
    });

    it('a copied day of a week board shares the clips', async () => {
      const id = await clip();
      const week = await boards.create('week', {}, (board) => ({
        ...board,
        days: board.days!.map((day, i) => (i === 0 ? { count: 1 } : day)),
        items: [card(id)],
      }));
      const copied = await boards.save(copyDay(week, 0, [1]));
      expect(copied.items.map((item) => item.recordingId)).toEqual([id, id]);
      await boards.save({ ...copied, items: [], days: copied.days!.map(() => ({ count: 0 })) });
      expect(await clipIds()).toEqual([]);
    });
  });

  describe('backup', () => {
    it('survives a round trip, under a number older apps refuse', async () => {
      const id = await clip(3);
      const board = await schedule(card(id), card(), card());
      const data = await json();
      expect(data.schemaVersion).toBe(11);
      expect(data.recordings!.map((item) => item.id)).toEqual([id]);
      await backups.clearAll();
      await backups.importBackup(file(data), 'replace');
      expect((await stored(board.id)).items).toEqual(board.items);
      expect(await bytes(id)).toBe(3);
      expect((await backups.recordingExportInfo()).count).toBe(1);
    });

    it('boards without recordings keep their old number', async () => {
      await schedule(card(), card(), card());
      expect((await json()).schemaVersion).toBe(5);
    });

    it('a copy without recordings has no ids and the old number', async () => {
      await schedule(card(await clip()), card(), card());
      const data = await json({ recordings: 'omit' });
      expect(data).toMatchObject({
        schemaVersion: 5,
        recordingsIncluded: false,
        recordingsOmitted: 1,
      });
      expect(JSON.stringify(data.boards)).not.toContain('recordingId');
    });

    it('one unreadable clip does not stop the copy', async () => {
      const [lost, good] = [await clip(1), await clip(2)];
      const board = await schedule(card(lost), card(good), card());
      const read = Blob.prototype.arrayBuffer;
      const lostSize = 1501;
      await db.recordings.update(lost, { blob: audioBlob(lostSize) });
      vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
        return this.size === lostSize
          ? Promise.reject(new DOMException('gone', 'NotFoundError'))
          : read.call(this);
      });
      const onUnreadable = vi.fn();
      const data = await json({ onUnreadable });
      expect(onUnreadable).toHaveBeenCalledWith({ photos: [], recordings: 1 });
      expect(data.recordingsIncluded).toBe(false);
      const [saved] = data.boards;
      expect(saved.id).toBe(board.id);
      expect(saved.items.map((item) => item.recordingId)).toEqual([undefined, good, undefined]);
    });

    it('a newer board from the file replaces the clip; a colliding id gets a new one', async () => {
      const id = await clip(1);
      const board = await schedule(card(id), card(), card());
      const data = await json();
      await db.recordings.update(id, { blob: audioBlob(1500, 8) });
      data.boards[0].updatedAt += 10;
      await backups.importBackup(file(data), 'merge');
      const [next] = boardRecordingIds(await stored(board.id));
      expect(next).not.toBe(id);
      expect(await bytes(next)).toBe(1);
      expect(await clipIds()).toEqual([next]);
    });

    it('a merge that says the recording was removed removes it', async () => {
      const [a, b] = [await clip(1), await clip(2)];
      const board = await schedule(card(a), card(b), card());
      const data = await json();
      delete data.boards[0].items[0].recordingId;
      data.boards[0].updatedAt += 10;
      await backups.importBackup(file(data), 'merge');
      expect(boardRecordingIds(await stored(board.id))).toEqual([b]);
      expect(await clipIds()).toEqual([b]);
    });

    it.each([
      ['made without recordings', { recordingsIncluded: false, schemaVersion: 11 }],
      ['of an app that did not know board recordings', { schemaVersion: 5 }],
    ])(
      'a merge of a file %s keeps the local clips by their words',
      async (_name, patch: object) => {
        const [a, b] = [await clip(1), await clip(2)];
        const board = await schedule(card(a, { label: 'А' }), card(b, { label: 'Б' }), card());
        const data = await json({ recordings: 'omit' });
        delete data.recordingsIncluded;
        const [incoming] = data.boards;
        incoming.items = [incoming.items[1], { ...incoming.items[0], label: 'В' }, card()];
        incoming.updatedAt += 10;
        await backups.importBackup(file({ ...data, ...patch }), 'merge');
        const { items } = await stored(board.id);
        expect(items.map((item) => item.recordingId)).toEqual([b, undefined, undefined]);
        // The clip of the changed word is not deleted at once, but by a later sweep.
        expect(await clipIds()).toEqual([a, b].sort());
        await recordings.sweepOrphans(Date.now() + 2 * ORPHAN_RECORDING_GRACE_MS);
        expect(await clipIds()).toEqual([b]);
      },
    );

    it('a file with a cancelled step but no recordings says nothing about them', async () => {
      const id = await clip();
      const board = await schedule(card(id), card(), card());
      const data = await json();
      delete data.boards[0].items[0].recordingId;
      data.boards[0].items[1].cancelled = true;
      data.boards[0].updatedAt += 10;
      const patch = { schemaVersion: 12, recordings: [] };
      await backups.importBackup(file({ ...data, ...patch }), 'merge');
      const { items } = await stored(board.id);
      expect(items[0].recordingId).toBe(id);
      expect(items[1].cancelled).toBe(true);
    });

    it('a merge of a file without recordings keeps the clip a copied day shares', async () => {
      const [shared, own] = [await clip(1), await clip(2)];
      const week = await boards.create('week', {}, (board) => ({
        ...board,
        days: board.days!.map((day, i) => (i === 0 ? { count: 2 } : day)),
        items: [card(shared, { label: 'Їмо' }), card(own, { label: 'Гуляємо' })],
      }));
      const local = await boards.save(copyDay(week, 0, [1, 2]));
      const data = await json({ recordings: 'omit' });
      data.boards[0].title = 'Наш тиждень';
      data.boards[0].updatedAt += 10;
      await backups.importBackup(file(data), 'merge');
      const merged = await stored(week.id);
      expect(merged.title).toBe('Наш тиждень');
      expect(merged.items).toEqual(local.items);

      // One more card with these words than here: it was added elsewhere and has no voice.
      data.boards[0] = {
        ...data.boards[0],
        updatedAt: merged.updatedAt + 10,
        days: merged.days!.map((day, i) => (i === 3 ? { count: 1 } : day)),
        items: [...data.boards[0].items, card(undefined, { label: 'Їмо' })],
      };
      await backups.importBackup(file(data), 'merge');
      expect((await stored(week.id)).items.map((item) => item.recordingId)).toEqual([
        ...[shared, own, shared, own, shared, own],
        undefined,
      ]);
    });

    it.each([7, '', {}, null])('refuses a file whose recording id is %j', async (recordingId) => {
      await schedule(card(), card(), card());
      const data = await json();
      Object.assign(data.boards[0].items[0], { recordingId });
      await expect(backups.importBackup(file(data), 'merge')).rejects.toThrow('пошкоджено');
    });

    it('drops an id the file has no clip for, and a clip whose card lost its picture', async () => {
      const id = await clip();
      const board = await schedule(card('nowhere'), card(id, { symbolId: PHOTO_ID }), card());
      const data = await json();
      data.boards[0].items[0].recordingId = 'nowhere';
      data.symbols = data.symbols.filter((symbol) => symbol.id !== PHOTO_ID);
      await backups.importBackup(file(data), 'replace');
      expect(boardRecordingIds(await stored(board.id))).toEqual([]);
      expect(await clipIds()).toEqual([]);
    });
  });

  it('a shared file and link never carry recordings', async () => {
    const id = await clip();
    const board: Board = await schedule(card(id, { label: 'Куртка' }), card(), card());
    const reward = { ...card(id) };
    const share = TestBed.inject(BoardShareService);
    const text = await (await share.buildFile({ ...board, reward }, true)).blob.text();
    expect(text).toContain('Куртка');
    expect(text).not.toContain('recording');
    expect(text).not.toContain(id);

    // Nor does a file that somebody else made bring an id in.
    const forged = JSON.parse(text);
    forged.board.items[0].recordingId = id;
    expect(JSON.stringify(decodeShareFile(JSON.stringify(forged)))).not.toContain(id);
  });
});
