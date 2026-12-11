import { describe, expect, it } from 'vitest';
import { CARD_SIZE_SPECS, paginateCards } from './card-sets.print';

function makeCards(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `card-${i + 1}`);
}

describe('card-sets.print pagination', () => {
  it('returns an empty list when there are no cards', () => {
    expect(paginateCards([], 'S')).toEqual([]);
    expect(paginateCards([], 'M')).toEqual([]);
    expect(paginateCards([], 'L')).toEqual([]);
  });

  it('matches A4 grid capacities S=24 (4x6), M=12 (3x4), L=6 (2x3)', () => {
    expect(CARD_SIZE_SPECS.S).toMatchObject({ cols: 4, rows: 6, perSheet: 24 });
    expect(CARD_SIZE_SPECS.M).toMatchObject({ cols: 3, rows: 4, perSheet: 12 });
    expect(CARD_SIZE_SPECS.L).toMatchObject({ cols: 2, rows: 3, perSheet: 6 });
  });

  it('fits an exact full page onto 1 sheet without trailing blank pages', () => {
    const pagesM = paginateCards(makeCards(12), 'M');
    expect(pagesM).toHaveLength(1);
    expect(pagesM[0]).toMatchObject({
      pageIndex: 0,
      pageCount: 1,
      cols: 3,
      rows: 4,
    });
    expect(pagesM[0]?.cards).toHaveLength(12);
  });

  it('paginates overflow onto additional sheets preserving order', () => {
    const pagesM = paginateCards(makeCards(13), 'M');
    expect(pagesM).toHaveLength(2);
    expect(pagesM[0]?.cards).toHaveLength(12);
    expect(pagesM[1]?.cards).toEqual(['card-13']);
    expect(pagesM[1]).toMatchObject({ pageIndex: 1, pageCount: 2, cols: 3, rows: 4 });

    const pagesL = paginateCards(makeCards(12), 'L');
    expect(pagesL).toHaveLength(2);
    expect(pagesL[0]?.cards).toHaveLength(6);
    expect(pagesL[1]?.cards).toHaveLength(6);

    const pagesS = paginateCards(makeCards(25), 'S');
    expect(pagesS).toHaveLength(2);
    expect(pagesS[0]?.cards).toHaveLength(24);
    expect(pagesS[1]?.cards).toEqual(['card-25']);
  });
});
