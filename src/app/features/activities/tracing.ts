import type { LetterCase } from '../../core/models';
import type { TracingCase, TracingSize } from './activity-config';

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
/** Punctuation and digits, measured with getBBox in Chromium (see the e2e check of this table). */
const OTHER_WIDTHS: [string, number][] = [
  ['’', 266],
  ['-', 420],
  [' ', 269],
  ['.', 313],
  [',', 317],
  [':', 313],
  [';', 317],
  ['!', 373],
  ['?', 513],
  ['(', 388],
  [')', 388],
  ['/', 488],
  ...[...'0123456789'].map((ch): [string, number] => [ch, 586]),
];
/** Advance of every character the worksheet knows, in 1/1000 em. Exported for the e2e check. */
export const TRACING_ADVANCES: ReadonlyMap<string, number> = new Map<string, number>([
  ...[...LOWER].map((ch, i): [string, number] => [ch, LOWER_WIDTHS[i]]),
  ...[...LOWER.toLocaleUpperCase('uk-UA')].map((ch, i): [string, number] => [ch, UPPER_WIDTHS[i]]),
  ...OTHER_WIDTHS,
]);
const ADVANCE = TRACING_ADVANCES;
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
/** A phrase that is too long for one line is wrapped onto at most this many. */
const MAX_LINES_PER_ENTRY = 3;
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
 * A label or word the way it is written on the sheet: composed (NFC) letters, so that «ї» and
 * «й» typed as a base letter plus a combining mark keep their accents, one kind of apostrophe
 * (’), and single spaces.
 */
