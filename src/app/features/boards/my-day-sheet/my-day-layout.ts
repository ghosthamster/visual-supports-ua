import type { BoardItem, BoardStyle } from '../../../core/models';
import { isCancelled, stepNumbers } from '../../../core/plan-change';
import {
  formatLabelCase,
  normalizeFontName,
  resolveItemLabel,
  type BoardFontName,
  type SymbolLabelMap,
} from '../board-ui.types';
import { labelLines } from '../label-fit';
import {
  bodyHeight,
  fitText,
  LINE_HEIGHT,
  MM_PER_PT,
  SHEET_WIDTH,
} from '../observation-sheet/observation-layout';

/** Sizes in mm. The styles of the sheet use the same numbers, through the bindings of its template. */
export const HEAD_MM = 16;
export const GAP_MM = 2;
/** The line «Що розповісти вдома» with the gap over it. */
export const TELL_MM = 14;
/** The place to draw or write what the child liked: it takes all that the steps leave. */
const MIN_LIKED_MM = 38;
/** The border and the padding of a card, on both sides together. */
export const CARD_INSET_MM = 4.6;
export const CARD_GAP_MM = 3;
export const NUMBER_MM = 5;
/** The box to tick and the line beside it, with the gap over them. */
export const MARK_MM = 11;
/** Smaller pictures are hard to point to, so the steps go on to a second sheet instead. */
const MIN_PICTURE_MM = 28;
/** Few steps stand one under another, more of them in two columns. */
const ONE_COLUMN_STEPS = 3;
const MAX_PICTURE_MM = { 1: 56, 2: 44 } as const;
const MAX_PT = { 1: 24, 2: 16 } as const;
const MIN_PT = 9;
/** Only for a word that would otherwise be broken in the middle. */
const FLOOR_PT = 7;

export interface MyDayStep {
  /** Null for a cancelled step. */
  readonly number: number | null;
  readonly symbolId: string;
  readonly text: string;
}

export interface MyDayCard extends MyDayStep {
  readonly pt: number;
}

export interface MyDayPage {
  readonly cards: readonly MyDayCard[];
  /** The height of «Мені сподобалось»; only the last page has it. */
  readonly likedMm: number;
}

export interface MyDayLayout {
  readonly pages: readonly MyDayPage[];
  readonly columns: 1 | 2;
  readonly cardMm: number;
  readonly pictureMm: number;
  /** The most that a text can take: a longer one is cut, so that the box to tick stays in its card. */
  readonly wordRoomMm: number;
}

/** The steps of this very day, with its change of plan, in the letters the child knows them by. */
export function myDaySteps(
  items: readonly BoardItem[],
  labels: SymbolLabelMap,
  letterCase: BoardStyle['letterCase'],
): MyDayStep[] {
  const numbers = stepNumbers(items);
  return items.flatMap((item, i) => {
    if (!item.symbolId) return [];
    const text = [item.heading?.trim(), resolveItemLabel(item, labels).trim()]
      .filter(Boolean)
      .join(' · ');
    return {
      number: isCancelled(item) ? null : numbers[i],
      symbolId: item.symbolId,
      text: formatLabelCase(text, letterCase),
    };
  });
}

/** The largest size at which the whole text fits, on as many lines as the card has room for. */
function wordPt(text: string, widthMm: number, roomMm: number, maxPt: number, font: BoardFontName) {
  for (let pt = maxPt; pt >= FLOOR_PT; pt -= 0.5) {
    if (labelLines(text, font, widthMm, pt) * pt * LINE_HEIGHT * MM_PER_PT <= roomMm) return pt;
  }
  return MIN_PT;
}

/**
 * Puts the rows of cards on as few sheets as the smallest card allows, each where it leaves the
 * cards highest. All cards of a print are equal, so no step looks more important than another.
 */
function spread(rows: number, minCardMm: number, fullMm: number, lastMm: number) {
  const height = (room: number, count: number) => (room + GAP_MM) / count - GAP_MM;
  for (let sheets = 1; ; sheets++) {
    const rooms = Array.from({ length: sheets }, (_, i) => (i === sheets - 1 ? lastMm : fullMm));
    const counts = rooms.map(() => 0);
    for (let row = 0; row < rows; row++) {
      const heights = rooms.map((room, i) => height(room, counts[i] + 1));
      counts[heights.indexOf(Math.max(...heights))]++;
    }
    const used = rooms.map((room, i) => (counts[i] ? height(room, counts[i]) : room));
    const cardMm = Math.min(...used);
    // With a row on every sheet more sheets cannot help.
    if (cardMm >= minCardMm || sheets >= rows) return { counts, cardMm };
  }
}

export function layOutMyDay(
  steps: readonly MyDayStep[],
  attribution: string,
  fontFamily = '',
): MyDayLayout {
  const font = normalizeFontName(fontFamily);
  const columns = steps.length <= ONE_COLUMN_STEPS ? 1 : 2;
  const columnMm = (SHEET_WIDTH - (columns - 1) * GAP_MM) / columns;
  const fullMm = bodyHeight(attribution) - HEAD_MM;
  const lastMm = fullMm - GAP_MM - MIN_LIKED_MM - TELL_MM;
  const usualMm = MAX_PICTURE_MM[columns] + CARD_INSET_MM;
  const rows = Math.ceil(steps.length / columns);

  for (let minMm = MIN_PICTURE_MM + CARD_INSET_MM; ;) {
    const { counts, cardMm: roomMm } = spread(rows, minMm, fullMm, lastMm);
    const cardMm = Math.min(roomMm, Math.max(usualMm, minMm));
    const pictureMm = Math.min(cardMm - CARD_INSET_MM, MAX_PICTURE_MM[columns]);
    const wordMm = columnMm - CARD_INSET_MM - CARD_GAP_MM - pictureMm;
    const besideWordMm = CARD_INSET_MM + NUMBER_MM + MARK_MM;
    const neededMm =
      besideWordMm +
      Math.max(0, ...steps.map(({ text }) => fitText(text, wordMm, MIN_PT, font).heightMm));
    // A very long text makes the cards higher, up to a sheet for a row.
    if (neededMm > cardMm && minMm < lastMm) {
      minMm = Math.min(lastMm, Math.max(neededMm, minMm + 5));
      continue;
    }

    const wordRoomMm = cardMm - besideWordMm;
    const cards = steps.map((step): MyDayCard => ({
      ...step,
      pt: wordPt(step.text, wordMm, wordRoomMm, MAX_PT[columns], font),
    }));
    let from = 0;
    const pages = counts.map((count, i): MyDayPage => {
      const page = cards.slice(from, (from += count * columns));
      const free = fullMm - TELL_MM - count * (cardMm + GAP_MM);
      return { cards: page, likedMm: i === counts.length - 1 ? free : 0 };
    });
    return { pages, columns, cardMm, pictureMm, wordRoomMm };
  }
}
