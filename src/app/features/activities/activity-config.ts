import { ARASAAC_ATTRIBUTION, SymbolRecord } from '../../core/models';
import { arasaacImageUrl, resolveVocabularyEntry } from '../card-sets/card-sets.data';
import { clampRows } from './tracing';

export const TYPES = [
  { id: 'pairs', title: 'Знайди пару', quantity: 'Кількість пар', min: 3, max: 8 },
  { id: 'lotto', title: 'Лото', quantity: 'Кількість малюнків', min: 4, max: 24 },
  { id: 'sort', title: 'Сортування', quantity: 'Кількість карток', min: 2, max: 8 },
  { id: 'same', title: 'Знайди такий самий', quantity: 'Кількість рядків', min: 1, max: 6 },
  { id: 'colour', title: 'Розмальовка', quantity: 'Кількість малюнків', min: 1, max: 24 },
  { id: 'trace', title: 'Пиши по пунктиру', quantity: 'Кількість малюнків', min: 1, max: 12 },
] as const;

export type Kind = (typeof TYPES)[number]['id'];

export interface Options {
  title: string;
  count: number;
  labels: boolean;
  seed: number;
}

export interface Category {
  name: string;
  image: string | null;
}

export type ColouringLabel = 'none' | 'plain' | 'outline';

export interface ColouringConfig {
  /** Pictures per A4 sheet. */
  perPage: 1 | 2 | 4;
  label: ColouringLabel;
}

export const COLOURING_PER_PAGE = [1, 2, 4] as const;
export const COLOURING_LABELS: readonly { id: ColouringLabel; title: string }[] = [
  { id: 'none', title: 'Без підпису' },
  { id: 'plain', title: 'Звичайний підпис' },
  { id: 'outline', title: 'Підпис контуром (можна розфарбувати)' },
];

export type TracingSize = 'large' | 'medium';
/** `dotted`: dotted contour on a pale fill. `outline`: thin solid contour of hollow letters. */
export type TracingStyle = 'dotted' | 'outline';
/** `app` follows the letter-case setting of the app. */
export type TracingCase = 'app' | 'upper' | 'lower';

export interface TracingConfig {
  /** `text`: the typed words. `pictures`: the labels of the chosen pictures. */
  source: 'text' | 'pictures';
  text: string;
  /** Traceable copies after the solid model. */
  copies: 2 | 3 | 4;
  size: TracingSize;
  style: TracingStyle;
  /** Ruled lines (one word each) per sheet. */
  rows: number;
  picture: boolean;
  letterCase: TracingCase;
}

export const TRACING_TEXT_MAX = 400;
export const TRACING_STYLES: readonly { id: TracingStyle; title: string }[] = [
  { id: 'dotted', title: 'Пунктир' },
  { id: 'outline', title: 'Суцільний контур' },
];
export const TRACING_CASES: readonly { id: TracingCase; title: string }[] = [
  { id: 'app', title: 'Як у налаштуваннях' },
  { id: 'upper', title: 'ВЕЛИКІ літери' },
  { id: 'lower', title: 'малі літери' },
];

export interface ActivityConfig {
  kind: Kind;
  options: Record<Kind, Options>;
  pictures: string[];
  words: boolean;
  side: number;
  boards: number;
  columns: number;
  categories: Category[];
  choices: number;
  colouring: ColouringConfig;
  tracing: TracingConfig;
}

// Vocabulary keys resolve against the pinned dictionary. Other keys point into IndexedDB.
// Neither photo bytes nor arbitrary URLs are ever saved in the worksheet settings.
export function vocabularyPicture(key: string): SymbolRecord | undefined {
  if (!key.startsWith('word:')) return undefined;
  const entry = resolveVocabularyEntry(key.slice(5));
  if (!entry?.arasaacId) return undefined;
  return {
    id: 'arasaac:' + entry.arasaacId,
    source: 'arasaac',
    sourceId: String(entry.arasaacId),
    labelUk: entry.uk,
    keywords: [],
    attribution: ARASAAC_ATTRIBUTION,
    imageUrl: arasaacImageUrl(entry.arasaacId),
  };
}

