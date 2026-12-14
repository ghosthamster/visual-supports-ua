import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import type { BackupFile } from '../models';
import { ORPHAN_RECORDING_GRACE_MS } from './recording-cleanup';
import { resizeCells, type TalkBoard, type TalkCell } from '../talk-board';
import { defaultScaleLevels } from '../scale';
import { assertIntegrity } from '../testing/integrity';
import { audioBlob, PHOTO_ID, photoRecord, PICTOGRAM_ID, pictogramRecord } from '../testing/seed';
import { BackupService } from './backup.service';
import { newId } from './record-utils';
import { RecordingRepository } from './recording-repository';
import { ScaleRepository } from './scale-repository';
import { StoryRepository } from './story-repository';
import { setupTestDb } from './test-db';

/**
 * Merging a file exported without recordings: the file says nothing about the teacher's clips, so
 * a newer row from it must keep the local clip of every item that still says the same words, no
 * matter where the item sits in the file (a reordered page, a resized board). No clip is ever
 * deleted straight away because of such a file: one whose words changed is left for the start-up
 * sweep.
 */
describe('merge of a recordings-omitted file keeps clips by content', () => {
  const SECOND_ID = 'arasaac:2';
  let db: AppDb;
  let backups: BackupService;
  let recordings: RecordingRepository;
  let stories: StoryRepository;
  let scales: ScaleRepository;

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    recordings = TestBed.inject(RecordingRepository);
    stories = TestBed.inject(StoryRepository);
    scales = TestBed.inject(ScaleRepository);
    await db.symbols.bulkPut([
      pictogramRecord(),
      { ...pictogramRecord(), id: SECOND_ID, sourceId: '2' },
    ]);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await db.delete();
  });

  const clip = (tweak: number) => recordings.add(audioBlob(1500, tweak), 1000);
  const asBlob = (file: unknown) => new Blob([JSON.stringify(file)], { type: 'application/json' });

  async function newerFile(): Promise<BackupFile> {
    const file: BackupFile = JSON.parse(
      await (await backups.exportBackup({ recordings: 'omit' })).text(),
    );
    expect(file.recordingsIncluded).toBe(false);
    for (const kind of ['stories', 'talkBoards', 'scales'] as const) {
      for (const row of file[kind]) row.updatedAt += 1000;
    }
    return file;
  }

  async function addStory(pages: { text: string; recordingId?: string }[]) {
    return stories.create({}, (draft) => ({
      ...draft,
      title: 'Історія',
      pages: pages.map((page) => ({ symbolIds: [], ...page })),
    }));
  }

  async function addTalk(
    size: TalkBoard['size'],
    cells: (TalkCell | null)[],
    count = cells.length,
  ): Promise<TalkBoard> {
    const board: TalkBoard = {
      id: newId(),
      title: 'Дошка',
      size,
      cells: Array.from({ length: count }, (_, i) => cells[i] ?? null),
      sound: true,
      sentence: false,
      createdAt: 1,
      updatedAt: 1,
    };
    await db.talkBoards.put(board);
    return board;
  }

  const pageClips = async () =>
    (await db.stories.toArray())[0].pages.map((page) => [page.text, page.recordingId]);
  const cellClips = async () =>
    (await db.talkBoards.toArray())[0].cells.map((cell) => cell && [cell.label, cell.recordingId]);

  it('story pages reordered in the file keep the clip of each page', async () => {
    const [a, b, c] = [await clip(1), await clip(2), await clip(3)];
    await addStory([
      { text: 'Перша', recordingId: a },
      { text: 'Друга', recordingId: b },
      { text: 'Третя', recordingId: c },
    ]);
    const file = await newerFile();
    file.stories[0].pages = [2, 0, 1].map((i) => file.stories[0].pages[i]);

    await backups.importBackup(asBlob(file), 'merge');

    expect(await pageClips()).toEqual([
      ['Третя', c],
      ['Перша', a],
      ['Друга', b],
    ]);
    expect(await db.recordings.count()).toBe(3);
    await assertIntegrity(db);
  });

  it('a talk board resized from 2×2 to 2×3 keeps every clip', async () => {
    const [a, b, c, d] = [await clip(1), await clip(2), await clip(3), await clip(4)];
    const local = await addTalk('2×2', [
      { symbolId: PICTOGRAM_ID, label: 'один', recordingId: a },
      { symbolId: PICTOGRAM_ID, label: 'два', recordingId: b },
      { symbolId: PICTOGRAM_ID, label: 'три', recordingId: c },
      { symbolId: PICTOGRAM_ID, label: 'чотири', recordingId: d },
    ]);
    const file = await newerFile();
    const resized = file.talkBoards[0];
    resized.size = '2×3';
    resized.cells = resizeCells(
      { ...local, cells: local.cells.map((cell) => cell && { ...cell, recordingId: undefined }) },
      '2×3',
    );

    await backups.importBackup(asBlob(file), 'merge');

    const board = (await db.talkBoards.toArray())[0];
    expect(board.size).toBe('2×3');
    expect(board.cells.length).toBe(6);
    expect(await cellClips()).toEqual([
      ['один', a],
      ['два', b],
      null,
      ['три', c],
      ['чотири', d],
      null,
    ]);
    expect(await db.recordings.count()).toBe(4);
    await assertIntegrity(db);
  });

  it('two cells with the same label and different pictures, swapped, keep their own clips', async () => {
    const [a, b] = [await clip(1), await clip(2)];
    await addTalk('2×2', [
      { symbolId: PICTOGRAM_ID, label: 'ще', recordingId: a },
      { symbolId: SECOND_ID, label: 'ще', recordingId: b },
    ]);
    const file = await newerFile();
    const [first, second] = file.talkBoards[0].cells;
    file.talkBoards[0].cells = [second, first, null, null];

    await backups.importBackup(asBlob(file), 'merge');

    const cells = (await db.talkBoards.toArray())[0].cells;
    expect(cells[0]).toMatchObject({ symbolId: SECOND_ID, recordingId: b });
    expect(cells[1]).toMatchObject({ symbolId: PICTOGRAM_ID, recordingId: a });
    await assertIntegrity(db);
  });

  it('matches a talk cell against the resolved photo id after a collision', async () => {
    const localClip = await clip(1);
    const importedClip = await clip(2);
    await db.symbols.put(photoRecord());
    const board = await addTalk('2×2', [
      { symbolId: PHOTO_ID, label: 'фото', recordingId: localClip },
      null,
      null,
      null,
    ]);
    const file = await newerFile();
    const idFromPreviousImport = PHOTO_ID + '-2';
    await db.symbols.bulkPut([
      photoRecord(8),
      { ...photoRecord(), id: idFromPreviousImport },
    ]);
    board.cells[1] = {
      symbolId: idFromPreviousImport,
      label: 'фото',
      recordingId: importedClip,
    };
    await db.talkBoards.put(board);

    await backups.importBackup(asBlob(file), 'merge');

    expect((await db.talkBoards.get(board.id))?.cells[0]).toMatchObject({
      symbolId: idFromPreviousImport,
      recordingId: importedClip,
    });
    expect(await recordings.get(localClip)).toBeDefined();
  });

  it('story pages with identical text are swapped without losing or sharing a clip', async () => {
    const [a, b] = [await clip(1), await clip(2)];
    await addStory([
      { text: 'Так само', recordingId: a },
      { text: 'Так само', recordingId: b },
    ]);
    const file = await newerFile();
    file.stories[0].pages.reverse();

    await backups.importBackup(asBlob(file), 'merge');

    const used = (await db.stories.toArray())[0].pages.map((page) => page.recordingId);
    // Equal words cannot be told apart, so the clips are handed out in order: each exactly once.
    expect(used).toEqual([a, b]);
    expect(await db.recordings.count()).toBe(2);
    await assertIntegrity(db);
  });

  it('a clip is given to one item only, even when several items say the same words', async () => {
    const a = await clip(1);
    await addStory([{ text: 'Одне', recordingId: a }]);
    const file = await newerFile();
    file.stories[0].pages = [0, 1, 2].map(() => ({ ...file.stories[0].pages[0] }));

    await backups.importBackup(asBlob(file), 'merge');

    const used = (await db.stories.toArray())[0].pages.map((page) => page.recordingId);
    expect(used).toEqual([a, undefined, undefined]);
    await assertIntegrity(db);
  });

  it('keeps a shared clip when only its second content key survives the merge', async () => {
    const shared = await clip(1);
    await addStory([
      { text: 'Перша', recordingId: shared },
      { text: 'Друга', recordingId: shared },
    ]);
    const file = await newerFile();
    file.stories[0].pages.shift();

    await backups.importBackup(asBlob(file), 'merge');

    expect(await pageClips()).toEqual([['Друга', shared]]);
    await assertIntegrity(db);
  });

  it('scale levels reordered in the file keep the clip of the level with the same words', async () => {
    const [a, b, c] = [await clip(1), await clip(2), await clip(3)];
    const labels = ['Тихо', 'Голосно', 'Дуже голосно'];
    await scales.create({
      levelCount: 3,
      levels: defaultScaleLevels(3).map((level, i) => ({
        ...level,
        label: labels[i],
        strategy: 'Вдих ' + i,
        recordingId: [a, b, c][i],
      })),
    });
    const file = await newerFile();
    // The words move; the level numbers stay 1..3 in order, as the model requires.
    file.scales[0].levels = [2, 0, 1].map((from, to) => ({
      ...file.scales[0].levels[from],
      number: to + 1,
    }));

    await backups.importBackup(asBlob(file), 'merge');

    const levels = (await db.scales.toArray())[0].levels;
    expect(levels.map((level) => [level.label, level.recordingId])).toEqual([
      ['Дуже голосно', c],
      ['Тихо', a],
      ['Голосно', b],
    ]);
    await assertIntegrity(db);
  });

  it('a clip whose words changed is not kept, and is not deleted straight away either', async () => {
    const [a, b] = [await clip(1), await clip(2)];
    await addStory([
      { text: 'Перша', recordingId: a },
      { text: 'Друга', recordingId: b },
    ]);
    const file = await newerFile();
    file.stories[0].pages[0].text = 'Зовсім інший текст';
    // The second page is gone from the file altogether.
    file.stories[0].pages.pop();

    await backups.importBackup(asBlob(file), 'merge');

    expect(await pageClips()).toEqual([['Зовсім інший текст', undefined]]);
    // Both clips stay stored: a recordings-omitted file never deletes one on the spot.
    expect(await db.recordings.count()).toBe(2);
    await assertIntegrity(db, { allowOrphanRecordings: true });
    // The start-up sweep removes them once they are old.
    expect(await recordings.sweepOrphans(Date.now() + ORPHAN_RECORDING_GRACE_MS + 1000)).toEqual(
      expect.arrayContaining([a, b]),
    );
    expect(await db.recordings.count()).toBe(0);
    await assertIntegrity(db);
  });
});
