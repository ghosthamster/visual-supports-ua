import { TestBed } from '@angular/core/testing';
import { ARASAAC_TIMEOUT_MS, ArasaacClient, ArasaacTimeoutError } from './arasaac-client';

describe('ArasaacClient', () => {
  const request = vi.fn<typeof fetch>();
  let client: ArasaacClient;

  beforeEach(() => {
    vi.stubGlobal('fetch', request.mockReset());
    client = TestBed.inject(ArasaacClient);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('encodes the query and extracts just ids and keywords', async () => {
    request.mockResolvedValue(
      Response.json([{ _id: 12, keywords: [{ keyword: 'мити' }, { keyword: 'мити руки' }] }]),
    );
    const signal = new AbortController().signal;
    expect(await client.search('uk', 'мити руки', signal)).toEqual([
      { id: 12, keywords: ['мити', 'мити руки'] },
    ]);
    expect(request).toHaveBeenCalledWith(
      'https://api.arasaac.org/v1/pictograms/uk/search/' + encodeURIComponent('мити руки'),
      { signal: expect.any(AbortSignal) },
    );
  });

  it('treats only a search 404 as no matches', async () => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await client.search('en', 'unknown')).toEqual([]);
    await expect(client.search('en', 'water')).rejects.toThrow('Немає з’єднання з ARASAAC.');
    await expect(client.fetchImageBlob(client.imageUrl(9))).rejects.toThrow('404');
  });

  it('translates network failures and image server errors, without caching failures', async () => {
    request
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(client.search('uk', 'вода')).rejects.toThrow('Немає з’єднання з ARASAAC.');
    expect(await client.search('uk', 'вода')).toEqual([]);
    await expect(client.fetchImageBlob(client.imageUrl(1))).rejects.toThrow(
      'Немає з’єднання з ARASAAC.',
    );
  });

  it('translates a disconnect while reading the body', async () => {
    const response = new Response();
    vi.spyOn(response, 'blob').mockRejectedValue(new TypeError('connection reset'));
    request.mockResolvedValueOnce(response);
    await expect(client.fetchImageBlob(client.imageUrl(9))).rejects.toThrow(
      'Немає з’єднання з ARASAAC.',
    );
  });

  it('passes abort errors through unchanged', async () => {
    const error = new DOMException('cancelled', 'AbortError');
    request.mockRejectedValue(error);
    await expect(client.search('uk', 'вода')).rejects.toBe(error);
    await expect(client.fetchImageBlob(client.imageUrl(1))).rejects.toBe(error);
  });

  describe('a stalled connection', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    /** Like the browser: nothing arrives, and only the request's signal ends the wait. */
    const stall = (signal: AbortSignal) =>
      new Promise<never>((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason)),
      );

    it('gives up on a request that never answers', async () => {
      request.mockImplementation((_url, init) => stall(init!.signal!));
      const image = client.fetchImageBlob(client.imageUrl(1)).catch((error) => error);
      const search = client.search('uk', 'вода').catch((error) => error);
      await vi.advanceTimersByTimeAsync(ARASAAC_TIMEOUT_MS);
      expect(await image).toBeInstanceOf(ArasaacTimeoutError);
      expect(await search).toBeInstanceOf(ArasaacTimeoutError);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('gives up on an answer whose body stops', async () => {
      request.mockImplementation(async (_url, init) => {
        const response = new Response();
        vi.spyOn(response, 'blob').mockImplementation(() => stall(init!.signal!));
        return response;
      });
      const image = client.fetchImageBlob(client.imageUrl(1)).catch((error) => error);
      await vi.advanceTimersByTimeAsync(ARASAAC_TIMEOUT_MS);
      expect(await image).toBeInstanceOf(ArasaacTimeoutError);
    });

    it('lets the caller cancel first, without AbortSignal.any or AbortSignal.timeout', async () => {
      vi.stubGlobal('AbortSignal', { any: undefined, timeout: undefined });
      request.mockImplementation((_url, init) => stall(init!.signal!));
      const caller = new AbortController();
      const image = client.fetchImageBlob(client.imageUrl(1), caller.signal).catch((e) => e);
      caller.abort();
      expect(await image).toMatchObject({ name: 'AbortError' });
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it('rejects non-image responses', async () => {
    request.mockResolvedValue(Response.json({ error: 'no image' }));
    await expect(client.fetchImageBlob(client.imageUrl(1))).rejects.toThrow('не є зображенням');
  });

  it('caches successful and missing responses per language and evicts the least recently used', async () => {
    request
      .mockImplementation(async () => Response.json([]))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    await client.search('uk', '1');
    for (let i = 1; i < 100; i++) await client.search('en', String(i));
    expect(request).toHaveBeenCalledTimes(100);
    await client.search('uk', '1');
    await client.search('en', '100');
    await client.search('uk', '1');
    expect(request).toHaveBeenCalledTimes(101);
    await client.search('en', '1');
    expect(request).toHaveBeenCalledTimes(102);
    await expect(client.search('uk', '1', AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('uses static PNGs by default and builds variant URLs', () => {
    expect(client.imageUrl(42)).toBe('https://static.arasaac.org/pictograms/42/42_500.png');
    expect(client.imageUrl(42, { resolution: 300 })).toContain('42_300.png');
    expect(client.imageUrl(42, { skin: 'black', hair: 'gray' })).toBe(
      'https://api.arasaac.org/v1/pictograms/42?skin=black&hair=gray&download=false',
    );
    expect(client.imageUrl(42, { hair: 'red', resolution: 500 })).toContain(
      '?hair=red&resolution=500&download=false',
    );
  });

  it('returns the downloaded image as a blob', async () => {
    request.mockResolvedValue(new Response('bytes', { headers: { 'Content-Type': 'image/png' } }));
    const blob = await client.fetchImageBlob(client.imageUrl(12));
    expect(blob.type).toBe('image/png');
    expect(await blob.text()).toBe('bytes');
  });
});
