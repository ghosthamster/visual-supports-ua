import { inject, Injectable } from '@angular/core';
import type { Table } from 'dexie';
import { KidSession } from '../../features/kid-home/kid-session';
import { APP_LOCAL_STORAGE_KEYS } from '../app-storage';
import { contentTime, type DatedItem } from '../content-edit';
import { APP_DB } from './app-db';

export const BACKUP_REMINDER_KEY = APP_LOCAL_STORAGE_KEYS.backupReminder;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Without any copy: so many own items, the oldest of them made so long ago. */
export const NEVER_SAVED = { items: 5, days: 3 };
/** With a copy: so many items edited after it, once it is so old. */
export const SAVED_BEFORE = { items: 3, days: 30 };
/** «Нагадати пізніше» */
export const SNOOZE_DAYS = 14;
/** The home page waits for the answer no longer than this; a later one waits for the next visit. */
export const REMINDER_WAIT_MS = 1000;

/** Every kind of item a teacher makes: the kinds of `MERGE_KINDS`, without its code (a test compares). */
export const REMINDER_TABLES = [
  'boards',
  'stories',
  'talkBoards',
  'scales',
  'passports',
  'keyringSets',
  'worksheets',
] as const;

/** The last file that held everything this device had at `at`. */
export interface LastCopy {
  at: number;
  /** The file was not made here: the data of this device came from it. */
  restored?: boolean;
  /** The recordings did not fit into one file, and the teacher chose to leave them out. */
  withoutRecordings?: boolean;
}

interface Kept {
  copy?: LastCopy;
  snoozedAt?: number;
}

export interface BackupReason {
  /** Absent when there has never been a copy. */
  copy?: LastCopy;
}

export function copyDate({ at }: LastCopy): string {
  return new Date(at).toLocaleDateString('uk-UA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

const isTime = (value: unknown): value is number => Number.isFinite(value);

function parse(text: string | null): Kept {
  try {
    const { copy, snoozedAt } = (JSON.parse(text ?? '{}') ?? {}) as Kept;
    return {
      ...(isTime(copy?.at)
        ? {
            copy: {
              at: copy.at,
              restored: copy.restored === true,
              withoutRecordings: copy.withoutRecordings === true,
            },
          }
        : {}),
      ...(isTime(snoozedAt) ? { snoozedAt } : {}),
    };
  } catch {
    return {};
  }
}

/**
 * Remembers on this device when everything was last saved to a file, and says when it is time to
 * remind the teacher of it. The app cannot see whether the browser kept the downloaded file.
 */
@Injectable({ providedIn: 'root' })
export class BackupReminder {
  private readonly db = inject(APP_DB);
  private readonly kidSession = inject(KidSession);
  /** What the browser did not store (blocked or full storage); it lasts until the app is closed. */
  private unsaved: Kept | undefined;

  lastCopy(now = Date.now()): LastCopy | undefined {
    const { copy } = this.read();
    // From a clock that was wrong then: it would keep the reminder away until that day comes.
    return copy && copy.at <= now + DAY_MS ? copy : undefined;
  }

  remember(copy: LastCopy): void {
    this.write({ copy });
  }

  snooze(now = Date.now()): void {
    this.write({ ...this.read(), snoozedAt: now });
  }

  /** After the stored key was cleared. */
  reset(): void {
    this.unsaved = undefined;
  }

  /**
   * Why to remind now, or nothing. Never fails and never takes long. Undefined at once when the
   * database need not be asked, so that a page has nothing to wait for.
   */
  check(now = Date.now()): Promise<BackupReason | undefined> | undefined {
    if (this.kidSession.active()) return undefined;
    const { snoozedAt } = this.read();
    if (snoozedAt !== undefined && snoozedAt <= now && now < snoozedAt + SNOOZE_DAYS * DAY_MS) {
      return undefined;
    }
    const copy = this.lastCopy(now);
    if (copy && now < copy.at + SAVED_BEFORE.days * DAY_MS) return undefined;
    const due = copy ? this.editedSince(copy.at) : this.neverSaved(now);
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), REMINDER_WAIT_MS);
    });
    return Promise.race([due.catch(() => false), late]).then((yes) => {
      clearTimeout(timer);
      return yes ? { copy } : undefined;
    });
  }

  private tables(): Table<DatedItem>[] {
    return REMINDER_TABLES.map((name) => this.db.table<DatedItem>(name));
  }

  private async neverSaved(now: number): Promise<boolean> {
    const tables = this.tables();
    const counts = await Promise.all(tables.map((table) => table.count()));
    if (counts.reduce((sum, count) => sum + count, 0) < NEVER_SAVED.items) return false;
    const before = now - NEVER_SAVED.days * DAY_MS;
    for (const table of tables) {
      // Stops at the first one; `updatedAt` would not do, as a tick moves it.
      if (await table.filter(({ createdAt }) => createdAt <= before).first()) return true;
    }
    return false;
  }

  private async editedSince(at: number): Promise<boolean> {
    const counts = await Promise.all(
      this.tables().map((table) =>
        table
          .where('updatedAt')
          .above(at)
          .filter((item) => contentTime(item) > at)
          .limit(SAVED_BEFORE.items)
          .count(),
      ),
    );
    return counts.reduce((sum, count) => sum + count, 0) >= SAVED_BEFORE.items;
  }

  private read(): Kept {
    if (this.unsaved) return this.unsaved;
    try {
      return parse(localStorage.getItem(BACKUP_REMINDER_KEY));
    } catch {
      return {};
    }
  }

  private write(kept: Kept): void {
    try {
      localStorage.setItem(BACKUP_REMINDER_KEY, JSON.stringify(kept));
      this.unsaved = undefined;
    } catch {
      this.unsaved = kept;
    }
  }
}
