import { describe, expect, it } from 'vitest';
import {
  KEYRING_FONTS,
  KEYRING_SIZES,
  type KeyringCard,
  type KeyringFont,
  type KeyringHoleCorner,
  type KeyringSides,
  type KeyringSize,
} from '../../core/keyring';
import { labelLines } from '../boards/label-fit';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  backHoleCorner,
  holeBand,
  holeCentre,
  holeCornerFor,
  KEYRING_HOLE_DIAMETER_MM,
  KEYRING_HOLE_INSET_MM,
  KEYRING_PADDING_MM,
  KEYRING_PAGE_MARGIN_MM,
  KEYRING_SIZE_MM,
  keyringCutLines,
  keyringGrid,
  keyringLabelPt,
  keyringLabelTooLong,
  keyringPageCount,
  paginateKeyrings,
  placeKeyringCard,
} from './keyring-layout';

const cards = (count: number): KeyringCard[] =>
  Array.from({ length: count }, (_, i) => ({ id: `c${i}`, symbolId: null, label: `Картка ${i}` }));

describe('keyring card sizes', () => {
  it('are exactly 5×5, 6×8 and 7×10 cm', () => {
    expect(KEYRING_SIZE_MM).toEqual({
      S: { widthMm: 50, heightMm: 50 },
      M: { widthMm: 60, heightMm: 80 },
      L: { widthMm: 70, heightMm: 100 },
    });
  });
});

describe('keyringGrid', () => {
  it.each<[KeyringSize, number, number]>([
    ['S', 3, 5],
    ['M', 3, 3],
    ['L', 2, 2],
  ])('tiles %s cards in %i columns and %i rows on A4', (size, cols, rows) => {
    const grid = keyringGrid(size, 'single');
    expect(grid).toMatchObject({ cols, rows, perPage: cols * rows });
    expect(grid.cardWidthMm).toBe(KEYRING_SIZE_MM[size].widthMm);
    expect(grid.cardHeightMm).toBe(KEYRING_SIZE_MM[size].heightMm);
    // The whole grid stays inside the printable area.
    expect(grid.widthMm).toBe(cols * KEYRING_SIZE_MM[size].widthMm);
    expect(grid.heightMm).toBe(rows * KEYRING_SIZE_MM[size].heightMm);
    expect(grid.widthMm).toBeLessThanOrEqual(A4_WIDTH_MM - 2 * KEYRING_PAGE_MARGIN_MM);
    expect(grid.topMm + grid.heightMm).toBeLessThanOrEqual(A4_HEIGHT_MM - KEYRING_PAGE_MARGIN_MM);
    // One more row or column would not fit.
    expect((cols + 1) * KEYRING_SIZE_MM[size].widthMm).toBeGreaterThan(
      A4_WIDTH_MM - 2 * KEYRING_PAGE_MARGIN_MM,
    );
    expect((rows + 1) * KEYRING_SIZE_MM[size].heightMm).toBeGreaterThan(
      A4_HEIGHT_MM - 2 * KEYRING_PAGE_MARGIN_MM,
    );
  });

  it('centres the grid sideways, so a mirrored back page lines up', () => {
    for (const size of KEYRING_SIZES) {
      const grid = keyringGrid(size, 'single');
      expect(grid.leftMm).toBe((A4_WIDTH_MM - grid.widthMm) / 2);
      expect(grid.leftMm + grid.widthMm + grid.leftMm).toBe(A4_WIDTH_MM);
    }
  });

  it.each<[KeyringSize, number, number]>([
    ['S', 3, 2],
    ['M', 3, 1],
    ['L', 2, 1],
  ])('tiles folded %s cards (twice as tall) in %i columns and %i rows', (size, cols, rows) => {
    const grid = keyringGrid(size, 'fold');
    expect(grid).toMatchObject({ cols, rows, perPage: cols * rows });
    expect(grid.cardHeightMm).toBe(2 * KEYRING_SIZE_MM[size].heightMm);
    expect(grid.heightMm).toBe(rows * 2 * KEYRING_SIZE_MM[size].heightMm);
  });

  it('uses the same grid for single and duplex printing', () => {
    for (const size of KEYRING_SIZES) {
      expect(keyringGrid(size, 'duplex')).toEqual(keyringGrid(size, 'single'));
    }
  });
});

