import { LetterCase } from '../../core/models';
import { TracingCase, TracingSize } from './activity-config';

/** Measurements of the Andika 400 letters, in 1/1000 em (taken from the bundled font). */
const LOWER = 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя';
const LOWER_WIDTHS = [
  562, 562, 540, 486, 474, 613, 535, 505, 754, 513, 598, 276, 276, 598, 527, 574, 710, 596, 557,
  588, 571, 498, 520, 513, 693, 530, 583, 505, 789, 806, 535, 764, 535,
];
const UPPER_WIDTHS = [
  681, 632, 662, 527, 527, 754, 566, 657, 986, 615, 732, 476, 476, 732, 664, 718, 908, 725, 713,
  754, 583, 662, 618, 591, 754, 647, 771, 647, 989, 1006, 618, 933, 659,
];
const ADVANCE = new Map<string, number>([
  ...[...LOWER].map((ch, i): [string, number] => [ch, LOWER_WIDTHS[i]]),
  ...[...LOWER.toLocaleUpperCase('uk-UA')].map((ch, i): [string, number] => [ch, UPPER_WIDTHS[i]]),
  ['’', 333],
  ['-', 333],
  [' ', 269],
  ...[...'0123456789'].map((ch): [string, number] => [ch, 500]),
]);
/** Wide enough for any letter that is not in the table (Russian letters, …). */
const UNKNOWN_ADVANCE = 1100;

export const TRACING_FONT = "'Andika', system-ui, sans-serif";
export const TRACING_WEIGHT = 400;

/** Vertical metrics of Andika 400, in em, measured from the baseline. */
export const METRICS = {
  /** Height of the small letters (х, о). */
  x: 0.5,
  /** Ascender of б, д and capitals; the top ruling line. */
  top: 0.75,
  /** Highest ink: the breve of Й and the dots of Ї. */
  accent: 0.97,
  /** Lowest ink: the tails of р, у, д, щ, ц. */
  descender: 0.25,
};
/** Extra space between letters, in em, so that a dotted contour never touches the next one. */
export const LETTER_SPACING = 0.04;

// Millimetres inside the 180 × 248 mm worksheet.
export const PAGE_WIDTH = 180;
/** Height under the heading that is shared out between the ruled lines. */
export const BODY_HEIGHT = 222;
export const PICTURE_WIDTH = 34;
export const PICTURE_GAP = 3;
/** Smallest letters that are still comfortable to trace. */
export const MIN_FONT = 6.5;
export const FONT_SIZE: Record<TracingSize, number> = { large: 16, medium: 11 };
const MIN_GAP = 6;
const MAX_GAP = 14;
/** Room for the stroke and for tiny differences between this table and the real glyphs. */
const SAFETY = 1.04;

export const MAX_WORDS = 12;
export const MAX_WORD_LENGTH = 24;
export const ROW_CHOICES = [3, 4, 5, 6, 7, 8, 10, 12] as const;

/** A row is as high as the letters with their accents and tails, plus a little air. */
export function rowHeightFor(font: number) {
  return (METRICS.accent + METRICS.descender + 0.17) * font;
}

/** Most ruled lines that fit under the heading when the letters have the given size. */
export function maxRows(size: TracingSize) {
  return Math.min(
    ROW_CHOICES[ROW_CHOICES.length - 1],
    Math.floor(BODY_HEIGHT / rowHeightFor(FONT_SIZE[size])),
  );
}

export function rowChoices(size: TracingSize): number[] {
  return ROW_CHOICES.filter((rows) => rows <= maxRows(size));
}

/** The offered number of lines closest to the wanted one without going over the maximum. */
export function clampRows(rows: number, size: TracingSize) {
  const choices = rowChoices(size);
  return choices.filter((choice) => choice <= rows).pop() ?? choices[0];
}

export function stripWidth(withPicture: boolean) {
  return PAGE_WIDTH - (withPicture ? PICTURE_WIDTH + PICTURE_GAP : 0);
}

/**
 * Splits what the teacher typed into words or short phrases: one per line, or separated by
 * commas or semicolons. Keeps Ukrainian letters, the apostrophe (any kind becomes ’), a hyphen
 * and single spaces; everything else is dropped.
 */
