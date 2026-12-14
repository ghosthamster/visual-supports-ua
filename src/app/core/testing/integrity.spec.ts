import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import { BoardRepository } from '../services/board-repository';
import { ScaleRepository } from '../services/scale-repository';
import { setupTestDb } from '../services/test-db';
import { assertIntegrity, findIntegrityViolations } from './integrity';

describe('integrity check', () => {
  let db: AppDb;
  beforeEach(() => {
    db = setupTestDb();
  });
  afterEach(async () => {
    await db.delete();
  });

  it('passes on an empty database and on freshly created boards', async () => {
    await assertIntegrity(db);
    const boards = TestBed.inject(BoardRepository);
    await boards.create('token');
    await boards.create('week');
    await assertIntegrity(db);
  });

  it('reports dangling symbol, profile and token-shape ids and orphan recordings', async () => {
    const boards = TestBed.inject(BoardRepository);
    const board = await boards.create('token');
    await db.boards.put({
      ...board,
      items: [{ symbolId: 'gone', done: false }, ...board.items.slice(1)],
      style: { ...board.style, tokenShape: 'gone-token' },
      childProfileId: 'gone-profile',
    });
    await db.recordings.add({
      id: 'lonely',
      blob: new Blob(['x']),
      mimeType: 'audio/webm',
      durationMs: 1000,
      createdAt: 1,
    });
    const violations = await findIntegrityViolations(db);
    expect(violations).toEqual(
      expect.arrayContaining([
        expect.stringContaining('missing symbol gone'),
        expect.stringContaining('tokenShape: missing symbol gone-token'),
        expect.stringContaining('missing child profile gone-profile'),
        expect.stringContaining('recording lonely: orphan'),
      ]),
    );
    expect(await findIntegrityViolations(db, { allowOrphanRecordings: true })).not.toEqual(
      expect.arrayContaining([expect.stringContaining('orphan')]),
    );
    await expect(assertIntegrity(db)).rejects.toThrow('Database integrity violated');
  });

  it('tolerates a talk cell whose picture is missing (it keeps its label) but not other owners', async () => {
    await db.talkBoards.put({
      id: 'talk',
      title: 'Дошка',
      size: '2×2',
      cells: [{ symbolId: 'gone', label: 'слово' }, null, null, null],
      sound: true,
      sentence: false,
      createdAt: 1,
      updatedAt: 1,
    });
    await assertIntegrity(db);

    // A board that no longer validates, a dangling picture elsewhere: still reported.
    const scale = await TestBed.inject(ScaleRepository).create({ levelCount: 3 });
    await db.scales.put({
      ...scale,
      levels: scale.levels.map((level, i) => (i ? level : { ...level, symbolId: 'gone' })),
    });
    expect(await findIntegrityViolations(db)).toEqual([
      expect.stringContaining('scale ' + scale.id + ' level 0: missing symbol gone'),
    ]);
    await db.talkBoards.put({
      id: 'talk',
      title: '',
      size: '2×2',
      cells: [{ symbolId: 'gone', label: 'слово' }, null, null, null],
      sound: true,
      sentence: false,
      createdAt: 1,
      updatedAt: 1,
    });
    expect(await findIntegrityViolations(db)).toEqual(
      expect.arrayContaining([expect.stringContaining('talk board talk: fails validTalkBoard')]),
    );
  });
});
