import {
  PASSPORT_SECTIONS,
  passportItemText,
  type Passport,
  type PassportItem,
  type PassportSectionId,
  type PassportSectionMeta,
} from '../../core/passport';

/**
 * Splits a passport over A4 sheets. Heights are estimates in millimetres of what the print
 * stylesheet lays out; the print page measures the real sheets and warns when one overflows.
 */
export const PAGE_BODY_MM = 252;
/** Title, photo, name and age on the first sheet. */
export const FIRST_HEADER_MM = 60;
/** The small running title on later sheets. */
export const RUNNING_HEADER_MM = 10;
export const BAND_MM = 12;
const ROW_GAP_MM = 3;
const SECTION_GAP_MM = 4;
const PICTURE_MM = 24;
const LINE_MM = 5.6;
const TEXT_PADDING_MM = 5;
/** Characters of 12.5 pt text that fit on one line of a half-width or full-width item. */
const CHARS_NARROW = 22;
const CHARS_WIDE = 52;

export interface PassportPageBlock {
  readonly id: PassportSectionId;
  readonly items: readonly PassportItem[];
  /** The section started on an earlier sheet. */
  readonly continued: boolean;
}

export interface PassportPage {
  readonly number: number;
  readonly blocks: readonly PassportPageBlock[];
}

export function itemHeightMm(text: string, hasPicture: boolean, wide: boolean): number {
  const lines = Math.max(1, Math.ceil(text.length / (wide ? CHARS_WIDE : CHARS_NARROW)));
  return Math.max(hasPicture ? PICTURE_MM : 0, lines * LINE_MM + TEXT_PADDING_MM);
}

/** Items are laid out two to a row, or one to a row in a wide section. */
function rowsOf(
  items: readonly PassportItem[],
  meta: PassportSectionMeta,
  labels: ReadonlyMap<string, string>,
): { items: PassportItem[]; height: number }[] {
  const perRow = meta.wide ? 1 : 2;
  const rows: { items: PassportItem[]; height: number }[] = [];
  for (let i = 0; i < items.length; i += perRow) {
    const slice = items.slice(i, i + perRow);
    rows.push({
      items: slice,
      height:
        Math.max(
          ...slice.map((item) =>
            itemHeightMm(passportItemText(item, labels), !!item.symbolId, meta.wide),
          ),
        ) + ROW_GAP_MM,
    });
  }
  return rows;
}

/** Sections without items are left out. There is always at least one (empty) sheet. */
export function paginatePassport(
  passport: Passport,
  labels: ReadonlyMap<string, string> = new Map(),
): PassportPage[] {
  const pages: { blocks: PassportPageBlock[] }[] = [{ blocks: [] }];
  let free = PAGE_BODY_MM - FIRST_HEADER_MM;

  const nextPage = () => {
    pages.push({ blocks: [] });
    free = PAGE_BODY_MM - RUNNING_HEADER_MM;
  };

  for (const meta of PASSPORT_SECTIONS) {
    const items = passport.sections[meta.id].filter(
      (item) => passportItemText(item, labels) || item.symbolId,
    );
    if (!items.length) continue;
    const rows = rowsOf(items, meta, labels);
    let index = 0;
    let continued = false;
    while (index < rows.length) {
      // A heading needs room for at least one row, otherwise it would stand alone at the bottom.
      if (BAND_MM + rows[index].height > free && pages.at(-1)!.blocks.length) nextPage();
      let used = BAND_MM;
      const taken: PassportItem[] = [];
      while (index < rows.length && (!taken.length || used + rows[index].height <= free)) {
        used += rows[index].height;
        taken.push(...rows[index].items);
        index++;
      }
      pages.at(-1)!.blocks.push({ id: meta.id, items: taken, continued });
      free -= used + SECTION_GAP_MM;
      if (index < rows.length) {
        nextPage();
        continued = true;
      }
    }
  }
  return pages.map((page, i) => ({ number: i + 1, blocks: page.blocks }));
}
