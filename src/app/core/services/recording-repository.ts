import { inject, Injectable } from '@angular/core';
import {
  baseMimeType,
  isAudioMimeType,
  MAX_RECORDING_BYTES,
  type RecordingRecord,
} from '../recording';
import { APP_DB } from './app-db';
import { newId } from './record-utils';

@Injectable({ providedIn: 'root' })
export class RecordingRepository {
  private readonly db = inject(APP_DB);

  /** Stores a new recording and returns its id. */
  async add(blob: Blob, durationMs: number): Promise<string> {
    const mimeType = baseMimeType(blob.type);
    if (!isAudioMimeType(mimeType)) throw new Error('Цей формат запису не підтримується.');
    if (!blob.size) throw new Error('Запис порожній. Спробуйте ще раз.');
    if (blob.size > MAX_RECORDING_BYTES) throw new Error('Запис завеликий. Запишіть коротше.');
    const record: RecordingRecord = {
      id: newId(),
      blob,
      mimeType,
      durationMs: Math.max(0, Math.round(durationMs)),
      createdAt: Date.now(),
    };
    await this.db.recordings.add(record);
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

  async delete(...ids: (string | undefined)[]): Promise<void> {
    const real = ids.filter((id): id is string => !!id);
    if (real.length) await this.db.recordings.bulkDelete(real);
  }
}
