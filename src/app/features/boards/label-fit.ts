import type { BoardFontName } from './board-ui.types';

/** The space a printed label has, and the sizes it may use. */
export interface LabelBox {
  readonly widthMm: number;
  readonly font: BoardFontName;
  /** Used for every label that fits at this size. */
  readonly maxPt: number;
  /** Lines to use while the text can still shrink. A third one is added only below `comfortPt`. */
  readonly lines: 1 | 2 | 3;
  /** Never more lines than this, where a third one would take the picture's room. */
  readonly maxLines?: 1 | 2 | 3;
  /** The smallest size to try, when not 7 pt. */
  readonly minPt?: number;
}

export interface LabelFit {
  readonly pt: number;
  readonly lines: number;
  /** False when the text is too long even at the smallest size, so it must be cut or broken. */
  readonly fits: boolean;
}

/** Below this a label is hard to read from the board, so an extra line comes first. */
const COMFORT_PT = 9;
/** Only for a word that would otherwise be broken in the middle. */
const FLOOR_PT = 7;
const MAX_LINES = 3;
const STEP_PT = 0.5;
const PT_PER_MM = 72 / 25.4;

/**
 * Advance widths in hundredths of the font size, rounded up to the next 5, measured from the
 * boldest face a label prints in (Nunito 800, Andika 700). Rounding up means a label never needs
 * more room than estimated here.
 */
const ADVANCES: Record<BoardFontName, Record<number, string>> = {
  Nunito: {
    30: "’'.,!ijії ІЇI",
    35: 'l',
    40: 'Jft',
    45: 'r-',
    50: 'гґ?czстs',
    55: 'єзуe',
    60: 'vyеьakxаяГҐFLвкхчouбо0123456789hn',
    65: 'лЕbdpqEийнпgZдрЗТTYцS',
    70: 'РPУБЄСЬCХKXмВКЯBR',
    75: 'ЧVGUАИЙAN',
    80: 'ЛПDНHОOQ',
    85: 'ДЦюжш',
    90: 'фwщМMm',
    95: 'Ф',
    105: 'Ж',
    110: 'ЮШ',
  },
  Andika: {
    30: ' ',
    35: "і'ilї,j.",
    40: '’!f',
    45: 't-',
    50: 'rсcJ',
    55: 'єІЇsIгґzзу?ечevyL',
    60: 'ГkботҐoхьgxвкяЕУbqEFрhp',
    65: 'а0123456789anuSZЗРТdPTлий',
    70: 'нпЄХЬRXYСЧBCцБфK',
    75: 'дВЯGVАКОADOUHмNQ',
    80: 'ЙФЛНwПИ',
    85: 'юЦ',
    90: 'жmшД',
    95: 'MщМ',
    105: 'ШЮW',
    110: 'Щ',
  },
};
/** The widest letters, and every character that is not in the table. */
const WIDEST = 115;

const advanceMaps = Object.fromEntries(
  Object.entries(ADVANCES).map(([font, groups]) => [
    font,
    new Map(
      Object.entries(groups).flatMap(([width, chars]) =>
        [...chars].map((char) => [char, Number(width)] as const),
      ),
    ),
  ]),
) as Record<BoardFontName, Map<string, number>>;

/** Width of a text in ems (multiply by the font size). */
export function textEms(text: string, font: BoardFontName): number {
  let sum = 0;
  for (const char of text.replace(/\s/gu, ' ')) {
    // A stress mark sits above its vowel and takes no room.
    if (!/\p{M}/u.test(char)) sum += advanceMaps[font].get(char) ?? WIDEST;
  }
  return sum / 100;
}

/** A no-break space joins its words; a hyphen or a slash allows a new line after it. */
const wordsOf = (text: string) => text.split(/[^\S\u00a0\u202f]+/u).filter(Boolean);
const partsOf = (word: string) => word.split(/(?<=\p{L}[-/])(?=\p{L})/u);
const unbreakableParts = (text: string) => wordsOf(text).flatMap(partsOf);

/** Lines the text wraps onto in a box this wide, or Infinity when a word is wider than the box. */
function lineCount(text: string, font: BoardFontName, widthEms: number): number {
  const space = textEms(' ', font);
  let lines = 1;
  let used = 0;
  for (const word of wordsOf(text)) {
    partsOf(word).forEach((part, index) => {
      const width = textEms(part, font);
      if (width > widthEms) lines = Infinity;
      const gap = used && index === 0 ? space : 0;
      if (used && used + gap + width > widthEms) {
        lines++;
        used = width;
      } else {
        used += gap + width;
      }
    });
  }
  return lines;
}

/** The widest word that cannot be split at a space, a hyphen or a slash, in ems. */
export function widestWordEms(text: string, font: BoardFontName): number {
  return Math.max(0, ...unbreakableParts(text).map((part) => textEms(part, font)));
}

/** Lines the text takes in a box this many ems wide, or Infinity when a word is wider than it. */
export { lineCount as textLines };

/** The narrowest box, in ems, in which the text takes no more than this many lines. */
export function emsForLines(text: string, font: BoardFontName, lines: number): number {
  let low = widestWordEms(text, font);
  if (lineCount(text, font, low) <= lines) return low;
  let high = textEms(text, font);
  while (high - low > 0.05) {
    const middle = (low + high) / 2;
    if (lineCount(text, font, middle) <= lines) high = middle;
    else low = middle;
  }
  return high;
}

/** Lines a label takes at one size, or Infinity when a word is wider than the box. */
export function labelLines(text: string, font: BoardFontName, widthMm: number, pt: number): number {
  return lineCount(text, font, (widthMm * PT_PER_MM) / pt);
}

/**
 * The largest font size at which a label prints whole: every word on one line, no line cut off.
 * It shrinks to a comfortable size first, then takes a third line, and only then goes smaller.
 */
export function fitLabel(text: string, box: LabelBox): LabelFit {
  const widthPt = box.widthMm * PT_PER_MM;
  const maxLines = box.maxLines ?? MAX_LINES;
  const floorPt = box.minPt ?? FLOOR_PT;
  const comfortPt = Math.max(Math.min(COMFORT_PT, box.maxPt), box.minPt ?? 0);
  const largest = (from: number, to: number, maxLines: number): LabelFit | undefined => {
    for (let pt = from; pt >= to; pt -= STEP_PT) {
      const lines = lineCount(text, box.font, widthPt / pt);
      if (lines <= maxLines) return { pt, lines, fits: true };
    }
    return undefined;
  };
  return (
    largest(box.maxPt, comfortPt, box.lines) ??
    largest(box.maxPt, floorPt, maxLines) ?? { pt: comfortPt, lines: maxLines, fits: false }
  );
}
