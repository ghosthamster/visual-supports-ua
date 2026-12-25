import { ChildProfileRepository } from './child-profile-repository';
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
  clearBoardSymbols,
  resizeTokens,
} from './board-repository';
import { SettingsService } from './settings.service';
import { saveErrorMessage, STORAGE_FULL_MESSAGE } from '../storage-errors';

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
    expect(choice.header).toBe('Я хочу…');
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

  it('copies a board for several children at once: all copies or none', async () => {
    const profiles = TestBed.inject(ChildProfileRepository);
    const ids: string[] = [];
    for (const displayName of ['Лев', 'Соня', 'Тимко'])
      ids.push(
        (await profiles.create({ displayName, boardColor: '#ffffff', preferredSymbolSize: 'M' }))
          .id,
      );
    const [lev, sonia, tymko] = ids;
    const created = await repo.create('schedule', { childProfileId: lev });
    const board = await repo.setDone(created, 0, true);
    await expect(repo.duplicateForEach(board.id, [sonia, 'gone'])).rejects.toThrow('Профіль');
    expect(await repo.list()).toHaveLength(1);

    await repo.duplicate(board.id, tymko);
    // A child asked for twice gets one copy.
    const copies = await repo.duplicateForEach(board.id, [sonia, tymko, sonia]);
    expect(copies.map(({ title, childProfileId }) => [title, childProfileId])).toEqual([
      [board.title, sonia],
      [board.title + ' (копія)', tymko],
    ]);
    expect(copies.every((copy) => copy.items.every((item) => !item.done))).toBe(true);
    expect(new Set(copies.map(({ id }) => id)).size).toBe(2);
    expect(await repo.get(copies[1].id)).toEqual(copies[1]);
    expect(await repo.get(board.id)).toEqual(board);
  });

  it('keeps no copy when the disk is full at the second one, and says so', async () => {
    const profiles = TestBed.inject(ChildProfileRepository);
    const ids: string[] = [];
    for (const displayName of ['Лев', 'Соня', 'Тимко'])
      ids.push(
        (await profiles.create({ displayName, boardColor: '#ffffff', preferredSymbolSize: 'M' }))
          .id,
      );
    const board = await repo.create('schedule');
    let writes = 0;
    const full = () => {
      if (++writes === 2) throw new DOMException('full', 'QuotaExceededError');
    };
    db.boards.hook('creating', full);
    const error = await repo.duplicateForEach(board.id, ids).catch((e: unknown) => e);
    db.boards.hook('creating').unsubscribe(full);
    expect(saveErrorMessage(error, '')).toBe(STORAGE_FULL_MESSAGE);
    expect((await repo.list()).map(({ id }) => id)).toEqual([board.id]);
  });

  it('gives every copy the usual plan and the same recordings', async () => {
    const profiles = TestBed.inject(ChildProfileRepository);
    const ids: string[] = [];
    for (const displayName of ['Лев', 'Соня'])
      ids.push(
        (await profiles.create({ displayName, boardColor: '#ffffff', preferredSymbolSize: 'M' }))
          .id,
      );
    const board = await repo.create('schedule');
    await db.recordings.put({
      id: 'clip',
      blob: new Blob(['x'], { type: 'audio/webm' }),
      mimeType: 'audio/webm',
      durationMs: 1000,
      createdAt: 1,
    });
    await db.boards.update(board.id, {
      items: [
        { symbolId: null, label: 'басейн', done: false, cancelled: true, recordingId: 'clip' },
        { symbolId: null, label: 'парк', done: false, replaces: true },
      ],
    });
    const copies = await repo.duplicateForEach(board.id, ids);
    for (const { items } of copies) {
      expect(items.some(({ cancelled, replaces }) => cancelled || replaces)).toBe(false);
      expect(items.find(({ label }) => label === 'басейн')?.recordingId).toBe('clip');
    }
    await repo.delete(board.id);
    await repo.delete(copies[0].id);
    expect(await db.recordings.get('clip')).toBeDefined();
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

  it('copies for another child, for nobody or for the same child, without any progress', async () => {
    const profiles = TestBed.inject(ChildProfileRepository);
    const details = { boardColor: '#ffffff', preferredSymbolSize: 'M' as const };
    const maksym = await profiles.create({ ...details, displayName: 'Максим' });
    const sonia = await profiles.create({ ...details, displayName: 'Соня' });
    const board = await repo.create('token', { childProfileId: maksym.id }, (b) => ({
      ...b,
      title: 'Ранок (копія)',
      items: b.items.map((item) => ({ ...item, done: true })),
      reward: { symbolId: null, label: 'М’яч', done: true },
    }));

    const copy = await repo.duplicate(board.id, sonia.id);
    expect(copy).toMatchObject({ title: 'Ранок', childProfileId: sonia.id, style: board.style });
    expect(copy.items.some((item) => item.done)).toBe(false);
    expect(copy.reward).toEqual({ symbolId: null, label: 'М’яч', done: false });
    // A second one for the same child must be told apart.
    expect((await repo.duplicate(board.id, sonia.id)).title).toBe('Ранок (копія)');
    expect(await repo.duplicate(board.id)).toMatchObject({
      title: 'Ранок (копія)',
      childProfileId: maksym.id,
    });
    expect(await repo.duplicate(board.id, null)).not.toHaveProperty('childProfileId');
    expect(await repo.get(board.id)).toEqual(board);

    await profiles.delete(sonia.id);
    const before = (await repo.list()).length;
    await expect(repo.duplicate(board.id, sonia.id)).rejects.toThrow('Профіль');
    expect(await repo.list()).toHaveLength(before);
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
    const board = async (type: 'schedule' | 'token' | 'choice') => repo.create(type);

    it('sees a symbol in a step, the reward or the token shape', async () => {
      const schedule = await board('schedule');
      schedule.items[0] = { symbolId: 'arasaac:1', done: true };
      const reward = await board('token');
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
  describe('dead references on save', () => {
    async function scheduleWith(ids: string[]) {
      await addSymbols(...ids);
      const board = await repo.create('schedule');
      const items = board.items.map((item, i) => (ids[i] ? { ...item, symbolId: ids[i] } : item));
      return repo.save({ ...board, items });
    }

    it('drops every deleted picture in one lookup, without loading picture records', async () => {
      const board = await scheduleWith(['arasaac:1', 'arasaac:2', 'arasaac:3', 'arasaac:4']);
      await db.symbols.bulkDelete(['arasaac:1', 'arasaac:2', 'arasaac:3']);
      const where = vi.spyOn(db.symbols, 'where');
      const bulkGet = vi.spyOn(db.symbols, 'bulkGet');
      const get = vi.spyOn(db.symbols, 'get');
      const saved = await repo.save({ ...board, title: 'Нова назва' });
      expect(saved.items.map((item) => item.symbolId)).toEqual([
        null,
        null,
        null,
        'arasaac:4',
        null,
      ]);
      expect(where).toHaveBeenCalledTimes(1);
      expect(bulkGet).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
    });

    it('clears several pictures in one pass with one new timestamp', async () => {
      const board = await repo.create('token');
      const token: Board = {
        ...board,
        reward: { symbolId: 'a', done: true },
        items: [
          { symbolId: 'a', done: true },
          { symbolId: 'b', done: false },
          { symbolId: 'c', done: false },
        ],
        style: { ...board.style, tokenShape: 'b' },
      };
      const cleared = clearBoardSymbols(token, new Set(['a', 'b']), 0);
      expect(cleared.items.map((item) => item.symbolId)).toEqual([null, null, 'c']);
      expect(cleared.reward).toEqual({ symbolId: null, done: false });
      expect(cleared.style.tokenShape).toBe('star');
      expect(cleared.updatedAt).toBe(token.updatedAt + 1);
    });

    it('takes no lock on pictures or children for progress-only writes', async () => {
      const board = await scheduleWith(['arasaac:1']);
      const transaction = vi.spyOn(db, 'transaction');
      const done = await repo.setDone(board, 0, true);
      await repo.setChoice(done, 0);
      await repo.resetDone(done);
      await repo.setShowMode(done, 'nowNext');
      expect(transaction).toHaveBeenCalledTimes(4);
      for (const call of transaction.mock.calls) {
        const tables = (call.slice(1) as unknown[]).flat().filter((arg) => typeof arg === 'object');
        expect(tables).toEqual([db.boards]);
      }
    });

    it('cleans missing pictures when only the paper settings or the title change', async () => {
      const board = await scheduleWith(['arasaac:1', 'arasaac:2']);
      await db.symbols.delete('arasaac:2');
      const printed = await repo.save({ ...board, style: { ...board.style, paperSize: 'a5' } });
      expect(printed.items.map((item) => item.symbolId)).toEqual([
        'arasaac:1',
        null,
        null,
        null,
        null,
      ]);
      await db.symbols.delete('arasaac:1');
      const renamed = await repo.rename(board.id, 'Інша назва');
      expect(renamed.title).toBe('Інша назва');
      expect(renamed.items.every((item) => item.symbolId === null)).toBe(true);
      expect((await repo.get(board.id))?.items[0]).toEqual({ symbolId: null, done: false });
    });

    it('still drops a child deleted since the editor opened', async () => {
      const profile = {
        id: 'p',
        displayName: 'Лев',
        favouriteRewardSymbolIds: [],
        preferredSymbolSize: 'M' as const,
        boardColor: '#ffffff',
      };
      await db.childProfiles.add(profile);
      const board = await repo.create('choice', { childProfileId: 'p' });
      await db.childProfiles.delete('p');
      const saved = await repo.save(board);
      expect(saved.childProfileId).toBeUndefined();
    });
  });

  describe('restore', () => {
    it('puts a deleted board back as it was', async () => {
      await addSymbols('a');
      const made = await repo.create('choice');
      const board = await repo.save({ ...made, items: [{ symbolId: 'a', done: true }] });
      const undo = await repo.delete(board.id);
      await undo!();
      expect(await repo.get(board.id)).toEqual(board);
    });

    it('leaves out a picture deleted meanwhile, and never replaces a board that is back', async () => {
      await addSymbols('a');
      const made = await repo.create('choice');
      const board = await repo.save({ ...made, items: [{ symbolId: 'a', done: false }] });
      const undo = await repo.delete(board.id);
      await db.symbols.delete('a');
      await undo!();
      expect((await repo.get(board.id))?.items[0].symbolId).toBeNull();

      const renamed = await repo.rename(board.id, 'Нова назва');
      await undo!();
      expect(await repo.get(board.id)).toEqual(renamed);
    });
  });
});
