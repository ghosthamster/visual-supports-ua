import type { SymbolSize } from '../../core/models';
import type { BoardFontName } from './board-ui.types';
import { fitLabel, labelLines, type LabelBox } from './label-fit';

/** Font sizes of a printed card, in pt on A4: the sheet is then scaled to its paper. */
export interface CardLabelSizes {
  /** Font size of the label; absent when the card has none. */
  readonly labelPt?: number;
  /** Font size of a one-line heading; absent when the heading has to stay as it is. */
  readonly headingPt?: number;
}

export interface CardText {
  readonly size: SymbolSize;
  readonly cardMm: number;
  readonly font: BoardFontName;
  /** As printed, in the board's letter case. */
  readonly label: string;
  readonly heading: string;
  readonly labelOnly: boolean;
  /** Below 1: every size on the sheet is multiplied by it when printing. */
  readonly scale: number;
}

/** Print sizes on A4, the same as in symbol-card.scss and _boards-shared.scss. */
const A4_LABEL_PT: Record<SymbolSize, number> = { S: 8.5, M: 10.5, L: 13, XL: 15 };
const A4_HEADING_PT: Record<SymbolSize, number> = { S: 8, M: 9.5, L: 12, XL: 14 };
/** Real sizes on small paper, where the space allows. */
const SMALL_LABEL_PT: Record<SymbolSize, number> = { S: 9, M: 10, L: 11, XL: 12 };
const READABLE_PT = 9;
const LABEL_ONLY_FACTOR = 1.4;
/** Border and padding on both sides of a label on A4 (thick high-contrast border included). */
const CARD_SIDES_MM = 7.2;
/** The bigger label runs this much into the side padding (see `.has-small-paper-label` in _boards-shared.scss). */
const LABEL_OUTDENT_MM = 2.4;
const HEADING_SIDES_MM = 4;
const BORDERS_MM = 2.2;

function fitCardLabel(text: string, card: CardText, a4Pt: number, maxPt: number): number {
  const { font, scale, size } = card;
  const scaledPt = a4Pt * scale;
  const widthMm = (card.cardMm - CARD_SIDES_MM + LABEL_OUTDENT_MM) * scale;
  const box = { widthMm, font, maxPt: Math.max(maxPt, scaledPt), lines: 2 } as const;
  const tries: LabelBox[] = [
    // On the smallest card a third line would leave little room for the picture.
    ...(size === 'S' ? [{ ...box, maxLines: 2 } as const] : []),
    // Never smaller than the plain scaled size, unless a word would break there.
    { ...box, minPt: scaledPt },
    box,
  ];
  for (const attempt of tries) {
    const fit = fitLabel(text, attempt);
    if (fit.fits) return fit.pt;
  }
  return scaledPt;
}

/**
 * A5 sheets are the A4 layout scaled to 67 %, which took labels down to 5.7 pt. This makes them
 * readable while every card keeps its size: the picture gives up the room.
 */
export function smallPaperLabel(card: CardText): CardLabelSizes {
  const { font, scale, size } = card;
  let labelPt: number | undefined;
  if (card.label) {
    const factor = card.labelOnly ? LABEL_ONLY_FACTOR : 1;
    const maxPt = SMALL_LABEL_PT[size] * factor;
    labelPt = fitCardLabel(card.label, card, A4_LABEL_PT[size] * factor, maxPt) / scale / factor;
  }
  let headingPt: number | undefined;
  if (card.heading) {
    const minPt = A4_HEADING_PT[size] * scale;
    const fit = fitLabel(card.heading, {
      widthMm: (card.cardMm - HEADING_SIDES_MM) * scale,
      font,
      maxPt: Math.max(READABLE_PT, minPt),
      minPt,
      lines: 1,
      maxLines: 1,
    });
    if (fit.fits) headingPt = fit.pt / scale;
  }
  return { labelPt, headingPt };
}

/** Heights of a label in parts of the card: the first leaves a big picture, the second a fair one. */
const LABEL_HEIGHTS = { roomy: 0.35, most: 0.5, withoutPicture: 0.85 };
const LABEL_LINE_HEIGHT = 1.15;

