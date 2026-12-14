import type { AppDb } from '../db';
import { recordingIdsOf } from '../recording';

/** The tables a recording clean-up reads and writes; open transactions with at least these. */
export function recordingCleanupTables(db: AppDb) {
  return [db.talkBoards, db.scales, db.stories, db.recordings] as const;
}

/** Ids of recordings that a talk cell, a scale level or a story page still uses. */
export async function referencedRecordingIds(db: AppDb): Promise<Set<string>> {
  const [boards, scales, stories] = await Promise.all([
    db.talkBoards.toArray(),
    db.scales.toArray(),
    db.stories.toArray(),
  ]);
  return new Set([
    ...boards.flatMap((board) => recordingIdsOf(board.cells)),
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
