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
import { APP_DB } from './app-db';
import { newId } from './record-utils';
import {
  deleteUnreferencedRecordings,
  recordingCleanupTables,
  sweepOrphanRecordings,
} from './recording-cleanup';

/** Wait this long after start so the sweep never competes with the first screen. */
const SWEEP_DELAY_MS = 15_000;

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
    else await this.db.recordings.add(record);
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
    return sweepOrphanRecordings(this.db, now);
  }

  /** Runs {@link sweepOrphans} once, a little after start-up. Errors are ignored: it is housekeeping. */
  sweepOrphansSoon(delayMs = SWEEP_DELAY_MS): void {
    setTimeout(() => {
      this.sweepOrphans().catch(() => undefined);
    }, delayMs);
  }
}
