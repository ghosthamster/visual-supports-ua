import type { ContentEdit } from './content-edit';
import { type PictureSwap, swapPicture } from './picture-swap';

/** Opaque `#rgb` / `#rrggbb` only: what the editor's colour input produces. */
export function isOpaqueHexColor(color: unknown): color is string {
  return typeof color === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color.trim());
}

export const SCALE_LEVEL_COUNTS = [3, 5] as const;
export type ScaleLevelCount = (typeof SCALE_LEVEL_COUNTS)[number];

export const SCALE_ORIENTATIONS = ['vertical', 'horizontal'] as const;
export type ScaleOrientation = (typeof SCALE_ORIENTATIONS)[number];

export const MAX_SCALE_TITLE_LENGTH = 60;
export const MAX_SCALE_LABEL_LENGTH = 40;
export const MAX_SCALE_DESCRIPTION_LENGTH = 120;
export const MAX_SCALE_STRATEGY_LENGTH = 160;

/**
 * Default cool/green-to-red palettes. Every swatch has WCAG AA contrast (>= 4.5:1)
 * with its readable foreground (`pickReadableTextColor`) and strong visual contrast on paper.
 */
export const SCALE_COLORS_5 = ['#1f5c99', '#246b42', '#8c5a0b', '#b04a10', '#b8332a'] as const;
export const SCALE_COLORS_3 = ['#246b42', '#8c5a0b', '#b8332a'] as const;

export interface ScaleColorSwatch {
  readonly hex: string;
  readonly nameUk: string;
}

export const SCALE_COLOR_PALETTE: readonly ScaleColorSwatch[] = [
  { hex: '#1f5c99', nameUk: 'Синій' },
  { hex: '#1b6b63', nameUk: 'Бірюзовий' },
  { hex: '#246b42', nameUk: 'Зелений' },
  { hex: '#8c5a0b', nameUk: 'Бурштиновий' },
  { hex: '#e8b923', nameUk: 'Жовтий' },
  { hex: '#b04a10', nameUk: 'Помаранчевий' },
  { hex: '#b8332a', nameUk: 'Червоний' },
  { hex: '#6b3fa0', nameUk: 'Фіолетовий' },
  { hex: '#4b5563', nameUk: 'Сірий' },
];

/** How a level's number is spoken: the voice dictionary keys numbers as words, not digits. */
export const SCALE_NUMBER_WORDS: readonly string[] = [
  'нуль',
  'один',
  'два',
  'три',
  'чотири',
  "п'ять",
  'шість',
  'сім',
  'вісім',
  "дев'ять",
  'десять',
];

/** Everything a level says aloud, in order: its number, its label and its strategy. */
export function scaleLevelSpeech(
  level: Pick<ScaleLevel, 'number' | 'label' | 'strategy'>,
): string[] {
  return [
    SCALE_NUMBER_WORDS[level.number] ?? String(level.number),
    level.label,
    ...(level.strategy ? [level.strategy] : []),
  ];
}

export interface ScaleLevel {
  /** 1-based level number: 1..3 or 1..5. */
  number: number;
  /** CSS colour (hex) for this level. */
  color: string;
  /** Short Ukrainian label (e.g. «Шепіт»). */
  label: string;
  /** Optional calm clarification in present tense. */
  description?: string;
  /** Library symbol id (e.g. `arasaac:5936` or `photo:<uuid>`), or null when unset. */
  symbolId: string | null;
  /** Optional "what I can do" strategy. */
  strategy?: string;
  /** The teacher's own recording of this level (stored in the `recordings` table). */
  recordingId?: string;
}

export interface Scale {
  id: string;
  title: string;
  levelCount: ScaleLevelCount;
  levels: ScaleLevel[];
  orientation: ScaleOrientation;
  /** Whether tapping a level speaks it aloud in child show mode. */
  sound: boolean;
  createdAt: number;
  updatedAt: number;
  contentEdit?: ContentEdit;
}

