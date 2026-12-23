import type {
  KeyringCard,
  KeyringFont,
  KeyringHoleCorner,
  KeyringSet,
  KeyringSides,
  KeyringSize,
} from '../../core/keyring';
import { fitLabel, type LabelFit } from '../boards/label-fit';
import { formatCardLabel } from '../card-sets/card-sets.data';

/**
 * Print geometry of «Картки на брелок». Everything is in millimetres on an A4 portrait sheet
 * and is rendered 1:1 (`width: 50mm`), so the printed card is exactly the chosen size. The
 * sheet has no `@page` margin: `KEYRING_PAGE_MARGIN_MM` keeps the cards clear of the area most
 * printers cannot reach.
 */

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const KEYRING_PAGE_MARGIN_MM = 10;

export const KEYRING_SIZE_MM: Readonly<Record<KeyringSize, { widthMm: number; heightMm: number }>> =
  {
    S: { widthMm: 50, heightMm: 50 },
    M: { widthMm: 60, heightMm: 80 },
    L: { widthMm: 70, heightMm: 100 },
  };

export const KEYRING_SIZE_LABEL: Readonly<Record<KeyringSize, string>> = {
  S: 'S · 5×5 см',
  M: 'M · 6×8 см',
  L: 'L · 7×10 см',
};

/** Diameter of the punched hole mark and its distance from the card edges. */
export const KEYRING_HOLE_DIAMETER_MM = 6;
export const KEYRING_HOLE_INSET_MM = 3;
/** Free edge around the picture and label (`.panel` in keyring-print.scss). */
export const KEYRING_PADDING_MM = 2.5;
/** Radius of the rounded corners (when switched on). */
export const KEYRING_CORNER_RADIUS_MM = 4;
/** How far the cut lines stick out past the cards, so they work as crop marks. */
export const KEYRING_CROP_MARK_MM = 4;

/** Room kept free next to the hole, in the middle of the card. */
export const KEYRING_HOLE_BAND_MM = KEYRING_HOLE_INSET_MM + KEYRING_HOLE_DIAMETER_MM + 1;

export type KeyringPageSide = 'front' | 'back' | 'fold';