describe('paginateKeyrings', () => {
  it('prints nothing without cards', () => {
    expect(paginateKeyrings([], 'M', 'single')).toEqual([]);
    expect(keyringPageCount(0, 'M', 'duplex')).toBe(0);
  });

  it.each<[KeyringSize, KeyringSides, number, number]>([
    ['S', 'single', 15, 1],
    ['S', 'single', 16, 2],
    ['M', 'single', 9, 1],
    ['M', 'single', 10, 2],
    ['L', 'single', 4, 1],
    ['L', 'single', 5, 2],
    ['M', 'duplex', 9, 2],
    ['M', 'duplex', 10, 4],
    ['S', 'duplex', 31, 6],
    ['M', 'fold', 3, 1],
    ['M', 'fold', 4, 2],
    ['S', 'fold', 7, 2],
    ['L', 'fold', 3, 2],
  ])('%s cards, %s: %i cards need %i pages', (size, sides, count, pages) => {
    expect(paginateKeyrings(cards(count), size, sides)).toHaveLength(pages);
    expect(keyringPageCount(count, size, sides)).toBe(pages);
  });

  it('puts every card on exactly one front page, in order', () => {
    const pages = paginateKeyrings(cards(20), 'M', 'single');
    expect(pages.map((page) => page.placements.length)).toEqual([9, 9, 2]);
    expect(pages.flatMap((page) => page.placements.map((p) => p.index))).toEqual(
      Array.from({ length: 20 }, (_, i) => i),
    );
    expect(pages.every((page) => page.side === 'front' && page.sheetCount === 3)).toBe(true);
  });

  it('alternates fronts and backs for double-sided printing, sharing a sheet', () => {
    const pages = paginateKeyrings(cards(12), 'M', 'duplex');
    expect(pages.map((page) => [page.side, page.sheet])).toEqual([
      ['front', 0],
      ['back', 0],
      ['front', 1],
      ['back', 1],
    ]);
    expect(pages.map((page) => page.index)).toEqual([0, 1, 2, 3]);
  });

  it('uses one fold page per sheet for folded cards', () => {
    const pages = paginateKeyrings(cards(4), 'M', 'fold');
    expect(pages.map((page) => page.side)).toEqual(['fold', 'fold']);
  });

  it('places cards at exact millimetres, row by row', () => {
    const [page] = paginateKeyrings(cards(9), 'M', 'single');
    const grid = keyringGrid('M', 'single');
    expect(grid.leftMm).toBe(15);
    expect(grid.topMm).toBe(10);
    expect(page.placements.map((p) => [p.xMm, p.yMm])).toEqual([
      [15, 10],
      [75, 10],
      [135, 10],
      [15, 90],
      [75, 90],
      [135, 90],
      [15, 170],
      [75, 170],
      [135, 170],
    ]);
    expect(page.placements.every((p) => p.widthMm === 60 && p.heightMm === 80)).toBe(true);
  });

  it('places folded cards twice as tall', () => {
    const [page] = paginateKeyrings(cards(2), 'L', 'fold');
    expect(page.placements.map((p) => [p.xMm, p.yMm, p.widthMm, p.heightMm])).toEqual([
      [35, 10, 70, 200],
      [105, 10, 70, 200],
    ]);
  });
});

describe('the mirrored back page', () => {
  it.each(KEYRING_SIZES)('puts every %s card exactly behind its front', (size) => {
    const count = keyringGrid(size, 'duplex').perPage;
    const [front, back] = paginateKeyrings(cards(count), size, 'duplex');
    expect(front.side).toBe('front');
    expect(back.side).toBe('back');
    for (const place of front.placements) {
      const behind = back.placements.find((p) => p.card.id === place.card.id)!;
      // Flipping the sheet over its long edge mirrors x about the middle of the page, y is kept.
      expect(behind.yMm).toBe(place.yMm);
      expect(behind.xMm + behind.widthMm).toBe(A4_WIDTH_MM - place.xMm);
      expect(behind.xMm).toBe(A4_WIDTH_MM - (place.xMm + place.widthMm));
      expect(behind.widthMm).toBe(place.widthMm);
      expect(behind.heightMm).toBe(place.heightMm);
    }
  });

  it('lines up a partly filled last page too', () => {
    const pages = paginateKeyrings(cards(11), 'M', 'duplex');
    const front = pages[2];
    const back = pages[3];
    expect(front.placements).toHaveLength(2);
    for (const place of front.placements) {
      const behind = back.placements.find((p) => p.card.id === place.card.id)!;
      expect(behind.xMm).toBe(A4_WIDTH_MM - (place.xMm + place.widthMm));
      expect(behind.yMm).toBe(place.yMm);
    }
  });

  it('keeps a single column where it is and swaps the columns of a row', () => {
    const grid = keyringGrid('M', 'duplex');
    const card = cards(1)[0];
    const front = placeKeyringCard(grid, 0, 'front', card, 0);
    const back = placeKeyringCard(grid, 0, 'back', card, 0);
    expect([front.col, back.col]).toEqual([0, 2]);
    const middle = placeKeyringCard(grid, 1, 'back', card, 1);
    expect(middle.col).toBe(1);
    expect(middle.xMm).toBe(75);
  });
});

