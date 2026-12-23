import type { SymbolRecord } from './models';

/**
 * A copy of `blob` that no longer depends on the database.
 *
 * In Safari a Blob read from IndexedDB is a file on disk. It goes away when its record is deleted,
 * and writing that same Blob back can lose the file for good: the record stays, and the picture in
 * it can never be read again. So a Blob that came out of the database is stored again, or kept
 * past its record, only as such a copy.
 *
 * Rejects when the file is gone. Inside a transaction wrap the call in `Dexie.waitFor`.
 */
export async function inMemory(blob: Blob): Promise<Blob> {
  return new Blob([await blob.arrayBuffer()], { type: blob.type });
}

/**
 * The picture of `record` in memory, or nothing when it has none or its file is gone. Never
 * rejects, so that one lost photo does not stop a task over many. A record read a while ago may
 * have been written again since, which replaces the file: `reload` gives its present state.
 */
export async function readablePicture(
  record: Pick<SymbolRecord, 'id' | 'imageBlob'>,
  reload: (id: string) => PromiseLike<SymbolRecord | undefined>,
): Promise<Blob | undefined> {
  if (!record.imageBlob) return undefined;
  try {
    return await inMemory(record.imageBlob);
  } catch {
    try {
      const { imageBlob } = (await reload(record.id)) ?? {};
      return imageBlob && (await inMemory(imageBlob));
    } catch {
      return undefined;
    }
  }
}
