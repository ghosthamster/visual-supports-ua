import type { LetterCase } from '../../core/models';
import type { TracingCase, TracingSize } from './activity-config';
import { writeText, writtenWidth, WrittenText } from './stroke-text';

/**
 * Measurements of the Andika 400 letters, in 1/1000 em (taken from the bundled font). A word with a
 * character that has no strokes (a Latin letter, …) is written in it.
 */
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

/** Vertical metrics, in parts of the capital height, measured from the writing line. */
export const METRICS = {
  /** Height of the small letters (х, о). */
  x: 0.6,
  /** Highest ink: the breve of Й. */
  accent: 1.28,
  /** Lowest ink: the tails of р, ф, у. */
  descender: 0.35,
};
/** Capital height of the font that writes characters without strokes, in em. */
const FONT_CAP = 0.75;
/** Font size for capitals of the given height. */
export const fontSizeFor = (cap: number) => cap / FONT_CAP;
/** Extra space between the letters of the font, in em. */
export const LETTER_SPACING = 0.04;

// Millimetres inside the 180 × 248 mm worksheet.
export const PAGE_WIDTH = 180;
/** Height under the heading that is shared out between the ruled lines. */
export const BODY_HEIGHT = 222;
export const PICTURE_WIDTH = 34;
export const PICTURE_GAP = 3;
/** Height of the capital letters, in mm: as large as they get, … */
export const CAP_HEIGHT: Record<TracingSize, number> = { large: 16, medium: 10.5 };
/** … small enough to give up copies, or a second ruled line, before going any lower, … */
export const COMFORTABLE_CAP: Record<TracingSize, number> = { large: 14.5, medium: 10 };
/** … and the smallest a child can trace. */
export const MIN_CAP = 9;
const MIN_GAP = 6;
const MAX_GAP = 14;
/** Length of a dash and of a gap between the middles of its round ends, in capital heights. */
const DASH = 0.095;
const DASH_GAP = 0.115;
/** Room for tiny differences between the width table and the real font. */
const SAFETY = 1.04;

export const MAX_WORDS = 12;
export const MAX_WORD_LENGTH = 24;
/** A phrase that is too long for one line is wrapped onto at most this many. */
const MAX_LINES_PER_ENTRY = 3;
export const ROW_CHOICES = [3, 4, 5, 6, 7, 8, 10, 12] as const;

/** Air above the accents and below the tails, in parts of the capital height. */
const ROW_AIR = 0.09;

/** A row is as high as the letters with their accents and tails, plus a little air. */
export function rowHeightFor(cap: number) {
  return (METRICS.accent + METRICS.descender + ROW_AIR) * cap;
}

