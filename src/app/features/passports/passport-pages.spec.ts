import { describe, expect, it } from 'vitest';
import { emptyPassportSections, type Passport, type PassportItem } from '../../core/passport';
import {
  BAND_MM,
  FIRST_HEADER_MM,
  itemHeightMm,
  PAGE_BODY_MM,
  paginatePassport,
} from './passport-pages';

function passport(sections: Partial<Passport['sections']>): Passport {
  return {
    id: 'p',
    name: 'Марійка',
    age: '',
    photoId: null,
    sections: { ...emptyPassportSections(), ...sections },
    createdAt: 1,
    updatedAt: 1,
  };
}

const items = (count: number, text = 'Тиха гра', symbolId: string | null = 'arasaac:1') =>
  Array.from({ length: count }, (): PassportItem => ({ text, symbolId }));

describe('paginatePassport', () => {
  it('always returns one sheet, even for an empty passport, and skips empty sections', () => {
    expect(paginatePassport(passport({}))).toEqual([{ number: 1, blocks: [] }]);
    const pages = paginatePassport(
      passport({ likes: items(2), dislikes: [{ text: '  ', symbolId: null }] }),
    );
    expect(pages).toHaveLength(1);
    expect(pages[0].blocks.map((block) => block.id)).toEqual(['likes']);
  });

  it('keeps the sections in the agreed order on one sheet when they fit', () => {
    const pages = paginatePassport(
      passport({
        important: items(1, 'Алергія на арахіс', null),
        communication: items(2),
        calming: items(3),
      }),
    );
    expect(pages).toHaveLength(1);
    expect(pages[0].blocks.map((block) => block.id)).toEqual([
      'communication',
      'calming',
      'important',
    ]);
    expect(pages[0].blocks.every((block) => !block.continued)).toBe(true);
  });

  it('keeps an item that is only a picture, and drops one that is neither text nor picture', () => {
    const only = { text: '', symbolId: 'arasaac:1' };
    const blank = { text: ' ', symbolId: null };
    const pages = paginatePassport(passport({ likes: [only, blank] }));
    expect(pages[0].blocks).toEqual([{ id: 'likes', items: [only], continued: false }]);
    // Its label counts as the text, so the estimate does too.
    expect(
      paginatePassport(passport({ likes: [only] }), new Map([['arasaac:1', 'гойдалка']]))[0]
        .blocks[0].items,
    ).toEqual([only]);
  });

  it('moves on to a second sheet and continues a section that does not fit', () => {
    const full = {
      communication: items(12),
      likes: items(12),
      dislikes: items(12),
      calming: items(12),
    };
    const pages = paginatePassport(passport(full));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.map((page) => page.number)).toEqual(pages.map((_, i) => i + 1));
    // Nothing is lost or duplicated, and the order is kept.
    const flat = pages.flatMap((page) => page.blocks);
    for (const id of ['communication', 'likes', 'dislikes', 'calming'] as const) {
      expect(flat.filter((block) => block.id === id).flatMap((block) => block.items)).toHaveLength(
        12,
      );
    }
    expect(flat.map((block) => block.id)).toEqual(
      [...flat.map((block) => block.id)].sort(
        (a, b) =>
          ['communication', 'likes', 'dislikes', 'calming'].indexOf(a) -
          ['communication', 'likes', 'dislikes', 'calming'].indexOf(b),
      ),
    );
    // A section that spills over is marked as continued on the next sheet only.
    const spilled = flat.filter((block) => block.continued);
    expect(spilled.length).toBeGreaterThan(0);
    expect(pages[0].blocks.every((block) => !block.continued)).toBe(true);
    // No heading stands alone at the bottom: every block holds at least one item.
    expect(flat.every((block) => block.items.length > 0)).toBe(true);
  });

  it('never exceeds the estimated height of a sheet', () => {
    const pages = paginatePassport(
      passport({
        communication: items(12, 'Довгий текст '.repeat(8)),
        important: items(12, 'я'.repeat(300), null),
      }),
    );
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      let used = page.number === 1 ? FIRST_HEADER_MM : 10;
      for (const block of page.blocks) {
        const wide = block.id === 'important';
        const perRow = wide ? 1 : 2;
        used += BAND_MM + 4;
        for (let i = 0; i < block.items.length; i += perRow) {
          used +=
            Math.max(
              ...block.items
                .slice(i, i + perRow)
                .map((item) => itemHeightMm(item.text, !!item.symbolId, wide)),
            ) + 3;
        }
      }
      expect(used).toBeLessThanOrEqual(PAGE_BODY_MM + 4);
    }
  });

  it('estimates taller items for pictures and longer text, and wider items need fewer lines', () => {
    expect(itemHeightMm('Музика', true, false)).toBeGreaterThan(
      itemHeightMm('Музика', false, false),
    );
    expect(itemHeightMm('я'.repeat(100), false, false)).toBeGreaterThan(
      itemHeightMm('я'.repeat(10), false, false),
    );
    expect(itemHeightMm('я'.repeat(100), false, true)).toBeLessThan(
      itemHeightMm('я'.repeat(100), false, false),
    );
  });
});
