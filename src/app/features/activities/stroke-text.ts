import { STROKE_LETTERS } from './stroke-letters';

/** The capital letters are this many units high in the letter data; the writing line is there. */
const UNITS = 100;
/** Space around a character that has no strokes, in parts of the capital height. */
const FALLBACK_SPACE = 0.1;
/** Shorter strokes (an apostrophe, a comma) are too small for a start mark. In letter units. */
const MARKED_LENGTH = 25;

export interface Point {
  x: number;
  y: number;
}

/** One pen stroke in mm: `x` from the left edge of the word, `y` from the writing line. */
export interface PenStroke {
  d: string;
  /** Dashes that start and end every straight piece, so no corner falls into a gap. */
  dash: string;
}

/** A word of the text that has a character without strokes: it is written in the font instead. */
export interface FontWord {
  text: string;
  x: number;
}

export interface WrittenText {
  strokes: PenStroke[];
  /** The dots of і, ї and of punctuation. */
  dots: Point[];
  /** Where the pencil starts each letter. */
  starts: Point[];
  fontWords: FontWord[];
}

/** Width of a word written in the font, in parts of the capital height. */
export type FontWidth = (word: string) => number;

interface Placed {
  /** Left edge of the ink, in parts of the capital height. */
  x: number;
  /** A letter with strokes, or a whole word without. */
  text: string;
  font: boolean;
}

function place(text: string, fontWidth: FontWidth): { items: Placed[]; width: number } {
  const items: Placed[] = [];
  let x = 0;
  for (const word of text.split(/( )/u)) {
    if ([...word].some((ch) => !STROKE_LETTERS.has(ch))) {
      items.push({ x: x + FALLBACK_SPACE, text: word, font: true });
      x += fontWidth(word) + 2 * FALLBACK_SPACE;
      continue;
    }
    for (const ch of word) {
      const [width, left, right] = STROKE_LETTERS.get(ch)!;
      items.push({ x: x + left / UNITS, text: ch, font: false });
      x += (left + width + right) / UNITS;
    }
  }
  return { items, width: x };
}

/** Width of a text in parts of the capital height, with the space around its letters. */
export function writtenWidth(text: string, fontWidth: FontWidth): number {
  return place(text, fontWidth).width;
}

type Segment = Point[];

/** The straight and curved pieces of a stroke: the start and end point, and for a curve four. */
export function strokeSegments(path: string): Segment[] {
  const segments: Segment[] = [];
  let at: Point = { x: 0, y: 0 };
  for (const [, command, numbers] of path.matchAll(/([MLC])([^MLC]*)/gu)) {
    const values = numbers.trim().split(/\s+/u).map(Number);
    const points: Point[] = [];
    for (let i = 0; i < values.length; i += 2) points.push({ x: values[i], y: values[i + 1] });
    if (command !== 'M') segments.push([at, ...points]);
    at = points[points.length - 1];
  }
  return segments;
}

/** A point on a segment, `t` from 0 to 1. */
export function pointAt(segment: Segment, t: number): Point {
  let points = segment;
  while (points.length > 1) {
    points = points.slice(1).map((p, i) => ({
      x: points[i].x + (p.x - points[i].x) * t,
      y: points[i].y + (p.y - points[i].y) * t,
    }));
  }
  return points[0];
}

function lengthOf(segment: Segment) {
  const steps = segment.length === 2 ? 1 : 24;
  let length = 0;
  let from = segment[0];
  for (let i = 1; i <= steps; i++) {
    const to = pointAt(segment, i / steps);
    length += Math.hypot(to.x - from.x, to.y - from.y);
    from = to;
  }
  return length;
}

/** Whether the pen turns sharply between two pieces. */
function isCorner(before: Segment, after: Segment) {
  const a = before[before.length - 1];
  const b = before[before.length - 2];
  const c = after[1];
  const first = Math.atan2(a.y - b.y, a.x - b.x);
  const second = Math.atan2(c.y - a.y, c.x - a.x);
  return Math.cos(first - second) < 0.85;
}

const round = (value: number) => Number(value.toFixed(2));

/**
 * The dash pattern of one stroke. Each piece between two corners is shared out on its own, and
 * starts and ends with half a dash, or a whole one at the ends of the stroke.
 */
export function dashesFor(lengths: readonly number[], dash: number, gap: number): string {
  const pattern: number[] = [];
  let open = 0;
  lengths.forEach((length, i) => {
    const first = i === 0 ? dash : dash / 2;
    const last = i === lengths.length - 1 ? dash : dash / 2;
    // `gaps` gaps and the dashes between them fill what the two end dashes leave.
    const gaps = Math.max(0, Math.round((length - first - last + dash) / (dash + gap)));
    if (!gaps) {
      open += length;
      return;
    }
    const scale = length / (first + last + gaps * gap + (gaps - 1) * dash);
    pattern.push(open + first * scale);
    for (let n = 1; n < gaps; n++) pattern.push(gap * scale, dash * scale);
    pattern.push(gap * scale);
    open = last * scale;
  });
  // A long last gap keeps rounding from starting the pattern again at the very end.
  return [...pattern, open + 1, 100].map(round).join(' ');
}

/** Writes a text with capitals `cap` mm high. */
export function writeText(
  text: string,
  cap: number,
  dash: number,
  gap: number,
  fontWidth: FontWidth,
): WrittenText {
  const written: WrittenText = { strokes: [], dots: [], starts: [], fontWords: [] };
  const scale = cap / UNITS;
  for (const item of place(text, fontWidth).items) {
    const left = item.x * cap;
    if (item.font) {
      written.fontWords.push({ text: item.text, x: round(left) });
      continue;
    }
    const [, , , ...paths] = STROKE_LETTERS.get(item.text)!;
    const toMm = ({ x, y }: Point): Point => ({
      x: round(left + x * scale),
      y: round((y - UNITS) * scale),
    });
    paths.forEach((path, index) => {
      const segments = strokeSegments(path);
      const lengths: number[] = [];
      segments.forEach((segment, i) => {
        const length = lengthOf(segment) * scale;
        if (i && !isCorner(segments[i - 1], segment)) lengths[lengths.length - 1] += length;
        else lengths.push(length);
      });
      const start = toMm(segments[0][0]);
      const units = lengths.reduce((sum, length) => sum + length, 0) / scale;
      if (units < 1) {
        written.dots.push(start);
        return;
      }
      if (index === 0 && units >= MARKED_LENGTH) written.starts.push(start);
      const d =
        `M${start.x} ${start.y}` +
        segments
          .map((segment) => {
            const points = segment.slice(1).map((point) => {
              const { x, y } = toMm(point);
              return `${x} ${y}`;
            });
            return (points.length === 1 ? 'L' : 'C') + points.join(' ');
          })
          .join('');
      written.strokes.push({ d, dash: dashesFor(lengths, dash, gap) });
    });
  }
  return written;
}