/** Label and heading of a card printed at a free size (`printMm`), in pt of A4: whole words. */
export function filledCardText(card: Omit<CardText, 'size'>): CardLabelSizes {
  const { cardMm, font, scale, labelOnly, label, heading } = card;
  const cardPt = (cardMm * 72) / 25.4;
  // The largest S-XL card that is not bigger: text never gets smaller than on that one.
  const size = cardMm >= 80 ? 'XL' : cardMm >= 64 ? 'L' : cardMm >= 48 ? 'M' : 'S';

  let labelPt: number | undefined;
  if (label) {
    const factor = labelOnly ? LABEL_ONLY_FACTOR : 1;
    // Padding is 5 % of the card on each side, and the fastener dot keeps 3 mm more.
    const widthMm = cardMm * 0.9 - 6 - BORDERS_MM;
    const minPt = A4_LABEL_PT[size] * factor;
    const readablePt = Math.max(READABLE_PT / scale, minPt);
    const largest = (fromPt: number, toPt: number, part: number): number | undefined => {
      for (let pt = fromPt; pt >= toPt; pt -= 0.5) {
        const lines = labelLines(label, font, widthMm, pt);
        if (lines * pt * LABEL_LINE_HEIGHT <= cardPt * part) return pt;
      }
      return undefined;
    };
    const maxPt = Math.max(readablePt, cardPt * 0.085 * factor);
    const { roomy, most, withoutPicture } = LABEL_HEIGHTS;
    labelPt =
      largest(maxPt, readablePt, labelOnly ? withoutPicture : roomy) ??
      largest(readablePt, minPt, labelOnly ? withoutPicture : most) ??
      // A very long word or text: smaller, down to 7 pt on paper, rather than broken or cut.
      largest(minPt, Math.min(minPt, 7 / scale), labelOnly ? withoutPicture : most) ??
      Math.min(minPt, 7 / scale);
  }

  let headingPt: number | undefined;
  if (heading) {
    const box: LabelBox = {
      widthMm: (cardMm - HEADING_SIDES_MM) * scale,
      font,
      maxPt: Math.max(READABLE_PT, cardPt * 0.07 * scale),
      lines: 2,
    };
    const whole = fitLabel(heading, { ...box, minPt: A4_HEADING_PT[size] * scale });
    headingPt = (whole.fits ? whole : fitLabel(heading, box)).pt / scale;
  }
  return { labelPt, headingPt };
}

/** What the words of a card without a picture may take of its height: the rest is for a tick or
 * «Скасовано» under them, the padding, and a heading of two lines. */
const WORDS_HEIGHT = 0.5;
const WORDS_MAX = 0.16;
/** Padding (word-card.scss) and the thick high-contrast border on both sides. */
const WORDS_SIDES_MM = 5.7;

/** The largest size at which a text that stands alone fits its box in whole words, else `floorPt`. */
export function wordsPt(
  label: string,
  font: BoardFontName,
  box: { widthMm: number; heightMm: number; maxPt: number; floorPt: number },
): number {
  const heightPt = (box.heightMm * 72) / 25.4;
  for (let pt = Math.max(box.maxPt, box.floorPt); pt > box.floorPt; pt -= 0.5) {
    if (labelLines(label, font, box.widthMm, pt) * pt * LABEL_LINE_HEIGHT <= heightPt) return pt;
  }
  return box.floorPt;
}

/** Size of the word on a printed card of a board of words only, in pt of A4. */
export function wordCardPt({
  cardMm,
  font,
  scale,
  label,
}: Pick<CardText, 'cardMm' | 'font' | 'scale' | 'label'>): number {
  return wordsPt(label, font, {
    widthMm: cardMm - WORDS_SIDES_MM,
    heightMm: cardMm * WORDS_HEIGHT,
    maxPt: ((cardMm * 72) / 25.4) * WORDS_MAX,
    // Smaller than the other texts may be, but whole: the word is all that the card has.
    floorPt: 6 / scale,
  });
}