export function cleanLabel(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[ʼ'`‘´′]/gu, '’')
    .replace(/\s+/gu, ' ')
    .trim();
}

export interface ParsedWords {
  words: string[];
  /** Entries longer than MAX_WORD_LENGTH. They are reported, never cut short. */
  tooLong: string[];
  /** How many more words there were than the sheets can hold. */
  omitted: number;
}

/**
 * Splits what the teacher typed into words or short phrases: one per line, or separated by
 * commas or semicolons. Keeps Ukrainian letters, digits, the apostrophe (any kind becomes ’), a
 * hyphen and single spaces; everything else is dropped.
 */
export function parseWords(input: string): ParsedWords {
  const seen = new Set<string>();
  const words: string[] = [];
  const tooLong: string[] = [];
  let omitted = 0;
  for (const part of input.split(/[\n\r,;]+/u)) {
    const word = cleanLabel(cleanLabel(part).replace(/[^\p{Script=Cyrillic}0-9’\- ]/gu, ''));
    const key = word.toLocaleLowerCase('uk-UA');
    if (!word || seen.has(key)) continue;
    seen.add(key);
    if ([...word].length > MAX_WORD_LENGTH) tooLong.push(word);
    else if (words.length < MAX_WORDS) words.push(word);
    else omitted++;
  }
  return { words, tooLong, omitted };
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
 * allowed. A long word gets fewer copies (down to one) so that the letters stay at a size that
 * is comfortable to trace; `undefined` means that even one copy does not fit.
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

interface TraceLine {
  text: string;
  fit: TraceFit;
}

/** The ways to cut a list of words into `parts` neighbouring groups. */
function splits(words: string[], parts: number): string[][][] {
  if (parts === 1) return [[words]];
  const found: string[][][] = [];
  for (let i = 1; i <= words.length - parts + 1; i++) {
    for (const rest of splits(words.slice(i), parts - 1)) found.push([words.slice(0, i), ...rest]);
  }
  return found;
}

/**
 * The ruled lines of one entry. A phrase that does not fit on one line, or fits only with fewer
 * copies, is wrapped onto two or three lines at the spaces, as evenly as possible; the lines of
 * a phrase stay together on the sheet. `undefined` means that it does not fit even so.
 */
function fitLines(
  text: string,
  maxFont: number,
  width: number,
  copies: number,
): TraceLine[] | undefined {
  const whole = fitRow(text, maxFont, width, copies);
  if (whole && whole.copies === copies) return [{ text, fit: whole }];
  const words = text.split(' ');
  let best: TraceLine[] | undefined = whole && [{ text, fit: whole }];
  let bestCopies = whole?.copies ?? 0;
  for (let parts = 2; parts <= Math.min(MAX_LINES_PER_ENTRY, words.length); parts++) {
    let found: TraceLine[] | undefined;
    let foundCopies = 0;
    let narrowest = Infinity;
    for (const split of splits(words, parts)) {
      const lines = split.map((group) => group.join(' '));
      const widest = Math.max(...lines.map(wordWidthEm));
      if (widest >= narrowest) continue;
      const fits = lines.map((line) => fitRow(line, maxFont, width, copies));
      if (fits.some((fit) => !fit)) continue;
      narrowest = widest;
      foundCopies = Math.min(...fits.map((fit) => fit!.copies));
      found = lines.map((line, i) => ({ text: line, fit: fits[i]! }));
    }
    // Wrapping costs ruled lines, so it has to win something: copies, or any fit at all.
    if (found && foundCopies > bestCopies) {
      best = found;
      bestCopies = foundCopies;
      // Two copies are enough practice: a further line is not worth the room it takes.
      if (bestCopies >= Math.min(copies, 2)) break;
    }
  }
  return best;
}

function join(items: string[]) {
  return items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' або ' + items.at(-1);
}

/** What to try when even one copy of a text does not fit on the line. */
function tooLongHint(text: string, source: 'text' | 'pictures', pictureColumn: boolean) {
  const tips: string[] = [];
  if (pictureColumn) tips.push('вимкніть «Показувати малюнок»');
  tips.push(source === 'pictures' ? 'приберіть цей малюнок зі списку' : 'скоротіть слово');
  if (text !== text.toLocaleLowerCase('uk-UA')) tips.push('виберіть малі літери');
  if (source === 'pictures') tips.push('перейдіть на «Мої слова» і впишіть коротший підпис');
  return (
    (source === 'pictures' ? 'Підпис «' : 'Слово «') +
    text +
    '» не вміщується в рядок навіть з однією копією. Спробуйте: ' +
    join(tips) +
    '.'
  );
}

/**
 * Lays the words out on the ruled sheets: one word per line, `rows` lines per sheet. A phrase
 * that is too long for a line takes two or three. A picture column appears only when the pictures
 * are shown and at least one word has one.
 */
export function layoutTracing<P>(
  entries: readonly TraceEntry<P>[],
  options: {
    size: TracingSize;
    rows: number;
    copies: number;
    showPicture: boolean;
    /** Where the texts come from; it decides what the hint suggests. */
    source?: 'text' | 'pictures';
  },
): TraceLayout<P> {
  if (!entries.length) return { hint: 'Впишіть хоча б одне слово або виберіть малюнки.' };
  const rows = clampRows(Math.floor(options.rows), options.size);
  const pictureColumn = options.showPicture && entries.some((entry) => entry.picture);
  const width = stripWidth(pictureColumn) - 2;
  const pitch = BODY_HEIGHT / rows;
  const maxFont = Math.min(FONT_SIZE[options.size], pitch / rowHeightFor(1));
  const groups: TraceRow<P>[][] = [];
  let shortened = 0;
  for (const entry of entries) {
    const lines = fitLines(entry.text, maxFont, width, options.copies);
    if (!lines) {
      return { hint: tooLongHint(entry.text, options.source ?? 'text', pictureColumn) };
    }
    if (lines.some(({ fit }) => fit.copies < options.copies)) shortened++;
    groups.push(
      lines.map(({ text, fit }, index) => ({
        text,
        // The picture stands beside the first line of a phrase.
        picture: pictureColumn && index === 0 ? entry.picture : undefined,
        ...fit,
        // The strip is two millimetres narrower than the sheet: one on each side for the stroke.
        slots: fit.slots.map((x) => x + 1),
        ...ruling(fit.font, pitch),
      })),
    );
  }
  const pages: TracePage<P>[] = [];
  let current: TraceRow<P>[] = [];
  const close = () => {
    if (current.length) {
      pages.push({ rows: current, pitch, width: stripWidth(pictureColumn), pictureColumn });
    }
    current = [];
  };
  for (const group of groups) {
    if (current.length + group.length > rows) close();
    current.push(...group);
  }
  close();
  return { pages, shortened };
}
