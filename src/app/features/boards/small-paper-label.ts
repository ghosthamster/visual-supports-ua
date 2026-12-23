import type { SymbolSize } from '../../core/models';
import type { BoardFontName } from './board-ui.types';
import { fitLabel, type LabelBox } from './label-fit';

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
const CARD_SIDES_MM = 6;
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

/** Label and heading of a card printed at a free size (`printMm`), in pt of A4: whole words. */
export function filledCardText(card: Omit<CardText, 'size'>): CardLabelSizes {
  const { cardMm, font, scale, labelOnly } = card;
  const fit = (text: string, a4Pt: number, sidesMm: number) =>
    text
      ? fitLabel(text, {
          widthMm: (cardMm - sidesMm) * scale,
          font,
          maxPt: Math.max(READABLE_PT, a4Pt * scale),
          lines: 2,
        }).pt / scale
      : undefined;
  const ptPerMm = 72 / 25.4;
  return {
    // Padding is 5 % of the card on each side, and the fastener dot keeps 3 mm more.
    labelPt: fit(
      card.label,
      cardMm * 0.085 * ptPerMm * (labelOnly ? LABEL_ONLY_FACTOR : 1),
      cardMm * 0.1 + 6 + BORDERS_MM,
    ),
    headingPt: fit(card.heading, cardMm * 0.07 * ptPerMm, HEADING_SIDES_MM),
  };
}