describe('cut lines', () => {
  it('runs on every card edge, plus one fold line per row of folded cards', () => {
    const lines = keyringCutLines(keyringGrid('M', 'single'));
    expect(lines.vertical).toEqual([15, 75, 135, 195]);
    expect(lines.horizontal).toEqual([10, 90, 170, 250]);
    const fold = keyringCutLines(keyringGrid('S', 'fold'));
    expect(fold.horizontal).toEqual([10, 110, 210]);
    expect(fold.fold).toEqual([60, 160]);
  });
});

describe('the hole mark', () => {
  const corners: Exclude<KeyringHoleCorner, 'none'>[] = ['tl', 'tr', 'bl', 'br'];

  it('is a 6 mm circle 3 mm from the edges, in the chosen corner', () => {
    expect(KEYRING_HOLE_DIAMETER_MM).toBe(6);
    expect(KEYRING_HOLE_INSET_MM).toBe(3);
    expect(holeCentre('tl', 60, 80)).toEqual({ xMm: 6, yMm: 6 });
    expect(holeCentre('tr', 60, 80)).toEqual({ xMm: 54, yMm: 6 });
    expect(holeCentre('bl', 60, 80)).toEqual({ xMm: 6, yMm: 74 });
    expect(holeCentre('br', 60, 80)).toEqual({ xMm: 54, yMm: 74 });
    expect(holeCentre('none', 60, 80)).toBeNull();
  });

  it('keeps clear of the picture on the edge it sits on', () => {
    expect(holeBand('tl')).toBe('top');
    expect(holeBand('tr')).toBe('top');
    expect(holeBand('bl')).toBe('bottom');
    expect(holeBand('br')).toBe('bottom');
    expect(holeBand('none')).toBeNull();
  });

  it('is mirrored sideways on the back of a double-sided card', () => {
    expect(corners.map((c) => backHoleCorner(c, 'duplex'))).toEqual(['tr', 'tl', 'br', 'bl']);
  });

  it('is mirrored over the fold of a folded card, and keeps its column', () => {
    expect(corners.map((c) => backHoleCorner(c, 'fold'))).toEqual(['bl', 'br', 'tl', 'tr']);
  });

  it('stays put on a single-sided card and without a hole', () => {
    expect(corners.map((c) => backHoleCorner(c, 'single'))).toEqual(corners);
    expect(backHoleCorner('none', 'duplex')).toBe('none');
    expect(holeCornerFor('tl', 'duplex', 'front')).toBe('tl');
    expect(holeCornerFor('tl', 'duplex', 'back')).toBe('tr');
  });

  it('is punched through both sides in the same physical place', () => {
    // Duplex: the back hole centre is the front one mirrored about the card middle.
    for (const corner of corners) {
      const front = holeCentre(corner, 60, 80)!;
      const back = holeCentre(backHoleCorner(corner, 'duplex'), 60, 80)!;
      expect(back.xMm).toBe(60 - front.xMm);
      expect(back.yMm).toBe(front.yMm);
    }
    // Fold: the back (top) panel mirrors the front (bottom) one over the fold line.
    for (const corner of corners) {
      const front = holeCentre(corner, 60, 80)!;
      const back = holeCentre(backHoleCorner(corner, 'fold'), 60, 80)!;
      expect(back.xMm).toBe(front.xMm);
      expect(back.yMm).toBe(80 - front.yMm);
    }
  });
});

