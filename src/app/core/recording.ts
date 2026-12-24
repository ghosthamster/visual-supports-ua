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
/** Minimum clip size for both local storage and backups. */
export const MIN_RECORDING_BYTES = 1024;
/** A saved or imported recording may overshoot the 10 s limit by this much (timer jitter). */
export const RECORDING_DURATION_TOLERANCE_MS = 500;
/** Backups carry at most this many bytes of recordings in total. */
export const MAX_BACKUP_RECORDING_BYTES = 40_000_000;
/** A backup file larger than this is refused before it is read into memory. */
export const MAX_BACKUP_FILE_BYTES = 250_000_000;

const AUDIO_TYPE = /^audio\/(?:webm|ogg|mp4|mpeg|wav|x-wav|aac)$/;

export function isAudioMimeType(type: unknown): type is string {
  return typeof type === 'string' && AUDIO_TYPE.test(type);
}

/** `audio/webm;codecs=opus` → `audio/webm`. */
export function baseMimeType(type: string): string {
  return type.split(';')[0].trim().toLowerCase();
}

export function validRecordingSize(bytes: number): boolean {
  return bytes >= MIN_RECORDING_BYTES && bytes <= MAX_RECORDING_BYTES;
}

export function validRecordingMeta(record: Partial<RecordingRecord>): boolean {
  return (
    typeof record.id === 'string' &&
    !!record.id &&
    isAudioMimeType(record.mimeType) &&
    typeof record.durationMs === 'number' &&
    Number.isFinite(record.durationMs) &&
    record.durationMs >= 0 &&
    record.durationMs <= MAX_RECORDING_MS + RECORDING_DURATION_TOLERANCE_MS &&
    typeof record.createdAt === 'number' &&
    Number.isFinite(record.createdAt)
  );
}

/** Ids of the recordings a board, scale or story refers to. */
export function recordingIdsOf(items: readonly ({ recordingId?: string } | null | undefined)[]) {
  return [...new Set(items.flatMap((item) => (item?.recordingId ? [item.recordingId] : [])))];
}

/** Ids of the recordings on a board's cards. */
export function boardRecordingIds(board: {
  items: readonly { recordingId?: string }[];
  reward?: { recordingId?: string };
}): string[] {
  return recordingIdsOf([...board.items, board.reward]);
}

/** The item without its recording; the same object when it has none. */
export function withoutRecording<T extends { recordingId?: string }>(item: T): T {
  if (!('recordingId' in item)) return item;
  const copy = { ...item };
  delete copy.recordingId;
  return copy;
}

/**
 * Whether the first bytes of a file look like audio of the declared (base) MIME type. Guards
 * imported backups against files that merely claim to be audio.
 */
export function bytesMatchMimeType(mimeType: string, head: Uint8Array): boolean {
  const ascii = (from: number, text: string) =>
    head.length >= from + text.length &&
    [...text].every((char, i) => head[from + i] === char.charCodeAt(0));
  switch (baseMimeType(mimeType)) {
    case 'audio/webm':
      return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    case 'audio/ogg':
      return ascii(0, 'OggS');
    case 'audio/mp4':
      return ascii(4, 'ftyp');
    case 'audio/mpeg':
      return ascii(0, 'ID3') || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
    case 'audio/aac':
      return head[0] === 0xff && (head[1] & 0xf0) === 0xf0;
    case 'audio/wav':
    case 'audio/x-wav':
      return ascii(0, 'RIFF') && ascii(8, 'WAVE');
    default:
      return false;
  }
}
