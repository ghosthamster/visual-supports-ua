import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import { BACKUP_SCHEMA_VERSION, type BackupFile } from '../models';
import { MAX_RECORDING_BYTES } from '../recording';
import { BackupService } from './backup.service';
import { RecordingRepository } from './recording-repository';
import { ScaleRepository } from './scale-repository';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';

describe('teacher recordings', () => {
  let db: AppDb;
  let backups: BackupService;
  let recordings: RecordingRepository;
  let talk: TalkBoardRepository;
  let scales: ScaleRepository;
  const empty: BackupFile = {
    app: 'visual-supports-ua',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: '2026-12-12T00:00:00.000Z',
    symbols: [],
    boards: [],
    stories: [],
    talkBoards: [],
    scales: [],
    childProfiles: [],
    recordings: [],
  };
  const audio = (text = 'голос') => new Blob([text], { type: 'audio/webm;codecs=opus' });
  const file = (patch: Partial<BackupFile>) =>
    new Blob([JSON.stringify({ ...empty, ...patch })], { type: 'application/json' });

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    db = setupTestDb();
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

    it('deleting a talk board or a scale removes its recordings only', async () => {
      const { id, board } = await boardWithRecording();
      const other = await recordings.add(audio('інший'), 10);
      const scale = await scales.create({ title: 'Шкала', levelCount: 3 });
      const scaleClip = await recordings.add(audio('рівень'), 10);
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
      expect(await record!.blob.text()).toBe('голос');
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

    it('drops references to recordings that are not in the file', async () => {
      const { board } = await boardWithRecording();
      await backups.clearAll();
      await backups.importBackup(file({ talkBoards: [board] }), 'replace');
      expect((await talk.get(board.id))?.cells[0]).toEqual({ symbolId: 's', label: 'мама' });
    });

    it('accepts v4 backups (no recordings) and upgrades them', async () => {
      const old = new Blob([JSON.stringify({ ...empty, schemaVersion: 4, recordings: undefined })]);
      await expect(backups.importBackup(old, 'replace')).resolves.toBeUndefined();
    });

    const good = {
      id: 'r1',
      mimeType: 'audio/webm',
      durationMs: 1000,
      createdAt: 1,
      audioBase64: 'data:audio/webm;base64,AAAA',
    };
    it.each([
      ['a non-audio type', { mimeType: 'text/html', audioBase64: 'data:text/html;base64,AAAA' }],
      ['a type that differs from the data URL', { mimeType: 'audio/ogg' }],
      ['data that is not base64', { audioBase64: 'data:audio/webm;base64,@@@@' }],
      ['empty audio', { audioBase64: 'data:audio/webm;base64,' }],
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

    it('rejects duplicate recording ids and accepts a valid one', async () => {
      await expect(
        backups.importBackup(file({ recordings: [good, good] }), 'replace'),
      ).rejects.toThrow('пошкоджено');
      await expect(
        backups.importBackup(file({ recordings: [good] }), 'replace'),
      ).resolves.toBeUndefined();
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
});
