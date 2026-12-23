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
