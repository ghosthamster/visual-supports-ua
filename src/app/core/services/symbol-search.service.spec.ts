import { TestBed } from '@angular/core/testing';
import { SEARCH_VOCABULARY, SymbolSearchService } from './symbol-search.service';

const vocabulary = [
  { uk: 'водоспад', en: ['waterfall'], arasaacId: 3 },
  { uk: 'пити', aliases: ['вода'], en: ['drink', 'water'], arasaacId: 2 },
  { uk: 'вода', en: ['water'], arasaacId: 1 },
  { uk: 'вода з лимоном', en: ['lemon water'], arasaacId: 4 },
  { uk: 'м’яч', aliases: ['грати мʼячем'], en: ['ball'], arasaacId: 5 },
];

function hit(id: number, keyword: string) {
  return { _id: id, keywords: [{ keyword }] };
}

describe('SymbolSearchService', () => {
  let service: SymbolSearchService;
  const request = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      request.mockReset().mockImplementation(async () => Response.json([])),
    );
    TestBed.overrideProvider(SEARCH_VOCABULARY, { useValue: vocabulary });
    service = TestBed.inject(SymbolSearchService);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ranks exact, alias and prefix pins, then native, mapped and raw hits without duplicates', async () => {
    const calls: string[] = [];
    request.mockImplementation(async (url) => {
      const key = decodeURIComponent(String(url).split('/pictograms/')[1]);
      calls.push(key);
      switch (key) {
        case 'uk/search/вода':
          return Response.json([hit(1, 'рідина'), hit(6, 'склянка'), hit(7, 'пити воду')]);
        case 'en/search/water':
          await new Promise((resolve) => setTimeout(resolve, 0));
          return Response.json([hit(7, 'water'), hit(8, 'water')]);
        case 'en/search/drink':
          return Response.json([hit(8, 'drink'), hit(9, 'drink')]);
        case 'en/search/вода':
          return Response.json([hit(9, 'drink'), hit(10, 'untranslated'), hit(5, 'ball')]);
        default:
          return Response.json([]);
      }
    });
    const results = await service.search(' ВОДА  ', undefined, { skin: 'white' });
    expect(calls).toEqual([
      'uk/search/вода',
      'en/search/water',
      'en/search/drink',
      'en/search/lemon water',
      'en/search/вода',
    ]);
    expect(
      results.map(({ arasaacId, labelUk, matchedBy }) => [arasaacId, labelUk, matchedBy]),
    ).toEqual([
      [1, 'вода', 'pinned'],
      [2, 'пити', 'pinned'],
      [4, 'вода з лимоном', 'pinned'],
      [6, 'склянка', 'uk'],
      [7, 'вода', 'uk'],
      [8, 'вода', 'mapped'],
      [9, 'пити', 'mapped'],
      [10, '', 'en'],
      [5, 'м’яч', 'en'],
    ]);
    expect(results.every((result) => result.imageUrl.includes('skin=white'))).toBe(true);
  });

  it.each(["м'яч", 'МʼЯЧ', 'м’яч', "грати м'я"])(
    'normalizes apostrophes and aliases in %s',
    async (term) => {
      expect(await service.search(term)).toMatchObject([{ arasaacId: 5, labelUk: 'м’яч' }]);
    },
  );

  it('does no work for blank and pre-cancelled requests', async () => {
    expect(await service.search('   ')).toEqual([]);
    await expect(service.search('вода', AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(request).not.toHaveBeenCalled();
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
