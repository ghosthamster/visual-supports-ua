import { normalizeFontName } from '../board-ui.types';
import { textLines, widestWordEms } from '../label-fit';

/** The room of a horizontal schedule on the child's screen, in CSS px. */
export interface ScheduleRoom {
  readonly width: number;
  readonly height: number;
  readonly gap: number;
  /** The label size on a card with plenty of room. */
  readonly font: number;
  readonly rem: number;
  /** Height of the line over a card: its number, the listen button and «Зараз». */
  readonly meta: number;
}

export interface ScheduleGrid {
  readonly columns: number;
  /** Height of the pictures in px. */
  readonly picture: number;
}

/** Border and padding on both sides of a card's label. */
const CARD_SIDES = 30;
/** The gaps, padding and border over and under a card's picture and label. */
const CARD_ENDS = 44;
/** A smaller picture is hard to recognise: from here on the list scrolls instead. */
const MIN_PICTURE = 88;

/**
 * Splits the steps into rows when one row would make the words smaller than the interface text.
 * Null: one row will do. The grid with the largest pictures wins; when no grid fits the height, the
 * list scrolls and the one with the fewest rows does.
 */
export function scheduleGrid(
  labels: readonly string[],
  fontFamily: string,
  room: ScheduleRoom,
): ScheduleGrid | null {
  const font = normalizeFontName(fontFamily);
  const count = labels.length;
  const word = Math.max(0, ...labels.map((label) => widestWordEms(label, font)));
  const minWidth = Math.max(MIN_PICTURE, word * room.rem) + CARD_SIDES;
  const inOneRow = Math.floor((room.width + room.gap) / (minWidth + room.gap));
  if (count <= inOneRow) return null;

  let best: (ScheduleGrid & { rows: number; score: number }) | undefined;
  // Two columns even on the narrowest phone: a single one would no longer be a horizontal schedule.
  for (let columns = 2; columns <= Math.max(2, inOneRow); columns++) {
    const rows = Math.ceil(count / columns);
    const inner = (room.width - (columns - 1) * room.gap) / columns - CARD_SIDES;
    const size = Math.min(room.font, inner / Math.max(1, word));
    const lines = Math.max(0, ...labels.map((label) => textLines(label, font, inner / size)));
    const extras = room.meta + CARD_ENDS + (Number.isFinite(lines) ? lines : 3) * size * 1.15;
    const share = (room.height - (rows - 1) * room.gap) / rows - extras;
    const fits = share >= MIN_PICTURE;
    const score = Math.min(inner, Math.max(share, MIN_PICTURE));
    if (!best || score > best.score || (score === best.score && rows < best.rows)) {
      // A scrolling list shows at least one whole step at a time.
      const height = fits ? share : Math.max(room.height - extras, 72);
      best = { columns, rows, score, picture: Math.floor(Math.min(inner, height)) };
    }
  }
  return best ? { columns: best.columns, picture: best.picture } : null;
}
