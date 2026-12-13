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
