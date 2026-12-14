import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import { ORPHAN_RECORDING_GRACE_MS, sweepOrphanRecordings } from './recording-cleanup';
import { RecordingRepository } from './recording-repository';
import { audioBlob } from '../testing/seed';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';

describe('start-up sweep of orphan recordings', () => {
  let db: AppDb;
  let recordings: RecordingRepository;

  beforeEach(() => {
    db = setupTestDb();
    recordings = TestBed.inject(RecordingRepository);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await db.delete();
  });

  const later = () => Date.now() + ORPHAN_RECORDING_GRACE_MS + 1000;

  it('deletes old unreferenced clips, keeps young ones and used ones', async () => {
    const used = await recordings.add(audioBlob(1500, 1), 1000);
    await db.symbols.put({
      id: 'arasaac:1',
      source: 'arasaac',
      sourceId: '1',
      labelUk: 'м’яч',
      keywords: [],
      attribution: '',
    });
    await TestBed.inject(TalkBoardRepository).create('Дошка', [
      { symbolId: 'arasaac:1', label: 'м’яч', recordingId: used },
    ]);
    const orphan = await recordings.add(audioBlob(1500, 2), 1000);
    const young = await recordings.add(audioBlob(1500, 3), 1000);
    // Make the orphan old and leave the other one as it is.
    await db.recordings.update(orphan, { createdAt: Date.now() - ORPHAN_RECORDING_GRACE_MS - 5 });
    await db.recordings.update(used, { createdAt: Date.now() - 3 * ORPHAN_RECORDING_GRACE_MS });

    expect(await sweepOrphanRecordings(db)).toEqual([orphan]);
    expect((await db.recordings.toArray()).map((clip) => clip.id).sort()).toEqual(
      [used, young].sort(),
    );
    // Nothing is left to sweep until the young clip grows old as well.
    expect(await sweepOrphanRecordings(db)).toEqual([]);
    expect(await sweepOrphanRecordings(db, later())).toEqual([young]);
  });

  it('does nothing on an empty database', async () => {
    expect(await recordings.sweepOrphans(later())).toEqual([]);
  });

  it('runs once, after the delay, and swallows errors', async () => {
    vi.useFakeTimers();
    const sweep = vi.spyOn(recordings, 'sweepOrphans').mockRejectedValue(new Error('db closed'));
    recordings.sweepOrphansSoon(1000);
    expect(sweep).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sweep).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sweep).toHaveBeenCalledOnce();
  });
});
