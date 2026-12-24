import type { ContentEdit } from './content-edit';
import type { LabelPosition, LetterCase } from './models';
import { type PictureSwap, swapPicture } from './picture-swap';

/** «Картки на брелок»: small cards on a ring or lanyard that a child or teacher carries. */

export const KEYRING_SIZES = ['S', 'M', 'L'] as const;
export type KeyringSize = (typeof KEYRING_SIZES)[number];

/** Corner of a card (as seen from its front) where the hole is punched; `none` for no hole. */
export const KEYRING_HOLE_CORNERS = ['tl', 'tr', 'bl', 'br', 'none'] as const;
export type KeyringHoleCorner = (typeof KEYRING_HOLE_CORNERS)[number];

/**
 * How a card is printed:
 * - `single`: front only, the label is placed by `labelPosition`;
 * - `duplex`: a front page and a mirrored back page (flip on the long edge), the back carries
 *   the label in large letters;
 * - `fold`: one page, every card twice as tall with a fold line; the back panel (upside down on
 *   the sheet) carries the label in large letters.
 */
export const KEYRING_SIDES = ['single', 'duplex', 'fold'] as const;
export type KeyringSides = (typeof KEYRING_SIDES)[number];

export const KEYRING_FONTS = ['Nunito', 'Andika'] as const;
export type KeyringFont = (typeof KEYRING_FONTS)[number];

export const MAX_KEYRING_TITLE_LENGTH = 60;
export const MAX_KEYRING_LABEL_LENGTH = 40;
export const MAX_KEYRING_CARDS = 60;

export interface KeyringCard {
  /** Stable key, so reordering never mixes up edits. */
  id: string;
  /** Library symbol id (e.g. `arasaac:5936` or `photo:<uuid>`); null once the symbol is gone. */
  symbolId: string | null;
  label: string;
}

export interface KeyringSet {
  id: string;
  title: string;
  cards: KeyringCard[];
  size: KeyringSize;
  labelPosition: LabelPosition;
  letterCase: LetterCase;
  fontFamily: KeyringFont;
  holeCorner: KeyringHoleCorner;
  rounded: boolean;
  sides: KeyringSides;
  createdAt: number;
  updatedAt: number;
  contentEdit?: ContentEdit;
}

export const KEYRING_SET_DEFAULTS = {
  size: 'M',
  labelPosition: 'below',
  letterCase: 'asTyped',
  fontFamily: 'Nunito',
  holeCorner: 'tl',
  rounded: true,
  sides: 'single',
} as const satisfies Partial<KeyringSet>;

export function keyringSetUsesSymbol(set: KeyringSet, symbolId: string): boolean {
  return set.cards.some((card) => card.symbolId === symbolId);
}

/** The cards stay (the label is still useful), they only lose the deleted picture. */
export function clearKeyringSymbol(set: KeyringSet, symbolId: string, now: number): KeyringSet {
  return {
    ...set,
    cards: set.cards.map((card) =>
      card.symbolId === symbolId ? { ...card, symbolId: null } : card,
    ),
    updatedAt: Math.max(now, set.updatedAt + 1),
  };
}

export function swapKeyringPicture(set: KeyringSet, swap: PictureSwap): KeyringSet {
  return { ...set, cards: set.cards.map((card) => swapPicture(card, swap)) };
}

export function validKeyringCard(card: KeyringCard): boolean {
  return (
    !!card &&
    typeof card === 'object' &&
    typeof card.id === 'string' &&
    !!card.id &&
    (card.symbolId === null || (typeof card.symbolId === 'string' && !!card.symbolId.trim())) &&
    typeof card.label === 'string' &&
    !!card.label.trim() &&
    card.label.length <= MAX_KEYRING_LABEL_LENGTH
  );
}

export function validKeyringSet(set: KeyringSet): boolean {
  return (
    !!set &&
    typeof set === 'object' &&
    typeof set.title === 'string' &&
    !!set.title.trim() &&
    set.title.length <= MAX_KEYRING_TITLE_LENGTH &&
    KEYRING_SIZES.includes(set.size) &&
    ['above', 'below', 'none'].includes(set.labelPosition) &&
    ['upper', 'lower', 'asTyped'].includes(set.letterCase) &&
    KEYRING_FONTS.includes(set.fontFamily) &&
    KEYRING_HOLE_CORNERS.includes(set.holeCorner) &&
    typeof set.rounded === 'boolean' &&
    KEYRING_SIDES.includes(set.sides) &&
    Number.isFinite(set.createdAt) &&
    Number.isFinite(set.updatedAt) &&
    Array.isArray(set.cards) &&
    set.cards.length <= MAX_KEYRING_CARDS &&
    set.cards.every(validKeyringCard) &&
    new Set(set.cards.map((card) => card.id)).size === set.cards.length
  );
}

/** The last stored texts of a set. Labels of cards removed since then stay, for «Повернути». */
export interface StoredKeyringTexts {
  readonly title: string;
  readonly labels: ReadonlyMap<string, string>;
}

/**
 * What can be stored of a draft with empty fields, so that one of them never holds back the other
 * edits: an empty title or label keeps its last stored text, and a card that never had a label is
 * left out until it gets one.
 */
export function storableKeyringSet(draft: KeyringSet, stored: StoredKeyringTexts): KeyringSet {
  return {
    ...draft,
    title: draft.title.trim() ? draft.title : stored.title,
    cards: draft.cards.flatMap((card) => {
      if (card.label.trim()) return [card];
      const label = stored.labels.get(card.id);
      return label ? [{ ...card, label }] : [];
    }),
  };
}
