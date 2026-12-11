import { TestBed } from '@angular/core/testing';
import { setupTestDb } from './test-db';
import type { AppDb } from '../db';
import { ARASAAC_ATTRIBUTION } from '../models';
import { SymbolLibraryService } from './symbol-library.service';
import type { SymbolSearchResult } from './symbol-search.service';

describe('SymbolLibraryService', () => {
  let db: AppDb;
  let library: SymbolLibraryService;
  const pick: SymbolSearchResult = {
    arasaacId: 2248,
    labelUk: 'вода',
    matchedBy: 'pinned',
    imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
  };
  const request = vi.fn<typeof fetch>();
  beforeEach(() => {
    db = setupTestDb();
    library = TestBed.inject(SymbolLibraryService);
    vi.stubGlobal(
      'fetch',
      request.mockReset().mockImplementation(async () => new Response('png')),
    );
  });
  afterEach(async () => {
    library.ngOnDestroy();
    vi.unstubAllGlobals();
    await db.delete();
  });

  it('caches the image, keeps edits on reselection, and refreshes a changed variant', async () => {
    const symbol = await library.save(pick);
    expect(symbol).toMatchObject({
      id: 'arasaac:2248',
      source: 'arasaac',
      sourceId: '2248',
      labelUk: 'вода',
      attribution: ARASAAC_ATTRIBUTION,
      imageUrl: pick.imageUrl,
    });
    expect(await (await library.get(symbol.id))?.imageBlob?.text()).toBe('png');
    await library.rename(symbol.id, 'водичка');
    await library.toggleFavourite(symbol.id);
    const again = await library.save(pick);
    expect(request).toHaveBeenCalledOnce();
    expect(again.labelUk).toBe('водичка');
    expect((await library.favourites()).map((record) => record.id)).toEqual([symbol.id]);
    await library.toggleFavourite(symbol.id);
    expect(await library.favourites()).toEqual([]);
    const updated = await library.save(
      { ...pick, imageUrl: pick.imageUrl + '?skin=white' },
      'пити',
    );
    expect(updated.labelUk).toBe('пити');
    expect(request).toHaveBeenCalledTimes(2);
    expect(await db.symbols.count()).toBe(1);
  });

  it('returns the 20 most recently used records, including photos', async () => {
    const records = Array.from({ length: 22 }, (_, i) => ({
      id: String(i),
      labelUk: 'фото',
      source: 'photo' as const,
      sourceId: '',
      attribution: '',
      keywords: [],
      lastUsedAt: i,
    }));
    await db.symbols.bulkAdd(records);
    await library.touch('0');
    const recent = await library.recent();
    expect(recent).toHaveLength(20);
    expect(recent[0].id).toBe('0');
    expect(recent[1].id).toBe('21');
    expect(recent[19].id).toBe('3');
    expect(await library.photos()).toHaveLength(22);
  });

  it('memoises URLs and releases a replaced blob without revoking its successor', async () => {
    const symbol = await library.save(pick);
    const createObjectURL = vi.fn().mockReturnValueOnce('blob:1').mockReturnValueOnce('blob:2');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    expect(library.objectUrl({ ...symbol, imageBlob: undefined })).toBe(pick.imageUrl);
    expect(library.objectUrl(symbol)).toBe('blob:1');
    expect(library.objectUrl(symbol)).toBe('blob:1');
    const next = { ...symbol, imageBlob: new Blob(['new']) };
    expect(library.objectUrl(next)).toBe('blob:2');
    expect(library.objectUrl(symbol)).toBe('blob:1');
    expect(revokeObjectURL).not.toHaveBeenCalled();
    library.revokeObjectUrl(symbol);
    library.revokeObjectUrl(symbol);
    expect(revokeObjectURL.mock.calls).toEqual([['blob:1']]);
    library.ngOnDestroy();
    expect(revokeObjectURL.mock.calls).toEqual([['blob:1'], ['blob:2']]);
  });
});
