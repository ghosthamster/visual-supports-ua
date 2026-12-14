import { TestBed } from '@angular/core/testing';
import { setupTestDb } from './test-db';
import type { AppDb } from '../db';
import type { Board } from '../models';
import {
  BoardConflictError,
  BoardDeletedError,
  BoardRepository,
  boardUsesSymbol,
  clearBoardSymbol,
  resizeTokens,
} from './board-repository';
import { SettingsService } from './settings.service';

describe('BoardRepository', () => {
  let db: AppDb;
  let repo: BoardRepository;
  beforeEach(() => {
    db = setupTestDb();
    repo = TestBed.inject(BoardRepository);
  });
  afterEach(async () => {
    await db.delete();
  });

  /** Saving a board drops pictures that are not in the library, so tests add them first. */
  async function addSymbols(...ids: string[]) {
    await db.symbols.bulkPut(
      ids.map((id) => ({
        id,
        source: 'arasaac' as const,
        sourceId: id,
        labelUk: id,
        keywords: [],
        attribution: '',
      })),
    );
  }

  it('persists template defaults with independent slots and current settings', async () => {
    const settings = TestBed.inject(SettingsService);
    await settings.save({ ...(await settings.load()), fontFamily: 'Andika', letterCase: 'lower' });
    const first = await repo.create('firstThen');
    expect(first.items).toEqual([
      { symbolId: null, done: false, heading: 'Спочатку', color: '#dc2626' },
      { symbolId: null, done: false, heading: 'Потім', color: '#16a34a' },
    ]);
    expect(first.style).toMatchObject({ fontFamily: 'Andika', letterCase: 'lower' });
    const schedule = await repo.create('schedule');
    expect(schedule.items).toHaveLength(5);
    expect(schedule.style.orientation).toBe('vertical');
    schedule.items[0].done = true;
    expect(schedule.items[1].done).toBe(false);
    expect(await repo.create('token')).toMatchObject({
      style: { tokenCount: 5, tokenShape: 'star' },
      reward: { symbolId: null, done: false },
    });
    const choice = await repo.create('choice');
    expect(choice.header).toBe('Я хочу...');
    expect(choice.items).toHaveLength(3);
    expect(await repo.get(choice.id)).toEqual(choice);
    expect(await repo.list()).toHaveLength(4);
  });

  it('resets only the chosen day, rejecting stale taps after a change of day boundaries', async () => {
    await addSymbols('s');
    const created = await repo.create('week');
    expect(created.days).toEqual(Array(5).fill({ count: 0 }));
    created.items = Array.from({ length: 2 }, () => ({ symbolId: 's', done: true }));
    await expect(repo.save(created)).rejects.toThrow();
    created.days![0].count = created.days![1].count = 1;
    const shown = await repo.save(created);
    const reset = await repo.resetDone(shown, 1);
    expect(reset.items.map((item) => item.done)).toEqual([true, false]);
    reset.days![0].count = 2;
    reset.days![1].count = 0;
    await repo.save(reset);
    await expect(repo.setDone(shown, 1, true)).rejects.toBeInstanceOf(BoardConflictError);
  });

  it('combines typography settings and the selected profile only for new boards', async () => {
    const settings = TestBed.inject(SettingsService);
    await settings.save({
      ...(await settings.load()),
      fontFamily: 'Andika',
      letterCase: 'upper',
      labelPosition: 'above',
    });
    await db.childProfiles.add({
      id: 'p',
      displayName: 'Кіт',
      favouriteRewardSymbolIds: [],
      preferredSymbolSize: 'XL',
      boardColor: '#efa321',
    });
    const board = await repo.create('token', { childProfileId: 'p' });
    expect(await repo.get(board.id)).toMatchObject({
      childProfileId: 'p',
      style: {
        fontFamily: 'Andika',
        letterCase: 'upper',
        labelPosition: 'above',
        symbolSize: 'XL',
        boardColor: '#efa321',
        tokenCount: 5,
      },
    });
    expect((await repo.create('choice')).style).toMatchObject({
      symbolSize: 'M',
      boardColor: '#ffffff',
    });
    await expect(repo.create('schedule', { childProfileId: 'gone' })).rejects.toThrow('Профіль');
    expect(await repo.list()).toHaveLength(2);
  });

  it('updates timestamps and lists newest first, keeping copies independent', async () => {
    const original = await repo.create('choice');
    const copy = await repo.duplicate(original.id);
    expect(copy.title).toBe(original.title + ' (копія)');
    expect(copy.id).not.toBe(original.id);
    copy.items[0].label = 'так';
    const saved = await repo.save(copy);
    expect(saved.updatedAt).toBeGreaterThan(copy.updatedAt);
    expect(await repo.list()).toEqual([saved, original]);
    const renamed = await repo.rename(copy.id, 'Вибір');
    expect(renamed.title).toBe('Вибір');
    expect(renamed.items[0].label).toBe('так');
    expect(await repo.get(original.id)).toEqual(original);
    await repo.delete(copy.id);
    expect(await repo.get(copy.id)).toBeUndefined();
    await expect(repo.rename(copy.id, 'нова')).rejects.toThrow('Дошку не знайдено');
  });

  it('patches only done flags so a concurrent title edit survives', async () => {
    const board = await repo.create('schedule');
    const renamed = await repo.rename(board.id, 'Нова назва');
    const marked = await repo.setDone(board, 1, true);
    expect(marked.title).toBe('Нова назва');
    expect(marked.items.map((item) => item.done)).toEqual([false, true, false, false, false]);
    expect(marked.updatedAt).toBeGreaterThan(renamed.updatedAt);
    expect(await repo.get(board.id)).toEqual(marked);
    await repo.setDone(board, 3, true);
    const reset = await repo.resetDone(board);
    expect(reset.items.every((item) => !item.done)).toBe(true);
    expect(reset.title).toBe('Нова назва');
    expect(reset.items.map((item) => item.symbolId)).toEqual(board.items.map((i) => i.symbolId));

    const chosen = await repo.setChoice(board, 2);
    expect(chosen.items.map((item) => item.done)).toEqual([false, false, true, false, false]);
    const switched = await repo.setChoice(board, 0);
    expect(switched.items.map((item) => item.done)).toEqual([true, false, false, false, false]);
    const cleared = await repo.setChoice(board, null);
    expect(cleared.items.every((item) => !item.done)).toBe(true);
  });

  it('patches only the show mode, so a rename survives but other cards conflict', async () => {
    const board = await repo.create('schedule');
    await repo.rename(board.id, 'Нова назва');
    const stepped = await repo.setShowMode(board, 'step');
    expect(stepped.title).toBe('Нова назва');
    expect(stepped.style.showMode).toBe('step');
    expect(stepped.items).toEqual((await repo.get(board.id))!.items);
    await repo.save({ ...stepped, items: stepped.items.slice(0, -1) });
    await expect(repo.setShowMode(stepped, 'nowNext')).rejects.toBeInstanceOf(BoardConflictError);
    expect((await repo.get(board.id))?.style.showMode).toBe('step');
  });

  it.each([
    ['label', 'Вода', 'Сік'],
    ['heading', 'Спочатку', 'Потім'],
    ['color', '#dc2626', '#16a34a'],
  ])(
    'rejects stale progress after cards differing only in %s move',
    async (field, first, second) => {
      const board = await repo.create('choice');
      const shown = await repo.save({
        ...board,
        items: [
          { symbolId: 'drink', [field]: first, done: false },
          { symbolId: 'drink', [field]: second, done: true },
        ],
      });
      const reordered = await repo.save({ ...shown, items: [...shown.items].reverse() });
      await expect(repo.setChoice(shown, 0)).rejects.toBeInstanceOf(BoardConflictError);
      await expect(repo.setDone(shown, 0, true)).rejects.toBeInstanceOf(BoardConflictError);
      await expect(repo.resetDone(shown)).rejects.toBeInstanceOf(BoardConflictError);
      expect(await repo.get(board.id)).toEqual(reordered);
    },
  );

  it('does not resurrect a deleted board from a save or a done patch', async () => {
    const board = await repo.create('choice');
    await repo.delete(board.id);
    await expect(repo.save({ ...board, title: 'Ще жива' })).rejects.toBeInstanceOf(
      BoardDeletedError,
    );
    await expect(repo.setDone(board, 0, true)).rejects.toBeInstanceOf(BoardDeletedError);
    await expect(repo.resetDone(board)).rejects.toBeInstanceOf(BoardDeletedError);
    await expect(repo.setChoice(board, 0)).rejects.toBeInstanceOf(BoardDeletedError);
    expect(await repo.get(board.id)).toBeUndefined();
  });

  it('rejects a save based on a version older than the stored board', async () => {
    const board = await repo.create('choice');
    const other = await repo.setDone(board, 0, true);
    await expect(
      repo.save({ ...board, title: 'Застаріла' }, board.updatedAt),
    ).rejects.toBeInstanceOf(BoardConflictError);
    expect(await repo.get(board.id)).toEqual(other);
    const saved = await repo.save({ ...other, title: 'Свіжа' }, other.updatedAt);
    expect(saved.title).toBe('Свіжа');
  });

  it('seeds independent token slots and resizes them without mutating the original', async () => {
    const board = await repo.create('token');
    expect(board.items).toHaveLength(5);
    expect(board.items.every((item) => !item.done && item.symbolId === null)).toBe(true);
    board.items[0].done = true;
    const smaller = resizeTokens(board, 3);
    expect(smaller.items).toEqual(board.items.slice(0, 3));
    expect(smaller.style.tokenCount).toBe(3);
    const larger = resizeTokens(smaller, 10);
    expect(larger.items).toHaveLength(10);
    expect(larger.style.tokenCount).toBe(10);
    expect(larger.items[0].done).toBe(true);
    larger.items[0].done = false;
    larger.items[8].done = true;
    expect(larger.items[9].done).toBe(false);
    expect(board.items[0].done).toBe(true);
    expect(board.items[1].done).toBe(false);
    expect(board.items).toHaveLength(5);
    expect(board.style.tokenCount).toBe(5);
  });

  it('adds only one copy suffix even to older repeated copies', async () => {
    const board = await repo.create('choice');
    const copy = await repo.duplicate(board.id);
    expect((await repo.duplicate(copy.id)).title).toBe(copy.title);
    await repo.rename(copy.id, '  Вибір (копія) (копія)  ');
    expect((await repo.duplicate(copy.id)).title).toBe('Вибір (копія)');
  });

  it('trims titles and rejects blank titles on save and rename', async () => {
    const board = await repo.create('choice');
    expect((await repo.rename(board.id, '  Вибір ')).title).toBe('Вибір');
    await expect(repo.save({ ...board, title: '  ' })).rejects.toThrow('Введіть назву дошки.');
    await expect(repo.rename(board.id, '')).rejects.toThrow('Введіть назву дошки.');
    expect((await repo.get(board.id))?.title).toBe('Вибір');
  });

  it('publishes live library changes', async () => {
    const seen: Board[][] = [];
    const sub = repo.boards.subscribe((boards) => seen.push(boards));
    try {
      await vi.waitFor(() => expect(seen).toEqual([[]]));
      const board = await repo.create('schedule');
      await vi.waitFor(() => expect(seen.at(-1)).toEqual([board]));
      await repo.delete(board.id);
      await vi.waitFor(() => expect(seen.at(-1)).toEqual([]));
    } finally {
      sub.unsubscribe();
    }
  });

  it('stores a customised board in one step and nothing when customising fails', async () => {
    const made = await repo.create('schedule', {}, (board) => ({ ...board, title: 'Ранок' }));
    expect((await repo.get(made.id))?.title).toBe('Ранок');
    await expect(
      repo.create('choice', {}, () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.boards.count()).toBe(1);
  });

  describe('symbol references', () => {
    async function boardsUsing(id: string) {
      await addSymbols(id, 'arasaac:other');
      const schedule = await repo.create('schedule');
      schedule.items[0] = { symbolId: id, done: true };
      schedule.items[1] = { symbolId: id, done: true };
      schedule.items[2] = { symbolId: 'arasaac:other', done: true };
      await repo.save(schedule);
      const token = await repo.create('token');
      token.reward = { symbolId: id, done: false };
      token.style.tokenShape = id;
      await repo.save(token);
      const unrelated = await repo.create('choice');
      unrelated.items[0] = { symbolId: 'arasaac:other', done: false };
      await repo.save(unrelated);
      return { schedule, token, unrelated };
    }

    it('counts each board once, whichever slot refers to the symbol', async () => {
      await boardsUsing('arasaac:1');
      await addSymbols('arasaac:1');
      const reward = await repo.create('token');
      reward.reward = { symbolId: 'arasaac:1', done: false };
      const shape = await board('token');
      shape.style.tokenShape = 'arasaac:1';
      for (const used of [schedule, reward, shape]) {
        expect(boardUsesSymbol(used, 'arasaac:1')).toBe(true);
        expect(boardUsesSymbol(used, 'arasaac:none')).toBe(false);
      }
      expect(boardUsesSymbol(await board('choice'), 'arasaac:1')).toBe(false);
    });

    it('clears steps, reward and token shape, and leaves other pictures alone', async () => {
      const schedule = await board('schedule');
      schedule.items[0] = { symbolId: 'arasaac:1', done: true };
      schedule.items[1] = { symbolId: 'arasaac:1', done: true };
      schedule.items[2] = { symbolId: 'arasaac:other', done: true };
      const token = await board('token');
      token.reward = { symbolId: 'arasaac:1', done: false };
      token.style.tokenShape = 'arasaac:1';

      const cleaned = clearBoardSymbol(schedule, 'arasaac:1', 0);
      expect(cleaned.items[0]).toEqual({ symbolId: null, done: false });
      expect(cleaned.items[1]).toEqual({ symbolId: null, done: false });
      expect(cleaned.items[2]).toEqual({ symbolId: 'arasaac:other', done: true });
      expect(cleaned.updatedAt).toBeGreaterThan(schedule.updatedAt);

      const tokenAfter = clearBoardSymbol(token, 'arasaac:1', 0);
      expect(tokenAfter.reward).toEqual({ symbolId: null, done: false });
      expect(tokenAfter.style.tokenShape).toBe('star');
      expect(boardUsesSymbol(tokenAfter, 'arasaac:1')).toBe(false);
    });
  });
});
