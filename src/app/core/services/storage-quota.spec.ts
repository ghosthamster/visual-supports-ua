import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import { STORAGE_FULL_MESSAGE, STORAGE_UNAVAILABLE_MESSAGE } from '../storage-errors';
import { PHOTO_CROP, PhotoService } from './photo.service';
import { RecordingRepository } from './recording-repository';
import { setupTestDb } from './test-db';

/** What Dexie throws when the disk is full: its own error, the DOM error on `inner`. */
const quotaError = () =>
  Object.assign(new Error('QuotaExceededError: disk full'), {
    name: 'AbortError',
    inner: new DOMException('full', 'QuotaExceededError'),
  });

describe('a full or closed database', () => {
  let db: AppDb;
  beforeEach(() => {
    db = setupTestDb();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  const webm = () => {
    const bytes = new Uint8Array(1500);
    bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
    return new Blob([bytes], { type: 'audio/webm' });
  };

  describe('photos', () => {
    beforeEach(() => {
      TestBed.overrideProvider(PHOTO_CROP, { useValue: async () => new Blob(['x']) });
    });

    it('tells the teacher to free some space when a photo does not fit', async () => {
      vi.spyOn(db.symbols, 'add').mockRejectedValue(quotaError());
      await expect(TestBed.inject(PhotoService).add(new File([], 'a.jpg'), 'дім')).rejects.toThrow(
        STORAGE_FULL_MESSAGE,
      );
    });

    it('explains a closed database', async () => {
      const closed = Object.assign(new Error('DatabaseClosedError'), {
        name: 'DatabaseClosedError',
      });
      vi.spyOn(db.symbols, 'add').mockRejectedValue(closed);
      await expect(TestBed.inject(PhotoService).add(new File([], 'a.jpg'), 'дім')).rejects.toThrow(
        STORAGE_UNAVAILABLE_MESSAGE,
      );
    });

    it('keeps the original error as the cause, and other errors unchanged', async () => {
      const failure = quotaError();
      vi.spyOn(db.symbols, 'add').mockRejectedValueOnce(failure);
      const error = await TestBed.inject(PhotoService)
        .add(new File([], 'a.jpg'), 'дім')
        .catch((e) => e);
      expect(error.cause).toBe(failure);
      const other = new Error('boom');
      vi.spyOn(db.symbols, 'add').mockRejectedValueOnce(other);
      await expect(TestBed.inject(PhotoService).add(new File([], 'a.jpg'), 'дім')).rejects.toBe(
        other,
      );
    });
  });

  describe('recordings', () => {
    it('tells the teacher to free some space when a recording does not fit', async () => {
      vi.spyOn(db.recordings, 'add').mockRejectedValue(quotaError());
      await expect(TestBed.inject(RecordingRepository).add(webm(), 1000)).rejects.toThrow(
        STORAGE_FULL_MESSAGE,
      );
    });

    it('does not touch the database when the recording is only staged in memory', async () => {
      const add = vi.spyOn(db.recordings, 'add').mockRejectedValue(quotaError());
      const drafts = new Map();
      await TestBed.inject(RecordingRepository).add(webm(), 1000, drafts);
      expect(drafts.size).toBe(1);
      expect(add).not.toHaveBeenCalled();
    });
  });
});
