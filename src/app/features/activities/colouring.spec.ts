import { describe, expect, it } from 'vitest';
import { canColour, chunk, lineArtUrl } from './colouring';

const arasaac = (sourceId: string, imageUrl?: string) => ({
  source: 'arasaac' as const,
  sourceId,
  imageUrl,
});

describe('line art for colouring pages', () => {
  it('asks ARASAAC for the outline version of the pictogram', () => {
    const url = new URL(
      lineArtUrl(arasaac('2277', 'https://static.arasaac.org/pictograms/2277/2277_500.png'))!,
    );
    expect(url.origin + url.pathname).toBe('https://api.arasaac.org/v1/pictograms/2277');
    expect(url.searchParams.get('color')).toBe('false');
    expect(url.searchParams.get('download')).toBe('false');
    expect(url.searchParams.has('skin')).toBe(false);
  });

  it('keeps the skin and hair variant of the saved picture', () => {
    const saved = 'https://api.arasaac.org/v1/pictograms/6061?skin=black&hair=red&download=false';
    const url = new URL(lineArtUrl(arasaac('6061', saved))!);
    expect(url.searchParams.get('skin')).toBe('black');
    expect(url.searchParams.get('hair')).toBe('red');
    expect(url.searchParams.get('color')).toBe('false');
  });

  it('has no outline for photos or for ids that are not numbers', () => {
    expect(lineArtUrl({ source: 'photo', sourceId: '', imageUrl: undefined })).toBeUndefined();
    expect(lineArtUrl(arasaac('2277/../x'))).toBeUndefined();
    expect(lineArtUrl(arasaac(''))).toBeUndefined();
    expect(canColour({ source: 'photo' })).toBe(false);
    expect(canColour({ source: 'arasaac' })).toBe(true);
  });

  it('works without a saved image URL', () => {
    expect(lineArtUrl(arasaac('5'))).toBe(
      'https://api.arasaac.org/v1/pictograms/5?color=false&download=false',
    );
  });
});

describe('chunk', () => {
  it('fills sheets in order and leaves the last one short', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([1, 2, 3, 4], 4)).toEqual([[1, 2, 3, 4]]);
    expect(chunk([], 4)).toEqual([]);
  });
});
