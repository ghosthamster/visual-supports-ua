import { TestBed } from '@angular/core/testing';
import { ArasaacClient } from './arasaac-client';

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
      { signal },
    );
  });

  it('treats only a search 404 as no matches', async () => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await client.search('en', 'unknown')).toEqual([]);
    await expect(client.search('en', 'water')).rejects.toThrow('503');
    await expect(client.fetchImageBlob(client.imageUrl(9))).rejects.toThrow('404');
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
