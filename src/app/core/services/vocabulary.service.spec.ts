import { TestBed } from '@angular/core/testing';
import type { VocabularyEntry } from '../../data/vocabulary-uk';
import { VOCABULARY_LOADER, VocabularyService } from './vocabulary.service';

const entries: VocabularyEntry[] = [{ uk: 'вода', en: ['water'], arasaacId: 1, category: 'food' }];

describe('VocabularyService', () => {
  function create(loader: () => Promise<readonly VocabularyEntry[]>) {
    TestBed.configureTestingModule({
      providers: [{ provide: VOCABULARY_LOADER, useValue: loader }],
    });
    return TestBed.inject(VocabularyService);
  }

  it('does not load anything until asked, and loads once for every caller', async () => {
    const loader = vi.fn(async () => entries);
    const service = create(loader);
    expect(loader).not.toHaveBeenCalled();
    expect(service.entries()).toBeNull();

    const [a, b] = await Promise.all([service.load(), service.load()]);
    expect(a).toBe(entries);
    expect(b).toBe(entries);
    await service.load();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(service.entries()).toBe(entries);
    expect(service.loadFailed()).toBe(false);
  });

  it('reports a failed load and retries on the next request', async () => {
    const loader = vi
      .fn<() => Promise<readonly VocabularyEntry[]>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(entries);
    const service = create(loader);

    await expect(service.load()).rejects.toThrow('offline');
    expect(service.loadFailed()).toBe(true);
    expect(service.entries()).toBeNull();

    await expect(service.load()).resolves.toBe(entries);
    expect(service.loadFailed()).toBe(false);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
