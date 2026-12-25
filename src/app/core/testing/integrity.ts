import type { AppDb } from '../db';
import { validKeyringSet } from '../keyring';
import { validPassport } from '../passport';
import { validScale } from '../scale';
import { validTalkBoard } from '../talk-board';
import { cleanWorksheet, worksheetSymbolIds } from '../worksheet';

/**
 * Test-only check that the database holds no broken references.
 *
 * Policy:
 * - HARD (always a bug): a symbol, recording or child-profile id stored on any record that
 *   does not exist; a week board whose day counts do not add up to its item count; a talk board,
 *   scale, passport, keyring set or worksheet the app's own validators reject.
 * - ORPHAN RECORDINGS: a recording that nothing refers to. A bug once every editor is closed and
 *   saved; tolerated while an editor is mid-edit (pass `allowOrphanRecordings`).
 * - TOLERATED (by design, never reported):
 *   - kid-home tiles in localStorage pointing at deleted items (the kid home skips them and the
 *     setup page counts them);
 *   - a talk cell whose picture is missing. A backup import keeps such a cell with its label,
 *     group and recording instead of clearing it (it is a word the child hears; the picture is
 *     decoration), and the model needs a non-empty `symbolId`, so the dangling id stays. Every
 *     view shows the cell as a label-only tile. Only this case: every other owner must still
 *     have its pictures, and a talk cell must still pass `validTalkBoard` and its recording.
 *
 * Do not weaken a check to make a test pass. If a check is wrong, change it here with a reason.
 */
export interface IntegrityOptions {
  allowOrphanRecordings?: boolean;
}

const TOKEN_SENTINELS = new Set(['star', 'smiley']);

export async function findIntegrityViolations(
  db: AppDb,
  options: IntegrityOptions = {},
): Promise<string[]> {
  const [symbols, boards, stories, talkBoards, scales, profiles, recordings, passports, keyrings] =
    await Promise.all([
      db.symbols.toArray(),
      db.boards.toArray(),
      db.stories.toArray(),
      db.talkBoards.toArray(),
      db.scales.toArray(),
      db.childProfiles.toArray(),
      db.recordings.toArray(),
      db.passports.toArray(),
      db.keyringSets.toArray(),
    ]);
  const symbolIds = new Set(symbols.map((s) => s.id));
  const recordingIds = new Set(recordings.map((r) => r.id));
  const profileIds = new Set(profiles.map((p) => p.id));
  const usedRecordings = new Set<string>();
  const out: string[] = [];

  const sym = (where: string, id: string | null | undefined) => {
    if (id && !symbolIds.has(id)) out.push(`${where}: missing symbol ${id}`);
  };
  const rec = (where: string, id: string | undefined) => {
    if (!id) return;
    usedRecordings.add(id);
    if (!recordingIds.has(id)) out.push(`${where}: missing recording ${id}`);
  };
  const prof = (where: string, id: string | undefined) => {
    if (id && !profileIds.has(id)) out.push(`${where}: missing child profile ${id}`);
  };

  for (const b of boards) {
    const w = `board ${b.id}`;
    b.items.forEach((item, i) => {
      sym(`${w} item ${i}`, item.symbolId);
      rec(`${w} item ${i}`, item.recordingId);
    });
    sym(`${w} reward`, b.reward?.symbolId);
    rec(`${w} reward`, b.reward?.recordingId);
    const token = b.style.tokenShape;
    if (token && !TOKEN_SENTINELS.has(token)) sym(`${w} tokenShape`, token);
    prof(w, b.childProfileId);
    if (b.type === 'week' && !b.days) out.push(`${w}: week board has no days`);
    if (b.days) {
      const total = b.days.reduce((sum, d) => sum + d.count, 0);
      if (total !== b.items.length) {
        out.push(`${w}: week day counts sum to ${total}, items ${b.items.length}`);
      }
    }
  }
  for (const s of stories) {
    const w = `story ${s.id}`;
    s.pages.forEach((page, i) => {
      page.symbolIds.forEach((id) => sym(`${w} page ${i}`, id));
      rec(`${w} page ${i}`, page.recordingId);
    });
    prof(w, s.childProfileId);
  }
  for (const t of talkBoards) {
    const w = `talk board ${t.id}`;
    if (!validTalkBoard(t)) out.push(`${w}: fails validTalkBoard`);
    t.cells.forEach((cell, i) => {
      if (!cell) return;
      // A missing picture is tolerated here (see the policy above); a missing recording is not.
      rec(`${w} cell ${i}`, cell.recordingId);
    });
  }
  for (const s of scales) {
    const w = `scale ${s.id}`;
    if (!validScale(s)) out.push(`${w}: fails validScale`);
    s.levels.forEach((level, i) => {
      sym(`${w} level ${i}`, level.symbolId);
      rec(`${w} level ${i}`, level.recordingId);
    });
  }
  for (const p of passports) {
    const w = `passport ${p.id}`;
    if (!validPassport(p)) out.push(`${w}: fails validPassport`);
    sym(`${w} photo`, p.photoId);
    for (const [section, items] of Object.entries(p.sections)) {
      items.forEach((item, i) => sym(`${w} ${section} ${i}`, item.symbolId));
    }
  }
  for (const k of keyrings) {
    const w = `keyring set ${k.id}`;
    if (!validKeyringSet(k)) out.push(`${w}: fails validKeyringSet`);
    k.cards.forEach((card, i) => sym(`${w} card ${i}`, card.symbolId));
  }
  for (const sheet of await db.worksheets.toArray()) {
    const w = `worksheet ${sheet.id}`;
    if (JSON.stringify(cleanWorksheet(sheet)) !== JSON.stringify(sheet)) {
      out.push(`${w}: not as cleanWorksheet leaves it`);
    }
    worksheetSymbolIds(sheet).forEach((id) => sym(w, id));
  }
  for (const p of profiles) {
    p.favouriteRewardSymbolIds.forEach((id) => sym(`child profile ${p.id} reward`, id));
  }
  if (!options.allowOrphanRecordings) {
    for (const id of recordingIds) {
      if (!usedRecordings.has(id)) out.push(`recording ${id}: orphan (nothing refers to it)`);
    }
  }
  return out;
}

/** Throws with every violation listed when the database has broken references. */
export async function assertIntegrity(db: AppDb, options: IntegrityOptions = {}): Promise<void> {
  const violations = await findIntegrityViolations(db, options);
  if (violations.length) {
    throw new Error(`Database integrity violated:\n- ${violations.join('\n- ')}`);
  }
}
