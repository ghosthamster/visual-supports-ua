import type { Board, BoardItem } from '../../../core/models';
import { usualPlan } from '../../../core/plan-change';
import { resolveItemLabel, type BoardFontName, type SymbolLabelMap } from '../board-ui.types';
import { fitLabel, labelLines } from '../label-fit';

/** How many days one sheet is for: a school week or two. */
export const OBSERVATION_DAYS = [5, 10] as const;
export type ObservationDays = (typeof OBSERVATION_DAYS)[number];

/** What the adult writes in a cell. */
export const OBSERVATION_MARKS = [
  { mark: 'С', meaning: 'сам(а)' },
  { mark: 'П', meaning: 'з підказкою' },
  { mark: 'Д', meaning: 'з допомогою' },
  { mark: '–', meaning: 'не робили' },
] as const;

/** Sizes in mm. The styles of the sheet use the same numbers, through the bindings of its template. */
/** In the contrast theme a sheet prints with a frame, which takes about 1 mm of its inside each way. */
const FRAME_MM = 1.1;
export const SHEET_WIDTH = 186 - FRAME_MM;
/** The inside of the shorter sheet that Firefox prints (see print-sheet.scss), so one layout fits all. */
const SHEET_HEIGHT = 266 - FRAME_MM;
/** Room for the outer border of the table, on both sides together. */
const TABLE_INSET_MM = 0.6;
export const HEAD_ROW_MM = 12;
export const KEY_MM = 9;
export const NOTES_TITLE_MM = 9;
export const NOTE_LINE_MM = 9;
const MIN_NOTE_LINES = 3;
const MAX_NOTE_LINES = 8;
const ROW_MM = 16;
/** The number, the picture and the gaps beside a word. */
const BESIDE_WORD_MM = 26;
const DAY_MM: Record<ObservationDays, number> = { 5: 22, 10: 12 };
export const LINE_HEIGHT = 1.2;
export const MM_PER_PT = 25.4 / 72;
/** The size of a text too long for its place: it takes more lines instead, and the row grows. */
const LONG_TEXT_PT = 9;

export interface ObservationStep {
  readonly number: number;
  readonly symbolId: string;
  readonly text: string;
}

export interface ObservationRow extends ObservationStep {
  readonly pt: number;
  readonly heightMm: number;
}

export interface ObservationPage {
  readonly rows: readonly ObservationRow[];
  /** Lines for notes; only the last page has them. */
  readonly noteLines: number;
}

export interface ObservationLayout {
  readonly pages: readonly ObservationPage[];
  readonly titlePt: number;
  readonly titleMm: number;
  /** The column of the steps takes the rest of the width. */
  readonly dayMm: number;
}

/**
 * The steps of the usual plan: a sheet for a week or two does not follow the change of one day. The
 * heading of a step («8:30») is part of what the child sees, so it stands before the word.
 */
export function observationSteps(
  items: readonly BoardItem[],
  labels: SymbolLabelMap,
): ObservationStep[] {
  return usualPlan(items)
    .filter((item) => !!item.symbolId)
    .map((item, i) => ({
      number: i + 1,
      symbolId: item.symbolId!,
      text: [item.heading?.trim(), resolveItemLabel(item, labels).trim()]
        .filter(Boolean)
        .join(' · '),
    }));
}

/** A text in its place: whole words, with as many lines as they need. */
export function fitText(
  text: string,
  widthMm: number,
  maxPt: number,
  font: BoardFontName = 'Nunito',
): { pt: number; heightMm: number } {
  const fit = fitLabel(text, { widthMm, font, maxPt, lines: 2 });
  let { pt, lines } = fit;
  if (!fit.fits) {
    pt = LONG_TEXT_PT;
    lines = labelLines(text, font, widthMm, pt);
    // One endless word: it can only be broken.
    if (!Number.isFinite(lines)) lines = Math.ceil((text.length * pt * MM_PER_PT) / widthMm) + 1;
  }
  return { pt, heightMm: lines * pt * LINE_HEIGHT * MM_PER_PT };
}

/** The part of a sheet that its footer leaves: the gap, the line, the text under it. */
export function bodyHeight(attribution: string): number {
  if (!attribution.trim()) return SHEET_HEIGHT;
  const lines = labelLines(attribution, 'Nunito', SHEET_WIDTH - 9, 7.5);
  return SHEET_HEIGHT - 7 - (Number.isFinite(lines) ? lines : 3) * 7.5 * 1.25 * MM_PER_PT;
}

/** Puts the rows on sheets, none of them cut, with room for notes under the last one. */
export function layOutObservation(
  board: Pick<Board, 'title'>,
  steps: readonly ObservationStep[],
  days: ObservationDays,
  attribution: string,
): ObservationLayout {
  const dayMm = DAY_MM[days];
  const stepMm = SHEET_WIDTH - TABLE_INSET_MM - days * dayMm;
  const title = fitText(board.title, SHEET_WIDTH, 16);
  const titleMm = title.heightMm + 7;
  const rows = steps.map((step): ObservationRow => {
    const { pt, heightMm } = fitText(step.text, stepMm - BESIDE_WORD_MM, 12);
    return { ...step, pt, heightMm: Math.max(ROW_MM, Math.ceil(heightMm + 2)) };
  });

  const room = bodyHeight(attribution) - titleMm - KEY_MM - HEAD_ROW_MM - 1;
  const notes = (lines: number) => NOTES_TITLE_MM + lines * NOTE_LINE_MM;
  const pages: ObservationPage[] = [];
  let rest = rows;
  for (;;) {
    const height = rest.reduce((sum, row) => sum + row.heightMm, 0);
    if (height + notes(MIN_NOTE_LINES) <= room || rest.length <= 1) {
      const lines = Math.floor((room - height - NOTES_TITLE_MM) / NOTE_LINE_MM);
      pages.push({
        rows: rest,
        noteLines: Math.max(0, Math.min(MAX_NOTE_LINES, lines)),
      });
      break;
    }
    let used = rest[0].heightMm;
    let count = 1;
    // The notes never stand alone on a sheet: at least one step goes with them.
    while (count < rest.length - 1 && used + rest[count].heightMm <= room) {
      used += rest[count++].heightMm;
    }
    pages.push({ rows: rest.slice(0, count), noteLines: 0 });
    rest = rest.slice(count);
  }
  return { pages, titlePt: title.pt, titleMm, dayMm };
}