/** Most ruled lines that fit under the heading when the letters have the given size. */
export function maxRows(size: TracingSize) {
  return Math.min(
    ROW_CHOICES[ROW_CHOICES.length - 1],
    Math.floor(BODY_HEIGHT / rowHeightFor(CAP_HEIGHT[size])),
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

/** Width of a word written in the font, in parts of the capital height. */
function fontWidth(word: string) {
  let units = 0;
  let letters = 0;
  for (const ch of word) {
    units += ADVANCE.get(ch) ?? UNKNOWN_ADVANCE;
    letters++;
  }
  return ((units / 1000 + letters * LETTER_SPACING) * SAFETY) / FONT_CAP;
}

/** Width of a text in parts of the capital height. */
export function textWidth(text: string) {
  return writtenWidth(text, fontWidth);
}

export interface TraceFit {
  /** Height of the capital letters, in mm. */
  cap: number;
  /** Copies to trace on this line. */
  copies: number;
  /** The first word on the line is the solid model. */
  model: boolean;
  /** Left edge of each word on the line. */
  slots: number[];
}

/** Largest capitals with which `words` equal words of the given width share a line. */
function capFor(em: number, words: number, width: number) {
  return (width - (words - 1) * MIN_GAP) / (words * em);
}

/** Spreads words of the given width over the line, but not so far that they look unrelated. */
function spread(wordWidth: number, words: number, width: number): number[] {
  const gap = words > 1 ? Math.min(MAX_GAP, (width - words * wordWidth) / (words - 1)) : 0;
  return Array.from({ length: words }, (_, i) => i * (wordWidth + gap));
}

/** Ruling for letters of the given size on a row of the given height, in mm. */
export function ruling(cap: number, pitch: number) {
  const baseline = (pitch - rowHeightFor(cap)) / 2 + (METRICS.accent + ROW_AIR / 2) * cap;
  return { baseline, middle: baseline - METRICS.x * cap, top: baseline - cap };
}

export interface TraceEntry<P> {
  text: string;
  picture?: P;
}

export interface TraceRow<P> extends TraceEntry<P>, TraceFit {
  baseline: number;
  middle: number;
  top: number;
  written: WrittenText;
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

/** One way to put an entry on ruled lines. */
interface Plan {
  parts: string[];
  /** Words on a line: the model and its copies, or 1 when the copy stands below the model. */
  words: number;
  cap: number;
  /** Ruled lines it takes. */
  lines: number;
  copies: number;
}

/** How the space is shared out: letter size, width of the line, copies wanted, lines per sheet. */
interface Room {
  maxCap: number;
  comfortable: number;
  width: number;
  copies: number;
  rows: number;
}

/**
 * The ruled lines of one entry; they stay together on a sheet. Letters of a comfortable size come
 * first: a long word gets fewer copies, then its copy moves to a line of its own below the model,
 * and a phrase is cut into two or three parts at the spaces. Only when none of that helps do the
 * letters get smaller, down to `MIN_CAP`. `undefined` means that it does not fit even so.
 */
export function fitLines(text: string, room: Room): TraceLine[] | undefined {
  const { maxCap, comfortable, width, copies, rows } = room;
  const words = text.split(' ');
  const plans: Plan[] = [];
  for (let count = 1; count <= Math.min(MAX_LINES_PER_ENTRY, words.length); count++) {
    const widest = (parts: string[]) => Math.max(...parts.map(textWidth));
    // The most even way to cut the phrase into this many parts.
    const parts = splits(words, count)
      .map((split) => split.map((group) => group.join(' ')))
      .reduce((best, next) => (widest(next) < widest(best) ? next : best));
    const em = widest(parts);
    if (!em) return undefined;
    for (let n = copies; n >= 0; n--) {
      const cap = Math.min(maxCap, capFor(em, n + 1, width));
      const lines = n ? count : 2 * count;
      if (cap >= MIN_CAP && lines <= rows) {
        plans.push({ parts, words: n + 1, cap, lines, copies: Math.max(n, 1) });
      }
    }
  }
  // Two copies are enough practice: further ones are not worth another ruled line.
  const enough = (plan: Plan) => Math.min(plan.copies, 2);
  const large = plans.filter((plan) => plan.cap >= comfortable);
  const best = large.length
    ? large.sort((a, b) => enough(b) - enough(a) || a.lines - b.lines || b.copies - a.copies)[0]
    : plans.sort((a, b) => b.cap - a.cap || a.lines - b.lines)[0];
  return best?.parts.flatMap((part): TraceLine[] => {
    const { cap } = best;
    const slots = spread(textWidth(part) * cap, best.words, width);
    if (best.words > 1)
      return [{ text: part, fit: { cap, copies: best.copies, model: true, slots } }];
    return [
      { text: part, fit: { cap, copies: 0, model: true, slots } },
      { text: part, fit: { cap, copies: 1, model: false, slots } },
    ];
  });
}

function join(items: string[]) {
  return items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' або ' + items.at(-1);
}

/** What to try when a text does not fit on the line even with the smallest letters. */
function tooLongHint(
  text: string,
  source: 'text' | 'pictures',
  pictureColumn: boolean,
  moreRowsHelp: boolean,
) {
  const tips: string[] = [];
  if (moreRowsHelp) tips.push('виберіть більше рядків на аркуші');
  if (pictureColumn) tips.push('вимкніть «Показувати малюнок»');
  tips.push(source === 'pictures' ? 'приберіть цей малюнок зі списку' : 'скоротіть слово');
  if (text !== text.toLocaleLowerCase('uk-UA')) tips.push('виберіть малі літери');
  if (source === 'pictures') tips.push('перейдіть на «Мої слова» і впишіть коротший підпис');
  return (
    (source === 'pictures' ? 'Підпис «' : 'Слово «') +
    text +
    '» не вміщується в рядок: літери стали б нижчими за ' +
    MIN_CAP +
    ' мм, а такі важко обводити. Спробуйте: ' +
    join(tips) +
    '.'
  );
}

/**
 * Lays the words out on the ruled sheets: one word per line, `rows` lines per sheet. A
 * long word or phrase takes more. A picture column appears only when the pictures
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
  const room: Room = {
    maxCap: CAP_HEIGHT[options.size],
    comfortable: COMFORTABLE_CAP[options.size],
    width,
    copies: options.copies,
    rows,
  };
  const groups: TraceRow<P>[][] = [];
  let shortened = 0;
  for (const entry of entries) {
    const lines = fitLines(entry.text, room);
    if (!lines) {
      const moreRowsHelp = !!fitLines(entry.text, { ...room, rows: maxRows(options.size) });
      const source = options.source ?? 'text';
      return { hint: tooLongHint(entry.text, source, pictureColumn, moreRowsHelp) };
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
        ...ruling(fit.cap, pitch),
        written: writeText(text, fit.cap, DASH * fit.cap, DASH_GAP * fit.cap, fontWidth),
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
