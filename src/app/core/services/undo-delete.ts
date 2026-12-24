import type { EntityTable } from 'dexie';
import type { AppDb } from '../db';
import { type RecordingRecord, withoutRecording } from '../recording';
import {
  recordingCleanupTables,
  retireRecordings,
  storeDraftRecordings,
} from './recording-cleanup';

/**
 * Brings a deleted item back; resolves to false when it was back already. It holds the only copy
 * of the item, in this tab's memory: forget the function and the copy is gone.
 */
export type UndoDelete = () => Promise<boolean>;

/** What one kind of item refers to, and how it looks without what was deleted meanwhile. */
export interface ItemReferences<T> {
  /** Picture ids. Leave out what the item may keep pointing at (talk cells keep their word). */
  pictures: (item: T) => readonly (string | null | undefined)[];
  clearPicture: (item: T, symbolId: string, now: number) => T;
  /** For items with recordings: their ids, and the item with `change` applied to every owner. */
  recordings?: {
    ids: (item: T) => readonly string[];
    map: (item: T, change: <C extends { recordingId?: string }>(owner: C) => C) => T;
  };
}

interface Item {
  id: string;
  updatedAt: number;
  childProfileId?: string;
}

/**
 * Deletes one item with the teacher recordings only it uses, and returns the way back: the item
 * as it was, with its recordings, id, dates and so its place in the list. Returns nothing when
 * there was no such item.
 *
 * In a transaction, also without recordings: a bare table write updates live queries at once,
 * before it is stored, so the list (and the confirm dialog inside a row) would vanish while the
 * delete is still pending.
 */
export function deleteWithUndo<T extends Item>(
  db: AppDb,
  table: EntityTable<T, 'id'>,
  id: string,
  references: ItemReferences<T>,
): Promise<UndoDelete | undefined> {
  // Dexie's key and insert types do not resolve for a generic record; here a key is a string.
  const items = table as unknown as EntityTable<Item, 'id'>;
  const { recordings } = references;
  return db.transaction('rw', recordings ? recordingCleanupTables(db) : [items], async () => {
    const item = (await items.get(id)) as T | undefined;
    if (!item) return undefined;
    await items.delete(id);
    const clips = new Map<string, RecordingRecord>();
    if (recordings) await retireRecordings(db, recordings.ids(item), clips);
    return () =>
      db.transaction(
        'rw',
        [...new Set([...recordingCleanupTables(db), db.symbols, db.childProfiles, items])],
        async () => {
          // Already back, from another tab or a backup: that one may be newer.
          if (await items.get(id)) return false;
          await items.add(await withoutDeadReferences(db, item, references, clips));
          return true;
        },
      );
  });
}

/** What was deleted meanwhile stays away. Clips that are only in `clips` are stored. */
async function withoutDeadReferences<T extends Item>(
  db: AppDb,
  item: T,
  { pictures, clearPicture, recordings }: ItemReferences<T>,
  clips: ReadonlyMap<string, RecordingRecord>,
): Promise<T> {
  let next = item;
  const ids = [...new Set(pictures(item).filter((id): id is string => !!id))];
  const found = new Set(ids.length ? await db.symbols.where(':id').anyOf(ids).primaryKeys() : []);
  for (const id of ids) if (!found.has(id)) next = clearPicture(next, id, item.updatedAt);
  if (recordings) {
    // After the pictures: a card that lost its word has lost its clip too.
    const lost = await storeDraftRecordings(db, recordings.ids(next), clips);
    if (lost.size) {
      next = recordings.map(next, (owner) =>
        owner.recordingId && lost.has(owner.recordingId) ? withoutRecording(owner) : owner,
      );
    }
  }
  // Clearing a picture moves the date on, but the item belongs in its old place in the list.
  next = { ...next, updatedAt: item.updatedAt };
  if (next.childProfileId && !(await db.childProfiles.get(next.childProfileId))) {
    delete next.childProfileId;
  }
  return next;
}
