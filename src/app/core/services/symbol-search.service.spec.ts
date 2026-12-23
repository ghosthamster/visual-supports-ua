import { TestBed } from '@angular/core/testing';
import { ARASAAC_TIMEOUT_MS } from './arasaac-client';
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

  it('waits for a stalled ARASAAC once, not for every lookup of the search', async () => {
    vi.useFakeTimers();
    try {
      request.mockImplementation(
        (_url, init) =>
          new Promise((_, reject) =>
            init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)),
          ),
      );
      const search = service.search('вода');
      await vi.advanceTimersByTimeAsync(ARASAAC_TIMEOUT_MS);
      const { results, partial } = await search;
      expect(partial).toBe(true);
      expect(results.map((r) => r.arasaacId)).toContain(1);
      expect(request).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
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
      .mockResolvedValueOnce(Response.json([hit(5, 'water ball'), hit(20, 'water')]));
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
    expect((await service.search('вод')).results.map((hit) => hit.arasaacId)).toEqual([1, 3, 4, 2]);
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
      expect(options?.signal?.aborted).toBe(false);
      controller.abort();
      expect(options?.signal?.aborted).toBe(true);
      return Response.json([]);
    });
    await expect(service.search('вода', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  describe('relevance', () => {
    interface Entry {
      uk: string;
      aliases?: string[];
      en: string[];
      arasaacId: number;
    }
    type Hit = ReturnType<typeof hit>;

    /** Runs a search against a tiny dictionary and canned ARASAAC responses, returning picture ids. */
    async function ids(query: string, entries: Entry[], api: Record<string, Hit[]> = {}) {
      loadDictionary.mockResolvedValue(entries);
      request.mockImplementation(async (url) => Response.json(api[key(url)] ?? []));
      return (await service.search(query)).results.map((result) => result.arasaacId);
    }

    it('книга: books first, then related books, never fairy-tale characters', async () => {
      const entries: Entry[] = [
        { uk: 'книга', aliases: ['книжка', 'книги'], en: ['book', 'books'], arasaacId: 25191 },
        { uk: 'книгарня', en: ['bookshop'], arasaacId: 2941 },
        { uk: 'гном', en: ['gnome'], arasaacId: 5450 },
      ];
      const api = {
        'en/search/book': [
          hit(25191, 'book'),
          hit(2450, 'book'),
          hit(2932, 'magician'),
          hit(5450, 'gnome', 'dwarf'),
          hit(3401, 'comic', 'comic book'),
        ],
        'en/search/books': [
          hit(6641, 'books'),
          hit(33963, 'Universal Decimal Classification', 'child books'),
        ],
        'en/search/bookshop': [hit(2941, 'bookshop')],
      };
      const expected = [25191, 2941, 2450, 3401, 6641, 33963];
      expect(await ids('книга', entries, api)).toEqual(expected);
      // Inflected and diminutive forms reach the same pictures.
      expect(await ids('книги', entries, api)).toEqual(expected.filter((id) => id !== 2941));
      expect(await ids('книжка', entries, api)).toEqual(expected.filter((id) => id !== 2941));
    });

    it('їсти: ignores "to" in the English term and drops unrelated food', async () => {
      const entries: Entry[] = [
        { uk: 'їсти', en: ['to eat'], arasaacId: 1 },
        { uk: 'вечеряти', aliases: ['їсти вечерю'], en: ['dine'], arasaacId: 2 },
      ];
      const api = {
        'en/search/to eat': [
          hit(10, 'eat', 'have'),
          hit(11, 'self-service', 'all-you-can-eat'),
          hit(12, 'eat a snack'),
          hit(13, 'chocolate'),
        ],
      };
      expect(await ids('їсти', entries, api)).toEqual([1, 2, 10, 11, 12]);
    });

    it('школа: keeps school keywords found only by the same entry’s alternative translation', async () => {
      const entries: Entry[] = [
        { uk: 'школа', en: ['school', 'school building'], arasaacId: 3082 },
      ];
      const api = {
        'en/search/school': [hit(6454, 'school'), hit(34248, 'bilingual school')],
        'en/search/school building': [
          hit(2317, 'house'),
          hit(34153, 'school supplies'),
          hit(36285, 'school table', 'school desk'),
          hit(9, 'building'),
        ],
      };
      expect(await ids('школа', entries, api)).toEqual([3082, 6454, 34248, 34153, 36285]);
    });

    it('пити: rejects a shared three-letter stem with an unrelated long ending', async () => {
      const entries: Entry[] = [{ uk: 'пити', en: ['drink'], arasaacId: 2276 }];
      const api = {
        'uk/search/пити': [hit(1, 'питання'), hit(2, 'пити воду')],
        'en/search/drink': [hit(3, 'drink'), hit(4, 'drinking water')],
      };
      expect(await ids('пити', entries, api)).toEqual([2276, 2, 3, 4]);
    });

    it('мама: promotes a later keyword match and caps the remaining loose hits at 60 total', async () => {
      const entries: Entry[] = [{ uk: 'мама', en: ['mother'], arasaacId: 31148 }];
      const api = {
        'uk/search/мама': Array.from({ length: 100 }, (_, i) => hit(i + 1, 'інше')),
        'en/search/mother': [hit(2, 'mother')],
      };
      expect(await ids('мама', entries, api)).toEqual([
        31148,
        2,
        1,
        ...Array.from({ length: 57 }, (_, i) => i + 3),
      ]);
    });

    it('я: recognizes I in contractions without matching arbitrary words starting with i', async () => {
      const entries: Entry[] = [{ uk: 'я', en: ['I'], arasaacId: 6632 }];
      const api = {
        'en/search/I': [
          hit(1, 'ice'),
          hit(2617, 'I'),
          hit(7171, 'I need help'),
          hit(32820, 'I am ready'),
          hit(38361, 'sorry', 'I’m sorry!'),
        ],
      };
      expect(await ids('я', entries, api)).toEqual([6632, 2617, 7171, 32820, 38361]);
    });

    it.each(['battery', 'batteries'])(
      'keeps both singular and plural hits for %s',
      async (term) => {
        const api = {
          ['en/search/' + term]: [
            hit(3141, 'batteries'),
            hit(8320, 'electric battery'),
            hit(23823, 'battery'),
            hit(21553, 'batteries container'),
            hit(1, 'butter'),
          ],
        };
        expect(await ids(term, [], api)).toEqual([3141, 8320, 23823, 21553]);
      },
    );

    it('туалет: matches every word of a phrase, so "toilet paper" does not pull in any toilet', async () => {
      const entries: Entry[] = [
        { uk: 'туалет', en: ['toilet'], arasaacId: 1 },
        { uk: 'туалетний папір', en: ['toilet paper'], arasaacId: 2 },
      ];
      const api = {
        'en/search/toilet': [
          hit(1, 'toilet'),
          hit(5, 'toilet', 'bathroom'),
          hit(6, 'bathroom', 'toilet'),
          hit(8, 'chocolate'),
        ],
        'en/search/toilet paper': [
          hit(2, 'toilet paper'),
          hit(7, 'sit on the toilet'),
          hit(9, 'toilet', 'paper'),
        ],
      };
      expect(await ids('туалет', entries, api)).toEqual([1, 2, 5, 6]);
    });

    it("м'яч: the word first, closest word forms next, then other balls", async () => {
      const entries: Entry[] = [
        { uk: 'м’яч для регбі', en: ['rugby ball'], arasaacId: 3 },
        { uk: 'м’ячик', en: ['small ball'], arasaacId: 2 },
        { uk: 'м’яч', en: ['ball'], arasaacId: 1 },
      ];
      const api = {
        'en/search/ball': [hit(4, 'ball', 'beach ball'), hit(5, 'football boots')],
      };
      expect(await ids("м'яч", entries, api)).toEqual([1, 2, 3, 4]);
    });

    it('одяг: single-word forms come before phrases', async () => {
      const entries: Entry[] = [
        { uk: 'одягати шапку', en: ['put on a hat'], arasaacId: 3 },
        { uk: 'одягнутися', en: ['get dressed'], arasaacId: 2 },
        { uk: 'одяг', en: ['clothes'], arasaacId: 1 },
      ];
      expect(await ids('одяг', entries)).toEqual([1, 2, 3]);
    });

    it('гуляти: an alias finds the entry and a phrase term keeps its content words together', async () => {
      const entries: Entry[] = [
        { uk: 'прогулянка', aliases: ['гуляти'], en: ['go for a walk', 'stroll'], arasaacId: 1 },
      ];
      const api = {
        'en/search/go for a walk': [
          hit(10, 'stroll', 'go for a walk'),
          hit(11, 'walk with a walker'),
          hit(12, 'walk'),
        ],
        'en/search/stroll': [hit(13, 'stroll'), hit(14, 'saunter', 'stroll')],
      };
      expect(await ids('гуляти', entries, api)).toEqual([1, 10, 13, 14]);
    });

    it('спати: loose matches are kept, but after the relevant ones, when little else is found', async () => {
      const entries: Entry[] = [{ uk: 'сон', aliases: ['спати'], en: ['sleep'], arasaacId: 1 }];
      const api = { 'en/search/sleep': [hit(6, 'gym mat'), hit(5, 'sleep')] };
      expect(await ids('спати', entries, api)).toEqual([1, 5, 6]);
    });

    it('keeps Ukrainian inflections of an ARASAAC keyword, and a loose hit when it is all there is', async () => {
      const api = { 'uk/search/книжки': [hit(8, 'гном'), hit(7, 'книжка')] };
      expect(await ids('книжки', [], api)).toEqual([7, 8]);
    });

    it('keeps Ukrainian endings across apostrophe variants', async () => {
      const api = {
        'uk/search/сім’ї': [hit(1, 'будинок'), hit(2, 'сімʼя')],
        'uk/search/м': [hit(3, 'мʼяч'), hit(4, 'м')],
      };
      expect(await ids('сім’ї', [], api)).toEqual([2, 1]);
      expect(await ids('м', [], api)).toEqual([4, 3]);
    });
  });
});
