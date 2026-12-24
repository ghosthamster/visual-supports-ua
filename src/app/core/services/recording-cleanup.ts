import Dexie from 'dexie';
import type { AppDb } from '../db';
import { inMemory } from '../in-memory';
import { boardRecordingIds, recordingIdsOf, type RecordingRecord } from '../recording';

/** The tables a recording clean-up reads and writes; open transactions with at least these. */
export function recordingCleanupTables(db: AppDb) {
  return [db.boards, db.talkBoards, db.scales, db.stories, db.recordings] as const;
}

/** Ids of recordings that a board card, a talk cell, a scale level or a story page still uses. */
export async function referencedRecordingIds(db: AppDb): Promise<Set<string>> {
  const [boards, talkBoards, scales, stories] = await Promise.all([
    db.boards.toArray(),
    db.talkBoards.toArray(),
    db.scales.toArray(),
    db.stories.toArray(),
  ]);
  return new Set([
    ...boards.flatMap(boardRecordingIds),
    ...talkBoards.flatMap((board) => recordingIdsOf(board.cells)),
    ...scales.flatMap((scale) => recordingIdsOf(scale.levels)),
    ...stories.flatMap((story) => recordingIdsOf(story.pages)),
  ]);
}

/**
 * Deletes the given recordings unless a board, scale or story still refers to them (an imported
 * duplicate may share one). Call it inside a transaction on {@link recordingCleanupTables}, after
 * the owner has been written, so a failed save never loses a recording.
 */
export async function deleteUnreferencedRecordings(
  db: AppDb,
  ids: Iterable<string | undefined>,
): Promise<string[]> {
  const candidates = [...new Set([...ids].filter((id): id is string => !!id))];
  if (!candidates.length) return [];
  const used = await referencedRecordingIds(db);
  const orphans = candidates.filter((id) => !used.has(id));
  if (orphans.length) await db.recordings.bulkDelete(orphans);
  return orphans;
}

/**
 * For an owner about to be saved with the clips `ids`: stores those that are so far only in the
 * editor's memory (`drafts`) and returns the ids that exist nowhere any more, which the owner must
 * drop. Call it inside a transaction on {@link recordingCleanupTables}.
 */
export async function storeDraftRecordings(
  db: AppDb,
  ids: readonly string[],
  drafts?: ReadonlyMap<string, RecordingRecord>,
): Promise<Set<string>> {
  const lost = new Set<string>();
  if (!ids.length) return lost;
  const found = new Set(await db.recordings.where('id').anyOf(ids).primaryKeys());
  for (const id of ids) {
    if (found.has(id)) continue;
    const staged = drafts?.get(id);
    if (staged) await db.recordings.add(staged);
    else lost.add(id);
  }
  return lost;
}

/**
 * Deletes clips an owner no longer uses (unless another one does) and first puts a copy of each in
 * `drafts`, so Undo can bring it back. Call it as {@link deleteUnreferencedRecordings}.
 */
export async function retireRecordings(
  db: AppDb,
  ids: readonly string[],
  drafts?: Map<string, RecordingRecord>,
): Promise<void> {
  if (!ids.length) return;
  if (drafts) {
    // Even a shared clip can lose its last other owner before the teacher presses Undo.
    for (const record of await db.recordings.bulkGet([...ids])) {
      if (!record) continue;
      // Deleting the record below would take a clip read from it along.
      const blob = await Dexie.waitFor(inMemory(record.blob).catch(() => undefined));
      // A clip that cannot be read cannot be stored again either: its owner comes back without it.
      if (blob) drafts.set(record.id, { ...record, blob });
    }
  }
  await deleteUnreferencedRecordings(db, ids);
}

/** A clip is only swept once it is this old: an editor open now (or a draft) may still own it. */
export const ORPHAN_RECORDING_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes recordings that nothing refers to and that are older than {@link ORPHAN_RECORDING_GRACE_MS}.
 * An editor stores a clip the moment it is recorded and saves its owner later; when the tab is
 * closed in between, its own clean-up never runs and the clip would stay for ever.
 *
 * `keep` lists clips an editor of this tab holds in memory without a saved owner (the scale editor
 * keeps the levels it cut off). They are skipped however old they are. References are read inside
 * the same transaction that deletes, so a save cannot slip in between.
 */
export async function sweepOrphanRecordings(
  db: AppDb,
  now = Date.now(),
  graceMs = ORPHAN_RECORDING_GRACE_MS,
  keep: Iterable<string> = [],
): Promise<string[]> {
  const kept = new Set(keep);
  return db.transaction('rw', recordingCleanupTables(db), async () => {
    const old = await db.recordings
      .where('createdAt')
      .below(now - graceMs)
      .primaryKeys();
    if (!old.length) return [];
    const used = await referencedRecordingIds(db);
    const orphans = old.filter((id) => !used.has(id) && !kept.has(id));
    if (orphans.length) await db.recordings.bulkDelete(orphans);
    return orphans;
  });
}