export const STARTER = [
  'яблуко',
  'кубики',
  'банан',
  'пазл',
  'печиво',
  'машинка',
  'суп',
  'конструктор',
].map((label) => 'word:' + label);
export const STORAGE_KEY = 'vs.activities.v1';

const initial: ActivityConfig = {
  kind: 'pairs',
  options: {
    pairs: { title: 'Знайди пару', count: 6, labels: true, seed: 1 },
    lotto: { title: 'Лото', count: 24, labels: true, seed: 1 },
    sort: { title: 'Сортування', count: 6, labels: true, seed: 1 },
    same: { title: 'Знайди такий самий', count: 5, labels: false, seed: 1 },
    colour: { title: 'Розмальовка', count: 4, labels: false, seed: 1 },
    trace: { title: 'Пиши по пунктиру', count: 5, labels: false, seed: 1 },
  },
  pictures: STARTER,
  words: false,
  side: 2,
  boards: 2,
  columns: 2,
  categories: ['Їжа', 'Іграшки', 'Одяг'].map((name) => ({ name, image: null })),
  choices: 4,
  colouring: { perPage: 2, label: 'plain' },
  tracing: {
    source: 'text',
    text: 'мама, тато, баба, дід, кіт',
    copies: 3,
    size: 'large',
    style: 'dotted',
    rows: 5,
    picture: true,
    letterCase: 'app',
  },
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validColouring(value: ColouringConfig) {
  return (
    isObject(value) &&
    (COLOURING_PER_PAGE as readonly number[]).includes(value.perPage) &&
    COLOURING_LABELS.some(({ id }) => id === value.label)
  );
}

function validTracing(value: TracingConfig) {
  return (
    isObject(value) &&
    (value.source === 'text' || value.source === 'pictures') &&
    typeof value.text === 'string' &&
    value.text.length <= TRACING_TEXT_MAX &&
    [2, 3, 4].includes(value.copies) &&
    (value.size === 'large' || value.size === 'medium') &&
    TRACING_STYLES.some(({ id }) => id === value.style) &&
    Number.isInteger(value.rows) &&
    value.rows >= 3 &&
    value.rows <= 12 &&
    typeof value.picture === 'boolean' &&
    TRACING_CASES.some(({ id }) => id === value.letterCase)
  );
}

export function loadConfig(storage: Storage | null): ActivityConfig {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return initial;
    const stored: unknown = JSON.parse(raw);
    if (!isObject(stored)) return initial;
    // Settings saved before a worksheet type existed get its defaults instead of being lost.
    const value = {
      ...initial,
      ...stored,
      options: { ...initial.options, ...(isObject(stored['options']) ? stored['options'] : {}) },
      colouring: stored['colouring'] === undefined ? initial.colouring : stored['colouring'],
      tracing: stored['tracing'] === undefined ? initial.tracing : stored['tracing'],
    } as ActivityConfig;
    if (
      validColouring(value.colouring) &&
      validTracing(value.tracing) &&
      TYPES.some(({ id }) => id === value.kind) &&
      TYPES.every(({ id, min, max }) => {
        const opts = value.options[id];
        return (
          isObject(opts) &&
          typeof opts.title === 'string' &&
          opts.title.length <= 48 &&
          Number.isInteger(opts.count) &&
          opts.count >= min &&
          opts.count <= max &&
          typeof opts.labels === 'boolean' &&
          Number.isSafeInteger(opts.seed)
        );
      }) &&
      Array.isArray(value.pictures) &&
      value.pictures.every((key) => typeof key === 'string') &&
      typeof value.words === 'boolean' &&
      [2, 3, 4].includes(value.side) &&
      [2, 3, 4, 5, 6].includes(value.boards) &&
      [2, 3].includes(value.columns) &&
      [4, 5].includes(value.choices) &&
      Array.isArray(value.categories) &&
      value.categories.length === 3 &&
      value.categories.every(
        ({ name, image }) =>
          typeof name === 'string' &&
          name.length <= 24 &&
          (image === null || typeof image === 'string'),
      )
    ) {
      // A stored line count the select does not offer would leave it blank.
      const { size, rows } = value.tracing;
      return { ...value, tracing: { ...value.tracing, rows: clampRows(rows, size) } };
    }
  } catch {
    // Corrupt or unavailable storage should not prevent printing.
  }
  return initial;
}
