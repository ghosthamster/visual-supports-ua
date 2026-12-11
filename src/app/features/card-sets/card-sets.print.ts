import { CardSize } from './card-sets.data';

export interface CardSizeSpec {
  readonly size: CardSize;
  readonly labelUk: string;
  readonly shortLabelUk: string;
  readonly cols: number;
  readonly rows: number;
  readonly perSheet: number;
  readonly approxMm: string;
}

export const CARD_SIZE_SPECS: Record<CardSize, CardSizeSpec> = {
  S: {
    size: 'S',
    labelUk: 'S · 4×6 (24 на аркуш)',
    shortLabelUk: 'S (4×6)',
    cols: 4,
    rows: 6,
    perSheet: 24,
    approxMm: '≈42×39 мм',
  },
  M: {
    size: 'M',
    labelUk: 'M · 3×4 (12 на аркуш)',
    shortLabelUk: 'M (3×4)',
    cols: 3,
    rows: 4,
    perSheet: 12,
    approxMm: '≈56×59 мм',
  },
  L: {
    size: 'L',
    labelUk: 'L · 2×3 (6 на аркуш)',
    shortLabelUk: 'L (2×3)',
    cols: 2,
    rows: 3,
    perSheet: 6,
    approxMm: '≈84×79 мм',
  },
};

export const CARD_SIZE_LIST: readonly CardSizeSpec[] = [
  CARD_SIZE_SPECS.S,
  CARD_SIZE_SPECS.M,
  CARD_SIZE_SPECS.L,
];

export interface CardPrintPage<T> {
  readonly pageIndex: number;
  readonly pageCount: number;
  readonly cols: number;
  readonly rows: number;
  readonly cards: readonly T[];
}

/**
 * Splits printable cards into explicit A4 portrait sheets based on the selected card size grid.
 * Returns an empty array when there are no cards to print.
 */
export function paginateCards<T>(cards: readonly T[], size: CardSize): CardPrintPage<T>[] {
  if (cards.length === 0) {
    return [];
  }
  const spec = CARD_SIZE_SPECS[size];
  const pageCount = Math.ceil(cards.length / spec.perSheet);
  const pages: CardPrintPage<T>[] = [];

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    const start = pageIndex * spec.perSheet;
    pages.push({
      pageIndex,
      pageCount,
      cols: spec.cols,
      rows: spec.rows,
      cards: cards.slice(start, start + spec.perSheet),
    });
  }

  return pages;
}
