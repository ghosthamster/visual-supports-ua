/** A teacher's own voice recording, kept on this device (never in share links). */
export interface RecordingRecord {
  id: string;
  blob: Blob;
  /** MIME type without codec parameters, e.g. `audio/webm`. */
  mimeType: string;
  durationMs: number;
  createdAt: number;
}

/** One recording is at most this long (the recorder stops itself). */
export const MAX_RECORDING_MS = 10_000;
/** A recording larger than this is rejected when saving and when importing a backup. */
export const MAX_RECORDING_BYTES = 1_500_000;
/** Backups carry at most this many bytes of recordings in total. */
export const MAX_BACKUP_RECORDING_BYTES = 40_000_000;

const AUDIO_TYPE = /^audio\/(?:webm|ogg|mp4|mpeg|wav|x-wav|aac)$/;

export function isAudioMimeType(type: unknown): type is string {
  return typeof type === 'string' && AUDIO_TYPE.test(type);
}

/** `audio/webm;codecs=opus` → `audio/webm`. */
export function baseMimeType(type: string): string {
  return type.split(';')[0].trim().toLowerCase();
}

export function validRecordingMeta(record: Partial<RecordingRecord>): boolean {
  return (
    typeof record.id === 'string' &&
    !!record.id &&
    isAudioMimeType(record.mimeType) &&
    typeof record.durationMs === 'number' &&
    Number.isFinite(record.durationMs) &&
    record.durationMs >= 0 &&
    record.durationMs <= MAX_RECORDING_MS + 2000 &&
    typeof record.createdAt === 'number' &&
    Number.isFinite(record.createdAt)
  );
}

/** Ids of the recordings a board or scale refers to. */
export function recordingIdsOf(items: readonly ({ recordingId?: string } | null | undefined)[]) {
  return [...new Set(items.flatMap((item) => (item?.recordingId ? [item.recordingId] : [])))];
}
