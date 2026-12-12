import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { vocabularyPicture } from '../activities/activity-config';
import { GamePictures } from './game-pictures';

describe('GamePictures', () => {
  it('waits for the first selection before trimming old cached pictures', async () => {
    const apple = vocabularyPicture('word:яблуко')!;
    const oldest = { url: apple.imageUrl };
    const others = Array.from({ length: 160 }, (_, i) => ({ url: 'old-' + i }));
    const cache = {
      keys: vi.fn().mockResolvedValue([oldest, ...others]),
      delete: vi.fn().mockResolvedValue(true),
      match: vi.fn().mockResolvedValue({ blob: () => new Blob() }),
    };
    const open = vi.fn().mockResolvedValue(cache);
    vi.stubGlobal('caches', { open });
    try {
      TestBed.configureTestingModule({
        providers: [GamePictures, { provide: SymbolLibraryService, useValue: {} }],
      });
      const loader = TestBed.inject(GamePictures);
      await Promise.resolve();
      expect(cache.keys).not.toHaveBeenCalled();
      loader.select([['word:яблуко']]);
      await vi.waitFor(() => expect(loader.records().get('word:яблуко')).toBeTruthy());
      expect(cache.delete.mock.calls).toEqual([[others[0]]]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shares six slots across groups and keeps completed and pending picks across edits', async () => {
    const requests = new Map<string, (picture: SymbolRecord) => void>();
    const get = vi.fn(
      (key: string) => new Promise<SymbolRecord>((resolve) => requests.set(key, resolve)),
    );
    TestBed.configureTestingModule({
      providers: [GamePictures, { provide: SymbolLibraryService, useValue: { get } }],
    });
    const loader = TestBed.inject(GamePictures);
    const first = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    loader.select([first, ['x', 'y']]);
    expect(Array.from(requests.keys())).toEqual(['a', 'x', 'b', 'y', 'c', 'd']);
    const apple = vocabularyPicture('word:яблуко')!;
    requests.get('a')!(apple);
    await vi.waitFor(() => expect(requests.has('e')).toBe(true));
    expect(loader.records().get('a')).toBe(apple);
    loader.select([['a', 'b', 'new']]);
    expect(get).toHaveBeenCalledTimes(7);
    for (const resolve of requests.values()) resolve(apple);
    await vi.waitFor(() => expect(requests.has('new')).toBe(true));
    requests.get('new')!(apple);
    await vi.waitFor(() => expect(loader.records().size).toBe(3));
    expect(Array.from(loader.records().keys())).toEqual(['a', 'b', 'new']);
    expect(get).toHaveBeenCalledTimes(8);
  });

  it('retries failed picks without loading successful ones again', async () => {
    const apple = vocabularyPicture('word:яблуко')!;
    const get = vi
      .fn()
      .mockResolvedValueOnce(apple)
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue(apple);
    TestBed.configureTestingModule({
      providers: [GamePictures, { provide: SymbolLibraryService, useValue: { get } }],
    });
    const loader = TestBed.inject(GamePictures);
    loader.select([['first', 'second']]);
    await vi.waitFor(() => expect(loader.records().get('second')).toBeNull());
    loader.select([['first', 'second']]);
    await vi.waitFor(() => expect(loader.records().get('second')).toBe(apple));
    expect(get.mock.calls).toEqual([['first'], ['second'], ['second']]);
  });
});