export interface KeyringGrid {
  readonly cols: number;
  readonly rows: number;
  readonly perPage: number;
  /** One card as it is cut out (a folded card is cut out twice as tall). */
  readonly cardWidthMm: number;
  readonly cardHeightMm: number;
  /** Centre the grid sideways, so the mirrored back page lines up with the front. */
  readonly leftMm: number;
  readonly topMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

/** The part of a sheet's card slot that is printed (`fold` slots hold both panels). */
export function keyringGrid(size: KeyringSize, sides: KeyringSides): KeyringGrid {
  const { widthMm, heightMm } = KEYRING_SIZE_MM[size];
  const cardWidthMm = widthMm;
  const cardHeightMm = sides === 'fold' ? heightMm * 2 : heightMm;
  const printableWidth = A4_WIDTH_MM - 2 * KEYRING_PAGE_MARGIN_MM;
  const printableHeight = A4_HEIGHT_MM - 2 * KEYRING_PAGE_MARGIN_MM;
  const cols = Math.max(1, Math.floor(printableWidth / cardWidthMm));
  const rows = Math.max(1, Math.floor(printableHeight / cardHeightMm));
  const gridWidth = cols * cardWidthMm;
  return {
    cols,
    rows,
    perPage: cols * rows,
    cardWidthMm,
    cardHeightMm,
    leftMm: (A4_WIDTH_MM - gridWidth) / 2,
    topMm: KEYRING_PAGE_MARGIN_MM,
    widthMm: gridWidth,
    heightMm: rows * cardHeightMm,
  };
}

export interface KeyringPlacement {
  readonly card: KeyringCard;
  /** Index of the card in the set. */
  readonly index: number;
  readonly col: number;
  readonly row: number;
  /** Left and top edge of the card slot on the sheet. */
  readonly xMm: number;
  readonly yMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

export interface KeyringPage {
  /** Zero-based position in the print job. */
  readonly index: number;
  readonly side: KeyringPageSide;
  /** Which sheet of paper this page belongs to (a back page shares it with its front). */
  readonly sheet: number;
  readonly sheetCount: number;
  readonly placements: readonly KeyringPlacement[];
}

/** Where the card at `slot` (row-major position on its page) sits, mirrored for a back page. */
export function placeKeyringCard(
  grid: KeyringGrid,
  slot: number,
  side: KeyringPageSide,
  card: KeyringCard,
  index: number,
): KeyringPlacement {
  const row = Math.floor(slot / grid.cols);
  const frontCol = slot % grid.cols;
  // Flipping a sheet over its long edge mirrors the columns and keeps the rows.
  const col = side === 'back' ? grid.cols - 1 - frontCol : frontCol;
  return {
    card,
    index,
    col,
    row,
    xMm: grid.leftMm + col * grid.cardWidthMm,
    yMm: grid.topMm + row * grid.cardHeightMm,
    widthMm: grid.cardWidthMm,
    heightMm: grid.cardHeightMm,
  };
}

/** The pages of a print job: fronts only, front/back pairs (`duplex`), or folded cards. */
export function paginateKeyrings(
  cards: readonly KeyringCard[],
  size: KeyringSize,
  sides: KeyringSides,
): KeyringPage[] {
  if (!cards.length) return [];
  const grid = keyringGrid(size, sides);
  const sheetCount = Math.ceil(cards.length / grid.perPage);
  const pages: KeyringPage[] = [];
  for (let sheet = 0; sheet < sheetCount; sheet++) {
    const start = sheet * grid.perPage;
    const chunk = cards.slice(start, start + grid.perPage);
    const place = (side: KeyringPageSide) =>
      chunk.map((card, slot) => placeKeyringCard(grid, slot, side, card, start + slot));
    const side: KeyringPageSide = sides === 'fold' ? 'fold' : 'front';
    pages.push({ index: pages.length, side, sheet, sheetCount, placements: place(side) });
    if (sides === 'duplex') {
      pages.push({
        index: pages.length,
        side: 'back',
        sheet,
        sheetCount,
        placements: place('back'),
      });
    }
  }
  return pages;
}

export function keyringPageCount(
  cardCount: number,
  size: KeyringSize,
  sides: KeyringSides,
): number {
  if (cardCount <= 0) return 0;
  const sheets = Math.ceil(cardCount / keyringGrid(size, sides).perPage);
  return sides === 'duplex' ? sheets * 2 : sheets;
}

/**
 * The hole corner on the other side of the card, as seen from there: a mirrored page flips the
 * columns (`duplex`), a folded card is folded over its middle line (`fold`, rows swap).
 */
export function backHoleCorner(corner: KeyringHoleCorner, sides: KeyringSides): KeyringHoleCorner {
  if (corner === 'none' || sides === 'single') return corner;
  const mirrored: Record<
    Exclude<KeyringHoleCorner, 'none'>,
    Exclude<KeyringHoleCorner, 'none'>
  > = sides === 'duplex'
    ? { tl: 'tr', tr: 'tl', bl: 'br', br: 'bl' }
    : { tl: 'bl', bl: 'tl', tr: 'br', br: 'tr' };
  return mirrored[corner];
}

/** The hole corner of a panel (the front, or the back of a duplex or folded card). */
export function holeCornerFor(
  corner: KeyringHoleCorner,
  sides: KeyringSides,
  panel: 'front' | 'back',
): KeyringHoleCorner {
  return panel === 'back' ? backHoleCorner(corner, sides) : corner;
}

/** Centre of the hole mark inside a panel of the given size, or null without a hole. */
export function holeCentre(
  corner: KeyringHoleCorner,
  widthMm: number,
  heightMm: number,
): { xMm: number; yMm: number } | null {
  if (corner === 'none') return null;
  const offset = KEYRING_HOLE_INSET_MM + KEYRING_HOLE_DIAMETER_MM / 2;
  return {
    xMm: corner.endsWith('l') ? offset : widthMm - offset,
    yMm: corner.startsWith('t') ? offset : heightMm - offset,
  };
}

/** Which edge of the card needs a free band next to the hole mark. */
export function holeBand(corner: KeyringHoleCorner): 'top' | 'bottom' | null {
  if (corner === 'none') return null;
  return corner.startsWith('t') ? 'top' : 'bottom';
}

/**
 * The fold lines of a `fold` page: the middle of each card, one per row. Cut lines run at every
 * card edge: `cols + 1` vertical and `rows + 1` horizontal ones.
 */
export function keyringCutLines(grid: KeyringGrid): {
  vertical: number[];
  horizontal: number[];
  fold: number[];
} {
  const vertical = Array.from(
    { length: grid.cols + 1 },
    (_, i) => grid.leftMm + i * grid.cardWidthMm,
  );
  const horizontal = Array.from(
    { length: grid.rows + 1 },
    (_, i) => grid.topMm + i * grid.cardHeightMm,
  );
  const fold = Array.from(
    { length: grid.rows },
    (_, i) => grid.topMm + i * grid.cardHeightMm + grid.cardHeightMm / 2,
  );
  return { vertical, horizontal, fold };
}

const FRONT_LABEL_PT: Record<KeyringSize, number> = { S: 9, M: 11, L: 13 };
const BACK_LABEL_PT: Record<KeyringSize, number> = { S: 18, M: 24, L: 30 };
/** Only for a very long word, which would otherwise be broken in the middle. */
const SMALLEST_LABEL_PT = 5;

/**
 * Label size in points; `label` is the text as printed (in its letter case). Under a picture a
 * label keeps the full size on up to two lines and shrinks only when they are not enough. A label
 * that is the whole card gets smaller with its length. No word is broken.
 */
function keyringLabelFit(
  size: KeyringSize,
  role: 'front' | 'back' | 'only',
  label: string,
  font: KeyringFont,
): LabelFit {
  const text = label.trim();
  const front = role === 'front';
  const factor = text.length <= 12 ? 1 : text.length <= 20 ? 0.8 : text.length <= 30 ? 0.65 : 0.55;
  return fitLabel(text, {
    widthMm: KEYRING_SIZE_MM[size].widthMm - 2 * KEYRING_PADDING_MM,
    font,
    // A card without a picture is all label: use the large size of the back.
    maxPt: front ? FRONT_LABEL_PT[size] : Math.round(BACK_LABEL_PT[size] * factor * 2) / 2,
    minPt: SMALLEST_LABEL_PT,
    lines: front ? 2 : 3,
    maxLines: front ? 2 : 3,
  });
}

/** The size from {@link keyringLabelFit}, in points. */
export const keyringLabelPt = (...label: Parameters<typeof keyringLabelFit>): number =>
  keyringLabelFit(...label).pt;

/** Smaller than this a label is hard to read on a card in the hand. */
const READABLE_LABEL_PT = 7;

/** True when some side of the printed card has a tiny label, or one with a broken word. */
export function keyringLabelTooLong(
  card: Pick<KeyringCard, 'label' | 'symbolId'>,
  set: Pick<KeyringSet, 'size' | 'sides' | 'labelPosition' | 'letterCase' | 'fontFamily'>,
): boolean {
  const roles: ('front' | 'back' | 'only')[] = [];
  if (!card.symbolId) roles.push('only');
  else if (set.labelPosition !== 'none') roles.push('front');
  if (set.sides !== 'single') roles.push('back');
  const text = formatCardLabel(card.label, set.letterCase);
  return roles.some((role) => {
    const { pt, fits } = keyringLabelFit(set.size, role, text, set.fontFamily);
    return !fits || pt < READABLE_LABEL_PT;
  });
}
