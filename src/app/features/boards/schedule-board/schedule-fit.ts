import { type BoardFontName, normalizeFontName } from '../board-ui.types';
import { textLines, widestWordEms } from '../label-fit';

/** The room of a horizontal schedule on the child's screen, in CSS px. */
export interface ScheduleRoom {
  readonly width: number;
  readonly height: number;
  readonly gap: number;
  /** The label size on a card with plenty of room. */
  readonly font: number;
  readonly rem: number;
  /** Smallest label size in one row; smaller ones make the steps stand in rows. */
  readonly smallest: number;
  /** Border and padding on both sides of a card's label. */
  readonly sides: number;
  /** The gaps, padding and border over and under a card's picture and label. */
  readonly ends: number;
  /** Height of the line over a card: its number, the listen button and «Зараз». */
  readonly meta: number;
}

export interface ScheduleGrid {
  readonly columns: number;
  /** Height of the pictures in px. */
  readonly picture: number;
}

/** Over the words of a heading: the space between its letters, and its padding of 0.35em twice. */
const HEADING_SPACING = 0.03;
const HEADING_ENDS = 0.7;
const HEADING_LINE = 1.2;

/** The widest word of a step's heading in ems, with the space between its letters. */
export function headingWordEms(heading: string, font: BoardFontName): number {
  const words = heading.split(/\s+/u).filter(Boolean);
  return Math.max(0, ...words.map((w) => widestWordEms(w, font) + w.length * HEADING_SPACING));
}

/** Label size in rem that `schedule-fit.scss` never goes below. */
const MIN_FONT = 0.7;
/** A smaller picture is hard to recognise: from here on the list scrolls instead. */
const MIN_PICTURE = 88;

/**
 * Splits the steps into rows when one row would make the words smaller than `room.smallest`.
 * Null: one row will do. The grid with the largest pictures wins; when no grid fits the height, the
 * list scrolls and the one with the fewest rows does.
 */
export function scheduleGrid(
  labels: readonly string[],
  fontFamily: string,
  room: ScheduleRoom,
  headings: readonly string[] = [],
  /** The words stand in the place of the picture, over a place for the tick. */
  wordsOnly = false,
): ScheduleGrid | null {
  const font = normalizeFontName(fontFamily);
  const count = labels.length;
  // A heading has as much at its sides as a label.
  const word = Math.max(
    0,
    ...labels.map((label) => widestWordEms(label, font)),
    ...headings.map((heading) => headingWordEms(heading, font)),
  );
  const inOneRow = (size: number) => {
    const minWidth = Math.max(MIN_PICTURE, word * size) + room.sides;
    return Math.floor((room.width + room.gap) / (minWidth + room.gap));
  };
  if (count <= inOneRow(room.smallest)) return null;

  // Two columns even on the narrowest phone, unless they would break a word in the middle. Phone
  // cards have less padding (`schedule-fit.scss`).
  const half = (room.width - room.gap) / 2 - (0.6 * room.rem + 12);
  const single = word * MIN_FONT * room.rem > half;
  const most = single ? 1 : Math.max(2, Math.min(count - 1, inOneRow(room.rem)));

  let best: (ScheduleGrid & { rows: number; score: number }) | undefined;
  for (let columns = single ? 1 : 2; columns <= most; columns++) {
    const rows = Math.ceil(count / columns);
    const inner = (room.width - (columns - 1) * room.gap) / columns - room.sides;
    const size = Math.min(room.font, inner / Math.max(1, word));
    // `inner / size` alone may round to just under the widest word, which then would not fit.
    const ems = Math.max(word, inner / size);
    const lines = Math.max(0, ...labels.map((label) => textLines(label, font, ems)));
    const over = Math.max(0, ...headings.map((text) => (text ? textLines(text, font, ems) : 0)));
    const heading = over && (over * HEADING_LINE + HEADING_ENDS) * size;
    const text = lines * size * 1.15;
    const least = wordsOnly ? Math.max(48, text) : MIN_PICTURE;
    const extras = room.meta + room.ends + (wordsOnly ? size * 1.3 : text) + heading;
    const share = (room.height - (rows - 1) * room.gap) / rows - extras;
    const fits = share >= least;
    const score = Math.min(inner, Math.max(share, least));
    if (!best || score > best.score || (score === best.score && rows < best.rows)) {
      // A scrolling list shows at least one whole step at a time; a single column, two of them.
      const shown = single ? (room.height - room.gap) / 2 : room.height;
      const height = fits
        ? share
        : wordsOnly
          ? least
          : Math.max(shown - extras, single ? MIN_PICTURE : 72);
      best = { columns, rows, score, picture: Math.floor(Math.min(inner, height)) };
    }
  }
  return best ? { columns: best.columns, picture: best.picture } : null;
}
