import { TestBed } from '@angular/core/testing';
import { SymbolSearchService } from './symbol-search.service';
import { VOCABULARY_LOADER } from './vocabulary.service';

const vocabulary = [
  { uk: 'водоспад', en: ['waterfall'], arasaacId: 3 },
  { uk: 'пити', aliases: ['вода'], en: ['drink', 'water'], arasaacId: 2 },
  { uk: 'вода', en: ['water'], arasaacId: 1 },
  { uk: 'вода з лимоном', en: ['lemon water', 'lemon'], arasaacId: 4 },
  { uk: 'м’яч', aliases: ['грати мʼячем'], en: ['ball'], arasaacId: 5 },
  { uk: 'я', en: ['I'], arasaacId: 6 },
  { uk: 'так', aliases: ['я'], en: ['yes'], arasaacId: 7 },
  { uk: 'їсти', en: ['eat'], arasaacId: 8 },
];

function hit(id: number, ...keywords: string[]) {
  return { _id: id, keywords: keywords.map((keyword) => ({ keyword })) };
}

function key(url: RequestInfo | URL) {
  return decodeURIComponent(String(url).split('/pictograms/')[1]);
}

describe('SymbolSearchService', () => {
  let service: SymbolSearchService;
  const request = vi.fn<typeof fetch>();
  const loadDictionary = vi.fn(async () => vocabulary);
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      request.mockReset().mockImplementation(async () => Response.json([])),
    );
    TestBed.overrideProvider(VOCABULARY_LOADER, { useValue: loadDictionary.mockReset() });
    service = TestBed.inject(SymbolSearchService);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ranks pins, native and mapped hits, caps translations and skips raw Cyrillic English search', async () => {
    request.mockImplementation(async (url) => {
      switch (key(url)) {
        case 'uk/search/ВОДА':
          return Response.json([
            hit(1, 'рідина'),
            hit(6, 'напій', 'ВОДА З ЛЬОДОМ'),
            hit(9, 'ПИТИ ВОДА', 'ВоДа'),
          ]);
        case 'en/search/water':
          await new Promise((resolve) => setTimeout(resolve, 0));
          return Response.json([hit(6, 'water'), hit(10, 'water')]);
        case 'en/search/drink':
          return Response.json([hit(10, 'drink'), hit(11, 'drink')]);
        default:
          return Response.json([]);
      }
    });
    const { results, partial } = await service.search(' ВОДА  ', undefined, { skin: 'white' });
    expect(partial).toBe(false);
    expect(request.mock.calls.map(([url]) => key(url))).toEqual([
      'uk/search/ВОДА',
      'en/search/water',
      'en/search/drink',
      'en/search/lemon water',
    ]);
    expect(
      results.map(({ arasaacId, labelUk, matchedBy }) => [arasaacId, labelUk, matchedBy]),
    ).toEqual([
      [1, 'вода', 'pinned'],
      [2, 'пити', 'pinned'],
      [4, 'вода з лимоном', 'pinned'],
      [6, 'вода з льодом', 'uk'],
      [9, 'вода', 'uk'],
      // Translated hits stay unlabelled unless the dictionary pins that picture.
      [10, '', 'mapped'],
      [11, '', 'mapped'],
    ]);
    expect(results.every((result) => result.imageUrl.includes('skin=white'))).toBe(true);
  });

  it('uses raw English for Latin queries, labelling only pinned pictures', async () => {
    request
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([hit(5, 'ball'), hit(20, 'water')]));
    expect((await service.search('water')).results).toMatchObject([
      { arasaacId: 5, matchedBy: 'en', labelUk: 'м’яч' },
      { arasaacId: 20, matchedBy: 'en', labelUk: '' },
    ]);
  });

  it.each(["м'яч", 'МʼЯЧ', 'м’яч', 'м`яч', 'м‘яч', 'м´яч', "грати   м'я"])(
    'normalizes %s only for dictionary matching and preserves the typed native term',
    async (term) => {
      expect((await service.search(term)).results).toMatchObject([
        { arasaacId: 5, labelUk: 'м’яч' },
      ]);
      expect(key(request.mock.calls[0][0])).toBe('uk/search/' + term);
    },
  );

  it('matches decomposed Ukrainian letters without changing the native query', async () => {
    const term = 'їсти'.normalize('NFD');
    expect((await service.search(term)).results[0].arasaacId).toBe(8);
    expect(key(request.mock.calls[0][0])).toBe('uk/search/' + term);
  });

  it('tries every distinct native spelling and finds the modifier-letter apostrophe', async () => {
    request.mockImplementation(async (url) =>
      Response.json(key(url) === 'uk/search/мʼяч' ? [hit(2269, 'МʼЯЧ')] : []),
    );
    const { results } = await service.search("м'яч");
    expect(request.mock.calls.map(([url]) => key(url))).toEqual([
      "uk/search/м'яч",
      'uk/search/м’яч',
      'uk/search/мʼяч',
      'en/search/ball',
    ]);
    expect(results[1]).toMatchObject({ arasaacId: 2269, labelUk: 'мʼяч', matchedBy: 'uk' });
  });

  it('deduplicates native results across straight and curly variants', async () => {
    request.mockImplementation(async (url) =>
      Response.json(key(url) === 'uk/search/пʼять' ? [] : [hit(15, 'П’ЯТЬ')]),
    );
    expect((await service.search('пʼять')).results).toMatchObject([
      { arasaacId: 15, labelUk: 'п’ять' },
    ]);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('only expands prefixes of three or more characters, allowing short exact and alias matches', async () => {
    expect((await service.search('во')).results).toEqual([]);
    expect(request).toHaveBeenCalledOnce();
    expect((await service.search('я')).results.map((hit) => hit.arasaacId)).toEqual([6, 7]);
    expect((await service.search('вод')).results.map((hit) => hit.arasaacId)).toEqual([3, 2, 1, 4]);
  });

  it('stops after 60 unique results including pins', async () => {
    request.mockResolvedValueOnce(
      Response.json(Array.from({ length: 100 }, (_, i) => hit(i + 1, 'вода'))),
    );
    const { results } = await service.search('вода');
    expect(results).toHaveLength(60);
    expect(results.at(-1)?.arasaacId).toBe(60);
    expect(request).toHaveBeenCalledOnce();
  });

  it('keeps ARASAAC hits when the dictionary fails and retries it on the next search', async () => {
    loadDictionary.mockRejectedValueOnce(new Error('chunk unavailable'));
    request.mockResolvedValueOnce(Response.json([hit(20, 'вода')]));
    expect(await service.search('вода')).toMatchObject({
      partial: true,
      results: [{ arasaacId: 20, matchedBy: 'uk' }],
    });
    const retry = await service.search('вода');
    expect(retry.partial).toBe(false);
    expect(retry.results[0]).toMatchObject({ arasaacId: 1, matchedBy: 'pinned' });
    expect(loadDictionary).toHaveBeenCalledTimes(2);
  });

  it('returns pins with a partial flag when offline', async () => {
    request.mockRejectedValue(new TypeError('offline'));
    const { results, partial } = await service.search('вода');
    expect(partial).toBe(true);
    expect(results.map((hit) => hit.arasaacId)).toEqual([1, 2, 4]);
  });

  it('keeps native and successful sibling hits when one mapped term returns 503', async () => {
    request
      .mockResolvedValueOnce(Response.json([hit(20, 'вода')]))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json([hit(21, 'drink')]));
    const { results, partial } = await service.search('вода');
    expect(partial).toBe(true);
    expect(results.map((hit) => hit.arasaacId)).toEqual([1, 2, 4, 20, 21]);
  });

  it('preserves native hits when the raw English stage fails', async () => {
    request
      .mockResolvedValueOnce(Response.json([hit(12, 'тест')]))
      .mockRejectedValueOnce(new TypeError('offline'));
    expect(await service.search('test')).toMatchObject({
      partial: true,
      results: [{ arasaacId: 12 }],
    });
  });

  it('does no work for blank and pre-cancelled requests', async () => {
    expect(await service.search('   ')).toEqual({ results: [], partial: false });
    await expect(service.search('вода', AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('rethrows AbortError even without an explicit signal', async () => {
    const error = new DOMException('cancelled', 'AbortError');
    request.mockRejectedValueOnce(error);
    await expect(service.search('вода')).rejects.toBe(error);
    expect(request).toHaveBeenCalledOnce();
  });

  it('passes cancellation to fetch and skips the remaining stages', async () => {
    const controller = new AbortController();
    request.mockImplementationOnce(async (_url, options) => {
      expect(options?.signal).toBe(controller.signal);
      controller.abort();
      return Response.json([]);
    });
    await expect(service.search('вода', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
