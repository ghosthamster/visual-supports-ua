import { TestBed } from '@angular/core/testing';
import Dexie from 'dexie';
import type { AppDb } from '../db';
import { SymbolLibraryService } from './symbol-library.service';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';

describe('TalkBoardRepository', () => {
  let db: AppDb;
  let repo: TalkBoardRepository;
  beforeEach(() => {
    db = setupTestDb();
    repo = TestBed.inject(TalkBoardRepository);
  });
  afterEach(() => db.delete());

  it.each([1, 2])('upgrades a v%i database without losing existing records', async (version) => {
    const old = new Dexie(db.name);
    old.version(1).stores({
      symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
      boards: 'id, type, updatedAt, childProfileId',
      childProfiles: 'id',
      settings: 'id',
    });
    const story = { id: 'story', pages: [{ text: 'Привіт', symbolIds: ['photo'] }] };
    if (version === 2) {
      old.version(2).stores({ stories: 'id, updatedAt, childProfileId' });
      await old.table('stories').add(story);
    }
    for (const name of ['boards', 'symbols', 'childProfiles', 'settings']) {
      await old.table(name).add({ id: name, title: 'Збережено' });
    }
    old.close();
    const board = await repo.create();
    expect(db.verno).toBe(7);
    for (const name of ['boards', 'symbols', 'childProfiles', 'settings']) {
      expect(await db.table(name).toArray()).toEqual([{ id: name, title: 'Збережено' }]);
    }
    expect(await db.stories.toArray()).toEqual(version === 2 ? [story] : []);
    expect(await repo.get(board.id)).toEqual(board);
  });

  it('upgrades a v4 database: keeps talk boards and scales and adds the recordings table', async () => {
    const old = new Dexie(db.name);
    old.version(1).stores({
      symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
      boards: 'id, type, updatedAt, childProfileId',
      childProfiles: 'id',
      settings: 'id',
    });
    old.version(2).stores({ stories: 'id, updatedAt, childProfileId' });
    old.version(3).stores({ talkBoards: 'id, updatedAt' });
    old.version(4).stores({ scales: 'id, updatedAt' });
    await old.table('talkBoards').add({ id: 'talk', title: 'Стара дошка', updatedAt: 1 });
    await old.table('scales').add({ id: 'scale', title: 'Стара шкала', updatedAt: 1 });
    old.close();
    await db.open();
    expect(db.verno).toBe(7);
    expect(await db.talkBoards.toArray()).toEqual([
      { id: 'talk', title: 'Стара дошка', updatedAt: 1 },
    ]);
    expect(await db.scales.toArray()).toEqual([
      { id: 'scale', title: 'Стара шкала', updatedAt: 1 },
    ]);
    expect(await db.recordings.count()).toBe(0);
    const blob = new Blob(['x'], { type: 'audio/webm' });
    await db.recordings.add({ id: 'r', blob, mimeType: 'audio/webm', durationMs: 1, createdAt: 1 });
    expect(await db.recordings.count()).toBe(1);
  });

  it.each([
    [12, '3×4', 12],
    [13, '4×4', 16],
    [17, '4×6', 24],
    [24, '4×6', 24],
  ] as const)('shows all %i starter cells on a %s grid', async (count, size, capacity) => {
    const cells = Array.from({ length: count }, (_, i) => ({
      symbolId: String(i),
      label: String(i),
    }));
    const board = await repo.create('Тема', cells);
    expect(board.size).toBe(size);
    expect(board.cells).toEqual([...cells, ...Array(capacity - count).fill(null)]);
    expect(await repo.get(board.id)).toEqual(board);
  });

  it('saves edits and rejects stale saves, including after deletion', async () => {
    const board = await repo.create();
    expect(board.cells).toEqual(Array(12).fill(null));
    const saved = await repo.save({ ...board, title: ' Обід ' });
    expect(saved.title).toBe('Обід');
    expect(saved.updatedAt).toBeGreaterThan(board.updatedAt);
    await expect(repo.save(board)).rejects.toThrow('змінено');
    expect(await repo.get(board.id)).toEqual(saved);
    await repo.delete(board.id);
    await expect(repo.save(saved)).rejects.toThrow('видалено');
    expect(await repo.get(board.id)).toBeUndefined();
  });

  it('preserves local symbol edits and guards deletion of hidden symbols', async () => {
    const record = {
      id: 'arasaac:123',
      source: 'arasaac' as const,
      sourceId: '123',
      keywords: [],
      attribution: '',
      labelUk: 'пити',
    };
    await db.symbols.add({ ...record, labelUk: 'Напій', favourite: true });
    const board = await repo.create(
      'Їдальня',
      [null, null, null, null, { symbolId: record.id, label: 'пити' }],
      [record],
    );
    expect((await repo.pictures(board)).get(record.id)).toMatchObject({
      labelUk: 'Напій',
      favourite: true,
    });
    await repo.save({ ...board, size: '2×2' });
    const library = TestBed.inject(SymbolLibraryService);
    expect((await library.findUsage(record.id)).talkBoardIds).toEqual([board.id]);
    await library.deleteSafely(record.id, { confirmedTalkBoardIds: [board.id] });
    expect((await repo.get(board.id))?.cells[4]).toBeNull();
  });
});