export function parseWords(input: string): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const part of input.split(/[\n\r,;]+/u)) {
    const word = part
      .replace(/[ʼ'`‘´′]/gu, '’')
      .replace(/[^\p{Script=Cyrillic}0-9’\- ]/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
      .slice(0, MAX_WORD_LENGTH)
      .trim();
    const key = word.toLocaleLowerCase('uk-UA');
    if (!word || seen.has(key)) continue;
    seen.add(key);
    words.push(word);
  }
  return words.slice(0, MAX_WORDS);
}

/** The letter case of a word: the app setting (`app`) or the worksheet's own choice. */
export function tracingText(word: string, choice: TracingCase, app: LetterCase): string {
  const mode: LetterCase = choice === 'app' ? app : choice;
  if (mode === 'upper') return word.toLocaleUpperCase('uk-UA');
  if (mode === 'lower') return word.toLocaleLowerCase('uk-UA');
  return word;
}

/** Width of a word in em, including the letter spacing and a safety margin. */
export function wordWidthEm(text: string) {
  let units = 0;
  let letters = 0;
  for (const ch of text) {
    units += ADVANCE.get(ch) ?? UNKNOWN_ADVANCE;
    letters++;
  }
  return (units / 1000 + letters * LETTER_SPACING) * SAFETY;
}

export interface TraceFit {
  font: number;
  copies: number;
  /** Left edge of each word on the line: the solid model first, then the copies. */
  slots: number[];
}

/**
 * Fits the model and its copies on one line of the given width. The letters are as large as
 * allowed. A long word gets fewer copies (down to one) so that the
 * letters stay at a size that is comfortable to trace; `undefined` means that even one copy
 * does not fit.
 */
export function fitRow(
  text: string,
  maxFont: number,
  width: number,
  copies: number,
): TraceFit | undefined {
  const em = wordWidthEm(text);
  if (!em) return undefined;
  for (let n = copies; n >= 1; n--) {
    const font = Math.min(maxFont, (width - n * MIN_GAP) / ((1 + n) * em));
    if (font < MIN_FONT) continue;
    // Spread the leftover room between the words, but not so far that they look unrelated.
    const wordWidth = em * font;
    const gap = Math.min(MAX_GAP, (width - (1 + n) * wordWidth) / n);
    return {
      font,
      copies: n,
      slots: Array.from({ length: n + 1 }, (_, i) => i * (wordWidth + gap)),
    };
  }
  return undefined;
}

/** Ruling for letters of the given size on a row of the given height, in mm. */
export function ruling(font: number, pitch: number) {
  const box = rowHeightFor(font);
  const baseline = (pitch - box) / 2 + (METRICS.accent + 0.085) * font;
  return {
    baseline,
    middle: baseline - METRICS.x * font,
    top: baseline - METRICS.top * font,
  };
}

export interface TraceEntry<P> {
  text: string;
  picture?: P;
}

export interface TraceRow<P> extends TraceEntry<P>, TraceFit {
  baseline: number;
  middle: number;
  top: number;
}

export interface TracePage<P> {
  rows: TraceRow<P>[];
  /** Height of one ruled line, in mm. */
  pitch: number;
  /** Width of the ruled strip, in mm. */
  width: number;
  pictureColumn: boolean;
}

export type TraceLayout<P> = { pages: TracePage<P>[]; shortened: number } | { hint: string };

/**
 * Lays the words out on the ruled sheets: one word per line, `rows` lines per sheet.
 * A picture column appears only when the pictures are shown and at least one word has one.
 */
export function layoutTracing<P>(
  entries: readonly TraceEntry<P>[],
  options: { size: TracingSize; rows: number; copies: number; showPicture: boolean },
): TraceLayout<P> {
  if (!entries.length) return { hint: 'Впишіть хоча б одне слово або виберіть малюнки.' };
  const rows = clampRows(Math.floor(options.rows), options.size);
  const pictureColumn = options.showPicture && entries.some((entry) => entry.picture);
  const width = stripWidth(pictureColumn) - 2;
  const pitch = BODY_HEIGHT / rows;
  const maxFont = Math.min(FONT_SIZE[options.size], pitch / rowHeightFor(1));
  const lines: TraceRow<P>[] = [];
  let shortened = 0;
  for (const entry of entries) {
    const fit = fitRow(entry.text, maxFont, width, options.copies);
    if (!fit) {
      return {
        hint:
          'Слово «' +
          entry.text +
          '» задовге для рядка. Скоротіть його або приберіть малюнок чи зменште кількість копій.',
      };
    }
    if (fit.copies < options.copies) shortened++;
    lines.push({
      ...entry,
      picture: pictureColumn ? entry.picture : undefined,
      ...fit,
      // The strip is two millimetres narrower than the sheet: one on each side for the stroke.
      slots: fit.slots.map((x) => x + 1),
      ...ruling(fit.font, pitch),
    });
  }
  const pages: TracePage<P>[] = [];
  for (let i = 0; i < lines.length; i += rows) {
    pages.push({
      rows: lines.slice(i, i + rows),
      pitch,
      width: stripWidth(pictureColumn),
      pictureColumn,
    });
  }
  return { pages, shortened };
}
