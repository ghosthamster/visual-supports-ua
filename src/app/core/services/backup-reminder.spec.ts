import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KidSession } from '../../features/kid-home/kid-session';
import type { AppDb } from '../db';
import type { Board, Story } from '../models';
import { MERGE_KIND_KEYS } from './backup-merge';
import {
  BACKUP_REMINDER_KEY,
  BackupReminder,
  REMINDER_TABLES,
  REMINDER_WAIT_MS,
} from './backup-reminder';
import { BoardRepository } from './board-repository';
import { setupTestDb } from './test-db';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 25, 12).getTime();
const ago = (days: number) => NOW - days * DAY;

describe('BackupReminder', () => {
  let db: AppDb;
  let reminder: BackupReminder;

  /** Boards and one story, made and last edited so many days ago. */
  async function items(count: number, created: number, edited = created) {
    const dates = (i: number) => ({ id: `i${i}`, createdAt: ago(created), updatedAt: ago(edited) });
    await db.stories.put({ ...dates(0), title: 'Історія', pages: [] } as unknown as Story);
    await db.boards.bulkPut(
      Array.from(
        { length: count - 1 },
        (_, i) => ({ ...dates(i + 1), title: 'Дошка', items: [], style: {} }) as unknown as Board,
      ),
    );
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    db = setupTestDb();
    reminder = TestBed.inject(BackupReminder);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
    await db.delete();
  });

  it('counts every kind of item that a merge knows', () => {
    expect([...REMINDER_TABLES].sort()).toEqual([...MERGE_KIND_KEYS].sort());
  });

  describe('without any copy', () => {
    it('reminds from five items on, of any kind', async () => {
      await items(4, 10);
      expect(await reminder.check(NOW)).toBeUndefined();
      await items(5, 10);
      expect(await reminder.check(NOW)).toEqual({ copy: undefined });
    });

    it('leaves a teacher alone in the first days', async () => {
      await items(8, 2);
      expect(await reminder.check(NOW)).toBeUndefined();
    });

    it('goes by when the items were made: a child ticks them every day', async () => {
      await items(5, 10, 0);
      expect(await reminder.check(NOW)).toBeDefined();
    });
  });

  describe('with a copy', () => {
    it('reminds after 30 days, when three items were edited since', async () => {
      await items(3, 60, 5);
      reminder.remember({ at: ago(29) });
      expect(reminder.check(NOW)).toBeUndefined();
      reminder.remember({ at: ago(31) });
      expect((await reminder.check(NOW))?.copy?.at).toBe(ago(31));
      await db.boards.clear();
      expect(await reminder.check(NOW)).toBeUndefined();
    });

    it('does not count items that are in the copy', async () => {
      await items(20, 60, 50);
      reminder.remember({ at: ago(40) });
      expect(await reminder.check(NOW)).toBeUndefined();
    });

    it('does not take a tick for an edit', async () => {
      await items(6, 60, 50);
      reminder.remember({ at: ago(40) });
      const repo = TestBed.inject(BoardRepository);
      for (const board of await db.boards.toArray()) {
        await repo.save({ ...board, showMode: 'step' } as unknown as Board);
      }
      const [ticked] = await db.boards.toArray();
      expect(ticked.updatedAt).toBeGreaterThan(ago(40));
      expect(await reminder.check(NOW)).toBeUndefined();
      for (const board of await db.boards.toArray()) await repo.save({ ...board, title: 'Нова' });
      expect(await reminder.check(NOW)).toBeDefined();
    });

    it('does not believe a date in the future', () => {
      reminder.remember({ at: NOW + 400 * DAY });
      expect(reminder.lastCopy(NOW)).toBeUndefined();
    });
  });

  it('is silent for 14 days after «Нагадати пізніше», and a new copy ends that', async () => {
    await items(5, 60);
    reminder.snooze(NOW);
    expect(reminder.check(NOW + 13 * DAY)).toBeUndefined();
    expect(await reminder.check(NOW + 14 * DAY)).toBeDefined();
    reminder.remember({ at: NOW });
    expect(JSON.parse(localStorage.getItem(BACKUP_REMINDER_KEY)!)).toEqual({ copy: { at: NOW } });
  });

  it('keeps the date of the copy through «Нагадати пізніше»', () => {
    reminder.remember({ at: ago(40), withoutRecordings: true });
    reminder.snooze(NOW);
    expect(reminder.lastCopy(NOW)).toMatchObject({ at: ago(40), withoutRecordings: true });
  });

  it('never asks in a child session', async () => {
    await items(5, 60);
    TestBed.inject(KidSession).start();
    expect(reminder.check(NOW)).toBeUndefined();
  });

  it('gives up on a database that does not answer or fails', async () => {
    vi.useFakeTimers();
    const table = vi.spyOn(db, 'table');
    table.mockReturnValue({ count: () => new Promise(() => undefined) } as never);
    const answer = reminder.check(NOW);
    await vi.advanceTimersByTimeAsync(REMINDER_WAIT_MS);
    expect(await answer).toBeUndefined();
    table.mockReturnValue({ count: () => Promise.reject(new Error('closed')) } as never);
    expect(await reminder.check(NOW)).toBeUndefined();
  });

  it.each(['', '{', 'null', '[]', '{"copy":{"at":"x"},"snoozedAt":null}'])(
    'takes damaged storage for none: %s',
    (text) => {
      localStorage.setItem(BACKUP_REMINDER_KEY, text);
      expect(reminder.lastCopy(NOW)).toBeUndefined();
      expect(reminder.check(NOW)).toBeInstanceOf(Promise);
    },
  );

  it('remembers until the app is closed when the browser stores nothing', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    reminder.snooze(NOW);
    expect(reminder.check(NOW)).toBeUndefined();
    reminder.reset();
    expect(reminder.check(NOW)).toBeInstanceOf(Promise);
  });
});
