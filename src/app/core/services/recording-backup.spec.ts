import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import { BACKUP_SCHEMA_VERSION, type BackupFile } from '../models';
import {
  MAX_BACKUP_FILE_BYTES,
  MAX_RECORDING_BYTES,
  MIN_RECORDING_BYTES,
  type RecordingRecord,
} from '../recording';
import { BackupService, RecordingExportError, RecordingsTooLargeError } from './backup.service';
import { RecordingRepository } from './recording-repository';
import { SymbolLibraryService } from './symbol-library.service';
import { ScaleRepository } from './scale-repository';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';

describe('teacher recordings', () => {
  let db: AppDb;
  let backups: BackupService;
  let recordings: RecordingRepository;
  let talk: TalkBoardRepository;
  let scales: ScaleRepository;
  /** The picture the talk cells below refer to; imports drop ids of pictures they do not have. */
  const cellSymbol = {
    id: 's',
    source: 'arasaac' as const,
    sourceId: 's',
    labelUk: 'мама',
    keywords: [],
    attribution: '',
  };
  const empty: BackupFile = {
    app: 'visual-supports-ua',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: '2026-12-12T00:00:00.000Z',
    symbols: [cellSymbol],
    boards: [],
    stories: [],
    talkBoards: [],
    scales: [],
    childProfiles: [],
    recordings: [],
  };
  /** WebM magic bytes (EBML) followed by filler: big enough and recognisable as real audio. */
  const webmBytes = (size = 1500) => {
    const bytes = new Uint8Array(size);
    bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
    return bytes;
  };
  const toBase64 = (bytes: Uint8Array) =>
    btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
  const audio = (size = 1500) => new Blob([webmBytes(size)], { type: 'audio/webm;codecs=opus' });
  const file = (patch: Partial<BackupFile>) =>
    new Blob([JSON.stringify({ ...empty, ...patch })], { type: 'application/json' });

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    db = setupTestDb();
    await db.symbols.put(cellSymbol);
    backups = TestBed.inject(BackupService);
    recordings = TestBed.inject(RecordingRepository);
    talk = TestBed.inject(TalkBoardRepository);
    scales = TestBed.inject(ScaleRepository);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await db.delete();
  });

  async function boardWithRecording() {
    // Saving a talk board drops pictures that are not in the library.
    await db.symbols.put({
      id: 's',
      source: 'arasaac',
      sourceId: '1',
      labelUk: 'мама',
      keywords: [],
      attribution: '',
    });
    const id = await recordings.add(audio(), 1234);
    const board = await talk.create('Дошка', [{ symbolId: 's', label: 'мама', recordingId: id }]);
    return { id, board };
  }

  describe('repository', () => {
    it('stores a clip with a clean MIME type and reads it back', async () => {
      const id = await recordings.add(audio(), 1234.6);
      const record = await recordings.get(id);
      expect(record).toMatchObject({ id, mimeType: 'audio/webm', durationMs: 1235 });
      expect([...(await recordings.blobs([id, 'missing'])).keys()]).toEqual([id]);
      await recordings.delete(id, undefined);
      expect(await recordings.get(id)).toBeUndefined();
    });

    it('rejects empty, oversized and non-audio clips', async () => {
      await expect(recordings.add(new Blob([], { type: 'audio/webm' }), 1)).rejects.toThrow(
        'порожній',
      );
      await expect(
        recordings.add(
          new Blob([new Uint8Array(MAX_RECORDING_BYTES + 1)], { type: 'audio/webm' }),
          1,
        ),
      ).rejects.toThrow('завеликий');
      await expect(recordings.add(new Blob(['x'], { type: 'text/html' }), 1)).rejects.toThrow(
        'формат',
      );
      expect(await db.recordings.count()).toBe(0);
    });

    it('rejects short or invalid recordings before saving, and restores the exact minimum', async () => {
      await expect(recordings.add(audio(MIN_RECORDING_BYTES - 1), 50)).rejects.toThrow(
        'закороткий',
      );
      await expect(recordings.add(audio(), 11_000)).rejects.toThrow('Некоректний');
      await expect(
        recordings.add(new Blob([new Uint8Array(1500)], { type: 'audio/webm' }), 10),
      ).rejects.toThrow('Некоректний');
      expect(await db.recordings.count()).toBe(0);
      const id = await recordings.add(audio(MIN_RECORDING_BYTES), 100);
      await talk.create('Дошка', [{ symbolId: 's', label: 'мама', recordingId: id }]);
      await backups.importBackup(await backups.exportBackup(), 'replace');
      expect((await recordings.get(id))?.blob.size).toBe(MIN_RECORDING_BYTES);
    });

    it('offers omission for a short legacy clip instead of writing an unrestorable backup', async () => {
      const { id } = await boardWithRecording();
      await db.recordings.update(id, { blob: audio(900) });
      await expect(backups.exportBackup()).rejects.toBeInstanceOf(RecordingExportError);
      const omitted = await backups.exportBackup({ recordings: 'omit' });
      expect(await backups.inspectBackup(omitted)).toMatchObject({ recordingsOmitted: 1 });
    });

    it('deleting a talk board or a scale removes its recordings only', async () => {
      const { id, board } = await boardWithRecording();
      const other = await recordings.add(audio(1600), 10);
      const scale = await scales.create({ title: 'Шкала', levelCount: 3 });
      const scaleClip = await recordings.add(audio(1700), 10);
      await scales.save({
        ...scale,
        levels: scale.levels.map((level, i) =>
          i === 0 ? { ...level, recordingId: scaleClip } : level,
        ),
      });
      await talk.delete(board.id);
      expect(await recordings.get(id)).toBeUndefined();
      expect(await recordings.get(other)).toBeDefined();
      await scales.delete(scale.id);
      expect(await recordings.get(scaleClip)).toBeUndefined();
    });

    it('keeps recordingId on saved scale levels', async () => {
      const scale = await scales.create({ levelCount: 3 });
      const clip = await recordings.add(audio(), 10);
      const saved = await scales.save({
        ...scale,
        levels: scale.levels.map((level, i) => (i === 1 ? { ...level, recordingId: clip } : level)),
      });
      expect(saved.levels.map((level) => level.recordingId)).toEqual([undefined, clip, undefined]);
    });
  });

  describe('backup', () => {
    it('round-trips recordings with their boards and clears them with all data', async () => {
      const { id, board } = await boardWithRecording();
      const exported = await backups.exportBackup();
      const json: BackupFile = JSON.parse(await exported.text());
      expect(json.recordings).toHaveLength(1);
      expect(json.recordings![0]).toMatchObject({ id, mimeType: 'audio/webm', durationMs: 1234 });
      expect(json.recordings![0].audioBase64).toMatch(/^data:audio\/webm;base64,/);

      await backups.clearAll();
      expect(await db.recordings.count()).toBe(0);
      await backups.importBackup(exported, 'replace');
      const restored = await talk.get(board.id);
      expect(restored?.cells[0]?.recordingId).toBe(id);
      const record = await recordings.get(id);
      expect(record?.mimeType).toBe('audio/webm');
      expect(record!.blob.size).toBe(1500);
    });

    it('does not export recordings that no card or level uses', async () => {
      await recordings.add(audio(), 1);
      const json: BackupFile = JSON.parse(await (await backups.exportBackup()).text());
      expect(json.recordings).toEqual([]);
    });

    it('merge imports the recordings of boards it takes, not of boards it skips', async () => {
      const { id, board } = await boardWithRecording();
      const exported = await backups.exportBackup();
      // Local copy is newer, so the imported board (and its recording) is skipped.
      await db.recordings.clear();
      await db.talkBoards.put({ ...board, cells: [], updatedAt: board.updatedAt + 100 });
      await backups.importBackup(exported, 'merge');
      expect(await db.recordings.count()).toBe(0);
      await db.talkBoards.clear();
      await backups.importBackup(exported, 'merge');
      expect(await recordings.get(id)).toBeDefined();
    });

    it.each([true, false])(
      'merge preserves local audio and remaps both imported owners only for different bytes (identical: %s)',
      async (identical) => {
        const { id, board } = await boardWithRecording();
        const scale = await scales.create();
        const bytes = webmBytes();
        if (!identical) bytes[1499] = 123;
        const incoming = file({
          talkBoards: [{ ...board, id: 'incoming' }],
          scales: [
            {
              ...scale,
              updatedAt: scale.updatedAt + 1,
              levels: scale.levels.map((level) => ({ ...level, recordingId: id })),
            },
          ],
          recordings: [{ ...good, id, audioBase64: 'data:audio/webm;base64,' + toBase64(bytes) }],
        });
        await backups.importBackup(incoming, 'merge');
        const original = await recordings.get(id);
        expect(original?.durationMs).toBe(1234);
        expect(new Uint8Array(await original!.blob.arrayBuffer())).toEqual(webmBytes());
        expect((await talk.get(board.id))?.cells[0]?.recordingId).toBe(id);
        const importedId = (await talk.get('incoming'))!.cells[0]!.recordingId!;
        expect(importedId === id).toBe(identical);
        expect(await db.recordings.count()).toBe(identical ? 1 : 2);
        expect(
          (await scales.get(scale.id))?.levels.every((level) => level.recordingId === importedId),
        ).toBe(true);
        expect(
          new Uint8Array(await (await recordings.get(importedId))!.blob.arrayBuffer()),
        ).toEqual(bytes);
      },
    );

    it('drops references to recordings that are not in the file', async () => {
      const { board } = await boardWithRecording();
      await backups.clearAll();
      await backups.importBackup(file({ talkBoards: [board] }), 'replace');
      expect((await talk.get(board.id))?.cells[0]).toEqual({ symbolId: 's', label: 'мама' });
    });

    it('accepts v4 backups (no recordings) and upgrades them', async () => {
      const old = new Blob([JSON.stringify({ ...empty, schemaVersion: 4, recordings: undefined })]);
      await expect(backups.importBackup(old, 'replace')).resolves.toEqual({ kidHome: 'none' });
    });

    const good = {
      id: 'r1',
      mimeType: 'audio/webm',
      durationMs: 1000,
      createdAt: 1,
      audioBase64: 'data:audio/webm;base64,' + toBase64(webmBytes(1200)),
    };
    it.each([
      ['a non-audio type', { mimeType: 'text/html', audioBase64: 'data:text/html;base64,AAAA' }],
      ['a type that differs from the data URL', { mimeType: 'audio/ogg' }],
      ['data that is not base64', { audioBase64: 'data:audio/webm;base64,@@@@' }],
      ['empty audio', { audioBase64: 'data:audio/webm;base64,' }],
      [
        'audio smaller than 1 KB',
        { audioBase64: 'data:audio/webm;base64,' + toBase64(webmBytes(900)) },
      ],
      [
        'bytes that are not audio of the declared type',
        { audioBase64: 'data:audio/webm;base64,' + toBase64(new Uint8Array(1500).fill(65)) },
      ],
      [
        'an Ogg file declared as WebM',
        {
          audioBase64:
            'data:audio/webm;base64,' +
            toBase64(Uint8Array.from({ length: 1500 }, (_, i) => 'OggS'.charCodeAt(i) || 0)),
        },
      ],
      ['a clip a little over 10 seconds', { durationMs: 10_600 }],
      ['a missing data URL', { audioBase64: undefined }],
      ['an overlong clip', { durationMs: 60_000 }],
      ['a negative duration', { durationMs: -1 }],
      ['no id', { id: '' }],
      [
        'a clip over the size cap',
        {
          audioBase64:
            'data:audio/webm;base64,' + 'A'.repeat(Math.ceil((MAX_RECORDING_BYTES * 4) / 3) + 8),
        },
      ],
    ])('rejects a backup with %s', async (_name, patch) => {
      await expect(
        backups.importBackup(file({ recordings: [{ ...good, ...patch }] as never }), 'replace'),
      ).rejects.toThrow('пошкоджено');
    });

    it('accepts the signatures of every recording format and a 10.5 s clip', async () => {
      const heads: Record<string, number[]> = {
        'audio/ogg': [0x4f, 0x67, 0x67, 0x53],
        'audio/mp4': [0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70],
        'audio/mpeg': [0x49, 0x44, 0x33],
        'audio/wav': [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45],
      };
      for (const [mimeType, head] of Object.entries(heads)) {
        const bytes = new Uint8Array(1500);
        bytes.set(head);
        const clip = {
          ...good,
          mimeType,
          durationMs: 10_500,
          audioBase64: `data:${mimeType};base64,` + toBase64(bytes),
        };
        await expect(
          backups.importBackup(file({ recordings: [clip] }), 'replace'),
        ).resolves.toEqual({ kidHome: 'none' });
      }
    });

    it('refuses a file over the backup limit before reading it', async () => {
      const huge = new Blob(['{}']);
      Object.defineProperty(huge, 'size', { value: MAX_BACKUP_FILE_BYTES + 1 });
      const text = vi.spyOn(huge, 'text');
      await expect(backups.inspectBackup(huge)).rejects.toThrow('завеликий');
      await expect(backups.importBackup(huge, 'merge')).rejects.toThrow('завеликий');
      expect(text).not.toHaveBeenCalled();
    });

    it('rejects duplicate recording ids and accepts a valid one', async () => {
      await expect(
        backups.importBackup(file({ recordings: [good, good] }), 'replace'),
      ).rejects.toThrow('пошкоджено');
      await expect(backups.importBackup(file({ recordings: [good] }), 'replace')).resolves.toEqual({
        kidHome: 'none',
      });
    });

    it('rejects a talk cell or level with a non-string recordingId', async () => {
      const board = await talk.create('Дошка', [{ symbolId: 's', label: 'а' }]);
      const bad = {
        ...board,
        cells: [{ symbolId: 's', label: 'а', recordingId: 5 }, ...board.cells.slice(1)],
      };
      await expect(
        backups.importBackup(file({ talkBoards: [bad as never] }), 'replace'),
      ).rejects.toThrow('пошкоджено');
    });
  });

  describe('lifecycle: no recording is lost to a failed save, none is deleted while shared', () => {
    it('a talk board save that fails validation keeps the old recording', async () => {
      const { id, board } = await boardWithRecording();
      const next = await recordings.add(audio(1700), 10);
      const invalid = {
        ...board,
        title: '   ',
        cells: [{ symbolId: 's', label: 'мама', recordingId: next }],
      };
      await expect(talk.save(invalid as never)).rejects.toThrow();
      expect(await recordings.get(id)).toBeDefined();
      expect(await recordings.get(next)).toBeDefined();
      expect((await talk.get(board.id))?.cells[0]?.recordingId).toBe(id);
    });

    it('a talk board save that conflicts keeps the old recording', async () => {
      const { id, board } = await boardWithRecording();
      await talk.save({ ...board, title: 'Інша вкладка' });
      const stale = { ...board, cells: board.cells.map(() => null) };
      await expect(talk.save(stale)).rejects.toThrow('вже змінено');
      expect(await recordings.get(id)).toBeDefined();
    });

    it('a successful save deletes a replaced, removed or cleared recording in the same step', async () => {
      const { id, board } = await boardWithRecording();
      const next = await recordings.add(audio(1700), 10);
      const replaced = await talk.save({
        ...board,
        cells: [{ symbolId: 's', label: 'мама', recordingId: next }, ...board.cells.slice(1)],
      });
      expect(await recordings.get(id)).toBeUndefined();
      expect(await recordings.get(next)).toBeDefined();
      await talk.save({ ...replaced, cells: replaced.cells.map(() => null) });
      expect(await recordings.get(next)).toBeUndefined();
    });

    it('a scale save that fails validation or conflicts keeps the old recording', async () => {
      const scale = await scales.create({ levelCount: 3 });
      const clip = await recordings.add(audio(), 10);
      const saved = await scales.save({
        ...scale,
        levels: scale.levels.map((level, i) => (i === 0 ? { ...level, recordingId: clip } : level)),
      });
      const without = saved.levels.map((level) => ({ ...level, recordingId: undefined }));
      await expect(scales.save({ ...saved, title: '  ', levels: without })).rejects.toThrow();
      await expect(scales.save({ ...saved, updatedAt: 1, levels: without })).rejects.toThrow(
        'вже змінено',
      );
      expect(await recordings.get(clip)).toBeDefined();
      await scales.save({ ...saved, levels: without });
      expect(await recordings.get(clip)).toBeUndefined();
    });

    it('a scale save keeps recordings the editor still holds (cut-off levels)', async () => {
      const scale = await scales.create({ levelCount: 5 });
      const clip = await recordings.add(audio(), 10);
      const saved = await scales.save({
        ...scale,
        levels: scale.levels.map((level, i) => (i === 4 ? { ...level, recordingId: clip } : level)),
      });
      await scales.save(
        { ...saved, levelCount: 3, levels: saved.levels.slice(0, 3) },
        { keepRecordings: [clip] },
      );
      expect(await recordings.get(clip)).toBeDefined();
      await recordings.deleteUnreferenced([clip]);
      expect(await recordings.get(clip)).toBeUndefined();
    });

    it('drops a spare level recording lost when the last shared board was deleted', async () => {
      const { id, board } = await boardWithRecording();
      const full = await scales.create({ levelCount: 5 });
      full.levels[4].recordingId = id;
      const saved = await scales.save(full);
      const reduced = await scales.save(
        { ...saved, levelCount: 3, levels: saved.levels.slice(0, 3) },
        { keepRecordings: [id] },
      );
      await talk.delete(board.id);
      expect(await recordings.get(id)).toBeUndefined();
      const restored = await scales.save({ ...reduced, levelCount: 5, levels: saved.levels });
      expect(restored.levels[4].recordingId).toBeUndefined();
      expect((await scales.get(full.id))?.levels[4].recordingId).toBeUndefined();
      expect(saved.levels[4].recordingId).toBe(id);
    });

    it('deleting a board keeps a recording another board or scale still uses', async () => {
      const { id, board } = await boardWithRecording();
      const twin = await talk.create('Двійник', [
        { symbolId: 's', label: 'мама', recordingId: id },
      ]);
      const scale = await scales.create({ levelCount: 3 });
      await talk.delete(board.id);
      expect(await recordings.get(id)).toBeDefined();
      await scales.save({
        ...scale,
        levels: scale.levels.map((level, i) => (i === 0 ? { ...level, recordingId: id } : level)),
      });
      await talk.delete(twin.id);
      expect(await recordings.get(id)).toBeDefined();
      await scales.delete(scale.id);
      expect(await recordings.get(id)).toBeUndefined();
    });

    it('deleteUnreferenced never deletes a used recording', async () => {
      const { id } = await boardWithRecording();
      const loose = await recordings.add(audio(), 10);
      await recordings.deleteUnreferenced([id, loose, undefined]);
      expect(await recordings.get(id)).toBeDefined();
      expect(await recordings.get(loose)).toBeUndefined();
    });

    it('merging a newer imported board deletes the recordings the local one no longer needs', async () => {
      const { id, board } = await boardWithRecording();
      const next = await recordings.add(audio(1700), 10);
      const newer = {
        ...board,
        title: 'Новіша',
        updatedAt: board.updatedAt + 100,
        cells: [{ symbolId: 's', label: 'мама', recordingId: next }, ...board.cells.slice(1)],
      };
      const record = await recordings.get(next);
      const incoming = file({
        talkBoards: [newer],
        recordings: [
          {
            id: next,
            mimeType: 'audio/webm',
            durationMs: 10,
            createdAt: record!.createdAt,
            audioBase64: 'data:audio/webm;base64,' + toBase64(webmBytes(1700)),
          },
        ],
      });
      await db.recordings.delete(next);
      await backups.importBackup(incoming, 'merge');
      expect(await recordings.get(id)).toBeUndefined();
      expect(await recordings.get(next)).toBeDefined();
      expect((await talk.get(board.id))?.cells[0]?.recordingId).toBe(next);
    });

    it('deleting a library symbol leaves the cells their words and recordings', async () => {
      const library = TestBed.inject(SymbolLibraryService);
      const shared = await recordings.add(audio(), 10);
      const solo = await recordings.add(audio(1600), 10);
      const a = await talk.create('А', [{ symbolId: 'gone', label: 'а', recordingId: solo }]);
      const b = await talk.create('Б', [
        { symbolId: 'gone', label: 'б', recordingId: shared },
        { symbolId: 'kept', label: 'в', recordingId: shared },
      ]);
      await library.deleteSafely('gone', { confirmedTalkBoardIds: [a.id, b.id] });
      expect(await recordings.get(solo)).toBeDefined();
      expect(await recordings.get(shared)).toBeDefined();
      expect(await talk.get(a.id)).toEqual(a);
      expect(await talk.get(b.id)).toEqual(b);
    });

    it('replacing everything on import leaves only the imported recordings', async () => {
      const { id } = await boardWithRecording();
      await backups.importBackup(file({}), 'replace');
      expect(await recordings.get(id)).toBeUndefined();
    });
  });

  describe('backup export never drops recordings silently', () => {
    it('reports how many recordings and bytes would be exported', async () => {
      await boardWithRecording();
      await recordings.add(audio(), 1);
      expect(await backups.recordingExportInfo()).toEqual({ count: 1, bytes: 1500, fits: true });
    });

    it('refuses when they do not all fit, and exports without them only on request', async () => {
      const { board } = await boardWithRecording();
      const second = await recordings.add(audio(1600), 10);
      await talk.save({
        ...board,
        cells: [
          board.cells[0],
          { symbolId: 's', label: 'тато', recordingId: second },
          ...board.cells.slice(2),
        ],
      });
      backups.recordingLimits.bytes = 2000;
      const info = await backups.recordingExportInfo();
      expect(info).toEqual({ count: 2, bytes: 3100, fits: false });
      await expect(backups.exportBackup()).rejects.toBeInstanceOf(RecordingsTooLargeError);
      await expect(backups.exportBackup()).rejects.toThrow('2');

      const omitted: BackupFile = JSON.parse(
        await (await backups.exportBackup({ recordings: 'omit' })).text(),
      );
      expect(omitted.recordings).toEqual([]);
      expect(omitted.recordingsIncluded).toBe(false);
      expect(omitted.recordingsOmitted).toBe(2);
      expect(omitted.talkBoards[0].cells.some((cell) => cell?.recordingId)).toBe(false);
      expect(await db.recordings.count()).toBe(2);

      // Restoring such a file says how many recordings were left out.
      expect(
        await backups.inspectBackup(await backups.exportBackup({ recordings: 'omit' })),
      ).toMatchObject({ recordings: 0, recordingsOmitted: 2 });
    });

    describe('a recording that can no longer be read', () => {
      const gone = (clip: RecordingRecord) => ({
        ...clip,
        blob: Object.assign(new Blob([clip.blob], { type: clip.blob.type }), {
          arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotFoundError')),
        }),
      });

      it('is left out and reported, and a merge keeps the clip where one still is', async () => {
        const { board, id } = await boardWithRecording();
        const second = await recordings.add(audio(1600), 10);
        const saved = await talk.save({
          ...board,
          cells: [
            board.cells[0],
            { symbolId: 's', label: 'тато', recordingId: second },
            ...board.cells.slice(2),
          ],
        });
        const clips = await db.recordings.toArray();
        const real = db.recordings.orderBy('createdAt').reverse();
        vi.spyOn(real, 'toArray').mockResolvedValueOnce(
          clips.map((clip) => (clip.id === id ? gone(clip) : clip)),
        );
        vi.spyOn(db.recordings, 'orderBy').mockReturnValue({ reverse: () => real } as never);
        const onUnreadable = vi.fn();
        const backup = await backups.exportBackup({ onUnreadable });
        vi.restoreAllMocks();
        expect(onUnreadable.mock.calls).toEqual([[{ photos: [], recordings: 1 }]]);
        expect(await backups.inspectBackup(backup)).toMatchObject({
          recordings: 1,
          recordingsOmitted: 1,
        });

        // Another device has an older version of the board and both clips.
        await db.talkBoards.put({ ...saved, updatedAt: 1 });
        await backups.importBackup(backup, 'merge');
        const merged = await talk.get(saved.id);
        expect(merged?.cells.slice(0, 2).map((cell) => cell?.recordingId)).toEqual([id, second]);
        expect(await db.recordings.count()).toBe(2);
      });

      it('does not stop a merge, which restores it from the file', async () => {
        const { board, id } = await boardWithRecording();
        const backup = await backups.exportBackup();
        const stored = (await recordings.get(id))!;
        await db.talkBoards.put({ ...board, updatedAt: 1 });
        vi.spyOn(db.recordings, 'bulkGet').mockResolvedValueOnce([gone(stored)]);
        const write = vi.spyOn(db.recordings, 'bulkPut');
        await backups.importBackup(backup, 'merge');
        expect(write.mock.calls[0][0]).toMatchObject([{ id }]);
        vi.restoreAllMocks();
        expect((await talk.get(board.id))?.cells[0]?.recordingId).toBe(id);
        expect((await recordings.get(id))?.blob.size).toBe(stored.blob.size);
      });
    });

    it('a complete export says the recordings are included', async () => {
      await boardWithRecording();
      const json: BackupFile = JSON.parse(await (await backups.exportBackup()).text());
      expect(json.recordingsIncluded).toBe(true);
      expect(json.recordingsOmitted).toBeUndefined();
      expect(await backups.inspectBackup(await backups.exportBackup())).toMatchObject({
        recordings: 1,
        recordingsOmitted: 0,
        kidTiles: 0,
        kidSets: 0,
      });
    });
  });
});
