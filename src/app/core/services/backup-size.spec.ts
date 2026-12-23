import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import { MAX_BACKUP_FILE_BYTES } from '../recording';
import { BackupService, RecordingExportError } from './backup.service';
import { RecordingRepository } from './recording-repository';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';
import { imageBlob } from '../testing/image-fixtures';

describe('serialized backup size', () => {
  let db: AppDb;
  let service: BackupService;
  beforeEach(async () => {
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    // Simulate a large JSON file without allocating hundreds of MB. Keep binary sizes real.
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!.get!;
    vi.spyOn(Blob.prototype, 'size', 'get').mockImplementation(function (this: Blob) {
      return (
        size.call(this) + (this.type === 'application/json' ? MAX_BACKUP_FILE_BYTES - 4000 : 0)
      );
    });
    db = setupTestDb();
    service = TestBed.inject(BackupService);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  const photo = (size: number) => ({
    id: 'photo:1',
    source: 'photo' as const,
    sourceId: '',
    labelUk: 'Фото',
    attribution: '',
    keywords: [],
    imageBlob: imageBlob('image/jpeg', new Uint8Array(size)),
  });

  it('counts base64, JSON metadata and UTF-8 bytes, even without recordings', async () => {
    const record = photo(2400);
    await db.symbols.add(record);
    const file = await service.exportBackup();
    const remaining = MAX_BACKUP_FILE_BYTES - file.size;
    expect(remaining).toBeGreaterThan(0);
    await db.symbols.update(record.id, {
      labelUk: record.labelUk + 'а'.repeat(Math.floor(remaining / 2)) + 'x'.repeat(remaining % 2),
    });
    const exact = await service.exportBackup();
    expect(exact.size).toBe(MAX_BACKUP_FILE_BYTES);
    await service.importBackup(exact, 'replace');
    await db.symbols.update(record.id, { attribution: 'x' });
    await expect(service.exportBackup()).rejects.toThrow('навіть без записів');
    await expect(service.exportBackup({ recordings: 'omit' })).rejects.toThrow(
      'навіть без записів',
    );
  });

  it('offers omission only if the smaller file can be restored', async () => {
    const id = await TestBed.inject(RecordingRepository).add(
      new Blob(['OggS', new Uint8Array(1500)], { type: 'audio/ogg' }),
      1000,
    );
    await TestBed.inject(TalkBoardRepository).create('Дошка', [
      { symbolId: 's', label: 'а', recordingId: id },
    ]);
    await db.symbols.add(photo(1300));
    await expect(service.exportBackup()).rejects.toBeInstanceOf(RecordingExportError);
    const omitted = await service.exportBackup({ recordings: 'omit' });
    expect(await service.inspectBackup(omitted)).toMatchObject({ recordingsOmitted: 1 });
    await db.symbols.put(photo(2900));
    await expect(service.exportBackup()).rejects.toThrow('навіть без записів');
  });

  it('writes exactly the JSON that serializing everything at once would give', async () => {
    const id = await TestBed.inject(RecordingRepository).add(
      new Blob(['OggS', new Uint8Array(1500)], { type: 'audio/ogg' }),
      1000,
    );
    await TestBed.inject(TalkBoardRepository).create('Дошка', [
      { symbolId: 'photo:1', label: 'а "лапки" \\ binary-0', recordingId: id },
    ]);
    // Sizes around a multiple of three bytes cover every base64 padding.
    const sizes = [30, 31, 32];
    await db.symbols.bulkAdd(
      sizes.map((size, i) => ({ ...photo(size), id: `photo:${i}`, labelUk: `"binary-${i}"` })),
    );
    const text = await (await service.exportBackup()).text();
    const backup = JSON.parse(text);
    expect(JSON.stringify(backup)).toBe(text);
    const encoded = await Promise.all(
      (await db.symbols.toArray()).map(async ({ imageBlob: blob }) =>
        btoa(String.fromCharCode(...new Uint8Array(await blob!.arrayBuffer()))),
      ),
    );
    expect(backup.symbols.map((symbol: { imageBase64: string }) => symbol.imageBase64)).toEqual(
      encoded.map((data) => `data:image/jpeg;base64,${data}`),
    );
    expect(backup.recordings[0].audioBase64).toMatch(/^data:audio\/ogg;base64,T2dnUw/);
  });
});
