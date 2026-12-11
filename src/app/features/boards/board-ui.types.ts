import { BoardItem, LetterCase, SymbolSize } from '../../core/models';

export type BoardMode = 'edit' | 'show' | 'print';

export type SymbolImageMap = Record<string, string>;
export type SymbolLabelMap = Record<string, string>;

export type BoardFontName = 'Nunito' | 'Andika';

export interface ColorSwatch {
  value: string;
  labelUk: string;
}

export interface FontOption {
  value: BoardFontName;
  labelUk: string;
}

export interface SizeSpec {
  size: SymbolSize;
  labelUk: string;
  printMm: number;
  screenPx: number;
}

export const SYMBOL_SIZES: readonly SizeSpec[] = [
  { size: 'S', labelUk: 'S (35 мм)', printMm: 35, screenPx: 118 },
  { size: 'M', labelUk: 'M (48 мм)', printMm: 48, screenPx: 158 },
  { size: 'L', labelUk: 'L (64 мм)', printMm: 64, screenPx: 204 },
  { size: 'XL', labelUk: 'XL (80 мм)', printMm: 80, screenPx: 248 },
];

export const BOARD_FONT_OPTIONS: readonly FontOption[] = [
  { value: 'Nunito', labelUk: 'Nunito (м’який, округлий)' },
  { value: 'Andika', labelUk: 'Andika (чіткий для читання)' },
];

const BOARD_FONT_STACKS: Record<BoardFontName, string> = {
  Nunito: "'Nunito', system-ui, -apple-system, sans-serif",
  Andika: "'Andika', system-ui, -apple-system, sans-serif",
};

/**
 * Normalises stored font values (bare names such as 'Nunito'/'Andika' or legacy CSS stacks)
 * to a canonical bare font name matching the data layer.
 */
export function normalizeFontName(fontFamily: string | undefined | null): BoardFontName {
  const raw = (fontFamily ?? '').trim().toLowerCase();
  if (raw.includes('andika')) {
    return 'Andika';
  }
  return 'Nunito';
}

/** Maps a stored bare font name (or legacy CSS stack) to a CSS font-family stack. */
export function resolveBoardFontStack(fontFamily: string | undefined | null): string {
  return BOARD_FONT_STACKS[normalizeFontName(fontFamily)];
}

export const BOARD_COLOR_SWATCHES: readonly ColorSwatch[] = [
  { value: '#ffffff', labelUk: 'Білий' },
  { value: '#eef5fc', labelUk: 'Ніжно-блакитний' },
  { value: '#edf7f1', labelUk: 'М’ятний' },
  { value: '#fdf6e7', labelUk: 'Теплий пісочний' },
  { value: '#f5effb', labelUk: 'Лавандовий' },
  { value: '#fef0ec', labelUk: 'Персиковий' },
  { value: '#f0f3f6', labelUk: 'Світло-сірий' },
  { value: '#eaf7f7', labelUk: 'Бірюзовий' },
];

export const STEP_COLOR_SWATCHES: readonly ColorSwatch[] = [
  { value: '#d64545', labelUk: 'Червоний' },
  { value: '#2f8f5b', labelUk: 'Зелений' },
  { value: '#2f6fb8', labelUk: 'Синій' },
  { value: '#d97b29', labelUk: 'Помаранчевий' },
  { value: '#7a4eb8', labelUk: 'Фіолетовий' },
  { value: '#1e8a8a', labelUk: 'Бірюзовий' },
  { value: '#4c5a6b', labelUk: 'Графітовий' },
];

export const DEFAULT_FIRST_THEN_HEADINGS: readonly string[] = ['Спочатку', 'Потім', 'Потім'];
export const DEFAULT_FIRST_THEN_COLORS: readonly string[] = ['#d64545', '#2f8f5b', '#2f6fb8'];

export function formatLabelCase(text: string, letterCase: LetterCase): string {
  if (!text) {
    return '';
  }
  switch (letterCase) {
    case 'upper':
      return text.toLocaleUpperCase('uk-UA');
    case 'lower':
      return text.toLocaleLowerCase('uk-UA');
    case 'asTyped':
      return text;
  }
}

export function resolveItemLabel(
  item: BoardItem | undefined,
  symbolLabels: SymbolLabelMap,
): string {
  if (!item) {
    return '';
  }
  const override = item.label?.trim();
  if (override) {
    return override;
  }
  if (item.symbolId && symbolLabels[item.symbolId]) {
    return symbolLabels[item.symbolId];
  }
  return '';
}

export function resolveItemImage(
  item: BoardItem | undefined,
  symbolImages: SymbolImageMap,
): string | null {
  if (!item?.symbolId) {
    return null;
  }
  return symbolImages[item.symbolId] ?? null;
}

export function createEmptyBoardItem(heading?: string, color?: string): BoardItem {
  return {
    symbolId: null,
    done: false,
    ...(heading !== undefined ? { heading } : {}),
    ...(color !== undefined ? { color } : {}),
  };
}
