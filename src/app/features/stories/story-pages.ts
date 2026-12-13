import {
  MAX_STORY_PAGES,
  MAX_STORY_PAGE_SYMBOLS,
  MAX_STORY_PAGE_TEXT_LENGTH,
  MIN_STORY_PAGES,
  type LetterCase,
  type StoryPage,
} from '../../core/models';

export { MAX_STORY_PAGES, MAX_STORY_PAGE_TEXT_LENGTH, MIN_STORY_PAGES };
export const MAX_PAGE_SYMBOLS = MAX_STORY_PAGE_SYMBOLS;

export type StoryPagesPerSheet = 1 | 2 | 4;
export const STORY_PAGES_PER_SHEET: readonly StoryPagesPerSheet[] = [1, 2, 4];

export interface StoryPrintCell {
  pageNumber: number;
  page: StoryPage;
}

export interface StoryPrintSheet {
  sheetNumber: number;
  cells: StoryPrintCell[];
}

export function addStoryPage(pages: readonly StoryPage[], afterIndex?: number): StoryPage[] {
  if (pages.length >= MAX_STORY_PAGES) return [...pages];
  const empty: StoryPage = { symbolIds: [], text: '' };
  if (afterIndex === undefined || afterIndex < 0 || afterIndex >= pages.length) {
    return [...pages, empty];
  }
  const next = [...pages];
  next.splice(afterIndex + 1, 0, empty);
  return next;
}

export function removeStoryPage(pages: readonly StoryPage[], index: number): StoryPage[] {
  if (pages.length <= MIN_STORY_PAGES || index < 0 || index >= pages.length) {
    return [...pages];
  }
  return pages.filter((_, i) => i !== index);
}

export function moveStoryPage(
  pages: readonly StoryPage[],
  fromIndex: number,
  delta: -1 | 1,
): StoryPage[] {
  const toIndex = fromIndex + delta;
  if (fromIndex < 0 || fromIndex >= pages.length || toIndex < 0 || toIndex >= pages.length) {
    return [...pages];
  }
  const next = [...pages];
  [next[fromIndex], next[toIndex]] = [next[toIndex], next[fromIndex]];
  return next;
}

export function setPageSymbol(
  pages: readonly StoryPage[],
  pageIndex: number,
  slotIndex: 0 | 1,
  symbolId: string | null,
): StoryPage[] {
  if (pageIndex < 0 || pageIndex >= pages.length) return [...pages];
  return pages.map((page, index) => {
    if (index !== pageIndex) return page;
    const ids = [...page.symbolIds.slice(0, MAX_PAGE_SYMBOLS)];
    if (symbolId) {
      if (slotIndex < ids.length) {
        ids[slotIndex] = symbolId;
      } else {
        ids.push(symbolId);
      }
    } else if (slotIndex < ids.length) {
      ids.splice(slotIndex, 1);
    }
    return { ...page, symbolIds: ids.slice(0, MAX_PAGE_SYMBOLS) };
  });
}

export function setPageText(
  pages: readonly StoryPage[],
  pageIndex: number,
  text: string,
): StoryPage[] {
  if (pageIndex < 0 || pageIndex >= pages.length) return [...pages];
  return pages.map((page, index) => (index === pageIndex ? { ...page, text } : page));
}

/** Sets or clears (`undefined`) the teacher's recording of one page. */
export function setPageRecording(
  pages: readonly StoryPage[],
  pageIndex: number,
  recordingId: string | undefined,
): StoryPage[] {
  if (pageIndex < 0 || pageIndex >= pages.length) return [...pages];
  return pages.map((page, index) => {
    if (index !== pageIndex) return page;
    const bare: StoryPage = { symbolIds: page.symbolIds, text: page.text };
    return recordingId ? { ...bare, recordingId } : bare;
  });
}

export function formatStoryText(text: string, letterCase: LetterCase): string {
  switch (letterCase) {
    case 'upper':
      return text.toLocaleUpperCase('uk');
    case 'lower':
      return text.toLocaleLowerCase('uk');
    default:
      return text;
  }
}

export function paginateStory(
  pages: readonly StoryPage[],
  perSheet: StoryPagesPerSheet,
): StoryPrintSheet[] {
  const sheets: StoryPrintSheet[] = [];
  for (let i = 0; i < pages.length; i += perSheet) {
    sheets.push({
      sheetNumber: sheets.length + 1,
      cells: pages.slice(i, i + perSheet).map((page, offset) => ({
        pageNumber: i + offset + 1,
        page,
      })),
    });
  }
  return sheets;
}

/** Ukrainian plural form for page count: "1 сторінка", "2 сторінки", "5 сторінок". */
export function pageCountLabel(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${count} сторінок`;
  if (mod10 === 1) return `${count} сторінка`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} сторінки`;
  return `${count} сторінок`;
}