export function defaultScaleColors(levelCount: ScaleLevelCount): readonly string[] {
  return levelCount === 3 ? SCALE_COLORS_3 : SCALE_COLORS_5;
}

export function defaultScaleLevels(levelCount: ScaleLevelCount): ScaleLevel[] {
  const colors = defaultScaleColors(levelCount);
  return colors.map((color, index) => ({
    number: index + 1,
    color,
    label: `Рівень ${index + 1}`,
    symbolId: null,
  }));
}

/**
 * Resize to `targetCount` levels. `spare` holds levels previously cut off the end (in order);
 * when growing, they are restored before defaults are generated.
 */
export function resizeScaleLevels(
  levels: readonly ScaleLevel[],
  targetCount: ScaleLevelCount,
  spare: readonly ScaleLevel[] = [],
): ScaleLevel[] {
  const colors = defaultScaleColors(targetCount);
  return Array.from({ length: targetCount }, (_, index) => {
    const existing = levels[index] ?? spare[index - levels.length];
    if (existing) {
      return {
        ...existing,
        number: index + 1,
      };
    }
    return {
      number: index + 1,
      color: colors[index],
      label: `Рівень ${index + 1}`,
      symbolId: null,
    };
  });
}

export function scaleUsesSymbol(scale: Scale, symbolId: string): boolean {
  return scale.levels.some((level) => level.symbolId === symbolId);
}

export function clearScaleSymbol(scale: Scale, symbolId: string, now: number): Scale {
  return {
    ...scale,
    levels: scale.levels.map((level) =>
      level.symbolId === symbolId ? { ...level, symbolId: null } : level,
    ),
    updatedAt: Math.max(now, scale.updatedAt + 1),
  };
}

export function swapScalePicture(scale: Scale, swap: PictureSwap): Scale {
  return { ...scale, levels: scale.levels.map((level) => swapPicture(level, swap)) };
}

export function validScaleLevel(level: ScaleLevel, expectedNumber: number): boolean {
  return (
    !!level &&
    typeof level === 'object' &&
    level.number === expectedNumber &&
    isOpaqueHexColor(level.color) &&
    typeof level.label === 'string' &&
    !!level.label.trim() &&
    (level.description === undefined || typeof level.description === 'string') &&
    (level.symbolId === null || (typeof level.symbolId === 'string' && !!level.symbolId.trim())) &&
    (level.strategy === undefined || typeof level.strategy === 'string') &&
    (level.recordingId === undefined ||
      (typeof level.recordingId === 'string' && !!level.recordingId))
  );
}

export function validScale(scale: Scale): boolean {
  return (
    !!scale &&
    typeof scale === 'object' &&
    typeof scale.title === 'string' &&
    !!scale.title.trim() &&
    SCALE_LEVEL_COUNTS.includes(scale.levelCount) &&
    SCALE_ORIENTATIONS.includes(scale.orientation) &&
    typeof scale.sound === 'boolean' &&
    Number.isFinite(scale.createdAt) &&
    Number.isFinite(scale.updatedAt) &&
    Array.isArray(scale.levels) &&
    scale.levels.length === scale.levelCount &&
    scale.levels.every((level, index) => validScaleLevel(level, index + 1))
  );
}

/** The last stored texts of a scale. Labels of levels cut off since then stay. */
export interface StoredScaleTexts {
  readonly title: string;
  /** By level number. */
  readonly labels: ReadonlyMap<number, string>;
}

/**
 * What can be stored of a draft with empty fields, so that one of them never holds back the other
 * edits: an empty title or label keeps its last stored text.
 */
export function storableScale(draft: Scale, stored: StoredScaleTexts): Scale {
  return {
    ...draft,
    title: draft.title.trim() ? draft.title : stored.title,
    levels: draft.levels.map((level) =>
      level.label.trim()
        ? level
        : { ...level, label: stored.labels.get(level.number) ?? `Рівень ${level.number}` },
    ),
  };
}
