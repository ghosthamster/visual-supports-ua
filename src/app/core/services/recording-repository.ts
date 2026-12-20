import { inject, Injectable } from '@angular/core';
import {
  baseMimeType,
  isAudioMimeType,
  bytesMatchMimeType,
  MIN_RECORDING_BYTES,
  validRecordingMeta,
  validRecordingSize,
  type RecordingRecord,
} from '../recording';
import { withStorageAdvice } from '../storage-errors';
import { APP_DB } from './app-db';
import { newId } from './record-utils';
import {
  deleteUnreferencedRecordings,
  recordingCleanupTables,
  sweepOrphanRecordings,
} from './recording-cleanup';

/**
 * The Web Lock every open tab of the app holds (shared) for as long as it lives. The start-up
 * sweep needs it exclusively, and only if it is free at that moment, so it runs only when this is
 * the only open tab: another tab's editor may hold a clip in memory that the database does not
 * show as used.
 */
export const SWEEP_LOCK_NAME = 'vs-ua-recording-sweep-tabs';

@Injectable({ providedIn: 'root' })
export class RecordingRepository {
  private readonly db = inject(APP_DB);

  /** Validate a clip and store it, or stage it for an atomic save with its owner. */
  async add(
    blob: Blob,
    durationMs: number,
    drafts?: Map<string, RecordingRecord>,
  ): Promise<string> {
    const mimeType = baseMimeType(blob.type);
    if (!isAudioMimeType(mimeType)) throw new Error('Цей формат запису не підтримується.');
    if (!blob.size) throw new Error('Запис порожній. Спробуйте ще раз.');
    if (!validRecordingSize(blob.size)) {
      throw new Error(
        blob.size < MIN_RECORDING_BYTES
          ? 'Запис закороткий. Запишіть довше.'
          : 'Запис завеликий. Запишіть коротше.',
      );
    }
    const record: RecordingRecord = {
      id: newId(),
      blob,
      mimeType,
      durationMs: Math.max(0, Math.round(durationMs)),
      createdAt: Date.now(),
    };
    if (
      !validRecordingMeta(record) ||
      !bytesMatchMimeType(mimeType, new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
    ) {
      throw new Error('Некоректний запис. Спробуйте ще раз.');
    }
    if (drafts) drafts.set(record.id, record);
    else await withStorageAdvice(() => this.db.recordings.add(record));
    return record.id;
  }

  get(id: string): Promise<RecordingRecord | undefined> {
    return this.db.recordings.get(id);
  }

  /** The blobs for the given ids; ids without a recording are left out. */
  async blobs(ids: readonly string[]): Promise<Map<string, Blob>> {
    if (!ids.length) return new Map();
    const records = await this.db.recordings.bulkGet([...ids]);
    return new Map(
      records.flatMap((record) => (record ? [[record.id, record.blob] as const] : [])),
    );
  }

  /** Deletes recordings no board, scale or story refers to; ones that are still used are kept. */
  async deleteUnreferenced(ids: Iterable<string | undefined>): Promise<void> {
    const wanted = [...ids].filter((id): id is string => !!id);
    if (!wanted.length) return;
    await this.db.transaction('rw', recordingCleanupTables(this.db), () =>
      deleteUnreferencedRecordings(this.db, wanted),
    );
  }

  /** Deletes recordings unconditionally. Only for ones that were never saved anywhere. */
  async delete(...ids: (string | undefined)[]): Promise<void> {
    const real = ids.filter((id): id is string => !!id);
    if (real.length) await this.db.recordings.bulkDelete(real);
  }

  /** Deletes day-old recordings that no board, scale or story refers to (see the cleanup module). */
  sweepOrphans(now?: number): Promise<string[]> {
    return sweepOrphanRecordings(this.db, now, undefined, this.protectedClips());
  }

  private readonly holders = new Map<object, ReadonlySet<string>>();

  /**
   * An editor of this tab says which clips it holds in memory without a saved owner (the scale
   * editor keeps the levels it cut off, so raising the level count again brings them back). The
   * sweep skips them. Call it again with the new set to change it and with none to let go.
   */
  protectClips(holder: object, ids: Iterable<string | undefined>): void {
    const clips = new Set([...ids].filter((id): id is string => !!id));
    if (clips.size) this.holders.set(holder, clips);
    else this.holders.delete(holder);
  }

  private protectedClips(): string[] {
    return [...this.holders.values()].flatMap((clips) => [...clips]);
  }

  /**
   * Runs the orphan sweep right at start-up, but only when this is the only open tab, and takes
   * a place among the open tabs for as long as this one lives. Housekeeping: nothing here waits,
   * throws or reports. It does not block start-up (the caller never awaits it).
   *
   * - Every tab holds the shared Web Lock {@link SWEEP_LOCK_NAME} until it is closed.
   * - The sweep asks for the same lock exclusively, `ifAvailable`: it is granted only when no tab
   *   holds it, and it never waits for one. So the sweep either runs now, before this tab has
   *   shown anything an editor could hold a clip in, or not at all in this tab. In-tab editors
   *   that already hold clips are covered by {@link protectClips}.
   * - This tab's own shared lock is requested while the exclusive one is still held, so it is
   *   queued right behind it and granted the moment the sweep ends: no other tab can sweep in
   *   between, and a tab that starts during the sweep finds the lock taken.
   * - Where Web Locks do not exist there is no way to know about other tabs, so nothing is swept.
   */
  sweepOrphansAtStartup(locks: LockManager | undefined = globalThis.navigator?.locks): void {
    if (!locks) return;
    const stay = () =>
      locks
        .request(SWEEP_LOCK_NAME, { mode: 'shared' }, () => new Promise<never>(() => undefined))
        .catch(() => undefined);
    try {
      locks
        .request(SWEEP_LOCK_NAME, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
          void stay();
          if (!lock) return;
          try {
            await this.sweepOrphans();
          } catch {
            // Housekeeping: a failed sweep is simply tried again at the next start.
          }
        })
        .catch(() => undefined);
    } catch {
      // A browser that refuses the request (an insecure context, for example).
    }
  }
}