describe('keyringLabelPt', () => {
  const pt = (
    size: KeyringSize,
    role: 'front' | 'back' | 'only',
    label: string,
    font: KeyringFont = 'Nunito',
  ) => keyringLabelPt(size, role, label, font);
  const innerMm = (size: KeyringSize) => KEYRING_SIZE_MM[size].widthMm - 2 * KEYRING_PADDING_MM;
  /** The sizes before labels could wrap: they depended on the length alone. */
  const oldPt = (size: KeyringSize, role: 'front' | 'back', label: string) => {
    const base = { front: { S: 9, M: 11, L: 13 }, back: { S: 18, M: 24, L: 30 } }[role][size];
    const { length } = label;
    const factor = length <= 12 ? 1 : length <= 20 ? 0.8 : length <= 30 ? 0.65 : 0.55;
    return Math.round(base * factor * 2) / 2;
  };
  const labels = [
    'Так',
    'Я хочу додому',
    'Тихіше, будь ласка',
    'Мені потрібна перерва',
    'Найулюбленіший конструктор',
    'Допоможіть мені застебнути куртку',
    'Можна мені ще трохи часу, будь ласка',
    'Хочу побути на самоті у спокійному кутку',
  ];
  const cases = labels.flatMap((label) => [label, label.toUpperCase(), label.toLowerCase()]);

  it('is larger on the back than on the front, and larger on bigger cards', () => {
    expect(pt('M', 'back', 'Так')).toBeGreaterThan(pt('M', 'front', 'Так'));
    expect(pt('L', 'front', 'Так')).toBeGreaterThan(pt('S', 'front', 'Так'));
    expect(pt('M', 'only', 'Так')).toBe(pt('M', 'back', 'Так'));
  });

  it('keeps the size of short labels', () => {
    for (const label of ['Так', 'Допоможіть', 'ДОПОМОЖІТЬ']) {
      expect(KEYRING_SIZES.map((size) => pt(size, 'front', label))).toEqual([9, 11, 13]);
    }
    expect(KEYRING_SIZES.map((size) => pt(size, 'back', 'Так'))).toEqual([18, 24, 30]);
  });

  it.each(KEYRING_FONTS)('prints long labels under a picture on two larger lines in %s', (font) => {
    for (const size of KEYRING_SIZES) {
      for (const label of cases) {
        const now = pt(size, 'front', label, font);
        expect(now, `${size} ${label}`).toBe(pt(size, 'front', 'Так'));
        expect(now, `${size} ${label}`).toBeGreaterThanOrEqual(oldPt(size, 'front', label));
        expect(labelLines(label, font, innerMm(size), now)).toBeLessThanOrEqual(2);
      }
    }
  });

  it.each(KEYRING_FONTS)('makes a back smaller only to keep a word whole in %s', (font) => {
    for (const size of KEYRING_SIZES) {
      for (const label of cases) {
        const now = pt(size, 'back', label, font);
        const old = oldPt(size, 'back', label);
        expect(labelLines(label, font, innerMm(size), now)).toBeLessThanOrEqual(3);
        if (now !== old) {
          expect(now, `${size} ${label}`).toBeLessThan(old);
          expect(labelLines(label, font, innerMm(size), now + 0.5), label).toBe(Infinity);
        }
      }
    }
  });

  it('shrinks a very long word instead of breaking it', () => {
    const word = 'Електроенцефалографіст'.toUpperCase();
    for (const role of ['front', 'back'] as const) {
      const now = pt('S', role, word);
      expect(labelLines(word, 'Nunito', innerMm('S'), now)).toBe(1);
      expect(now).toBeGreaterThanOrEqual(7);
    }
    // No size fits this one: it is broken, but readable.
    expect(pt('S', 'front', 'Щ'.repeat(40))).toBe(9);
  });
});

describe('keyringLabelTooLong', () => {
  const set = {
    size: 'S',
    sides: 'single',
    labelPosition: 'below',
    letterCase: 'asTyped',
    fontFamily: 'Nunito',
  } as const;
  const word = 'Рентгеноелектрокардіографування';
  const card = (label: string, symbolId: string | null = 'photo:1') => ({ label, symbolId });

  it('is silent for labels that print fine, long ones on two lines too', () => {
    for (const label of ['Так', 'Можна мені ще трохи часу, будь ласка', '']) {
      for (const size of KEYRING_SIZES) {
        expect(keyringLabelTooLong(card(label), { ...set, size }), label).toBe(false);
        expect(keyringLabelTooLong(card(label, null), { ...set, size }), label).toBe(false);
      }
    }
  });

  it('tells of a label under 7 pt, by the size, letters and sides of the set', () => {
    const upper = { ...set, letterCase: 'upper' } as const;
    expect(keyringLabelPt('S', 'front', word.toUpperCase(), 'Nunito')).toBeLessThan(7);
    expect(keyringLabelTooLong(card(word), upper)).toBe(true);
    expect(keyringLabelTooLong(card(word), { ...upper, size: 'L' })).toBe(false);
    // The label is not printed at all, unless the card has a back or no picture.
    const hidden = { ...upper, labelPosition: 'none' } as const;
    expect(keyringLabelTooLong(card(word), hidden)).toBe(false);
    expect(keyringLabelTooLong(card(word), { ...hidden, sides: 'fold' })).toBe(true);
    expect(keyringLabelTooLong(card(word, null), hidden)).toBe(true);
  });

  it('tells of a word that has to be broken even at the smallest size', () => {
    expect(keyringLabelTooLong(card('щ'.repeat(60)), { ...set, size: 'L' })).toBe(true);
  });
});
