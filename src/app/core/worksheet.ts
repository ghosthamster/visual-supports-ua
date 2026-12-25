import type { ContentEdit } from './content-edit';
import type { PictureSwap } from './picture-swap';

/**
 * The kinds of worksheets, their settings, and a worksheet saved under a name. The feature's own
 * data (ready sequences, topics, the dictionary) stays out of here: this file is part of every page
 * that counts the uses of a picture.
 */

/** Longest dictionary key, symbol id or other key taken from a file. */
const MAX_KEY = 120;

export const TYPES = [
  { id: 'pairs', title: 'Знайди пару', quantity: 'Кількість пар', min: 3, max: 8 },
  { id: 'lotto', title: 'Лото', quantity: 'Кількість малюнків', min: 4, max: 24 },
  { id: 'sort', title: 'Сортування', quantity: 'Кількість карток', min: 2, max: 8 },
  { id: 'same', title: 'Знайди такий самий', quantity: 'Кількість рядків', min: 1, max: 6 },
  { id: 'colour', title: 'Розмальовка', quantity: 'Кількість малюнків', min: 1, max: 24 },
  { id: 'trace', title: 'Пиши по пунктиру', quantity: 'Кількість малюнків', min: 1, max: 12 },
  { id: 'sequence', title: 'Послідовність', quantity: 'Кількість кроків', min: 2, max: 6 },
  { id: 'connect', title: 'З’єднай лінією', quantity: 'Кількість малюнків', min: 3, max: 6 },
  { id: 'work', title: 'Моя робота', quantity: 'Кількість завдань', min: 2, max: 5 },
] as const;

export type Kind = (typeof TYPES)[number]['id'];

export interface Category {
  name: string;
  image: string | null;
}

export interface SortingConfig {
  /** `topics`: columns and cards from the checked topics. `custom`: the teacher's own. */
  source: 'topics' | 'custom';
  /** Three different topic ids. The first `columns` of them are used. */
  topics: string[];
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
/** `dotted`: a dashed line along each stroke. `outline`: hollow letters, to write inside them. */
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

export type SequencingSize = 'large' | 'medium';

export interface CustomSequenceStep {
  key: string;
  label: string;
}

export interface SequencingConfig {
  /** `preset`: built-in sequence from `BUILTIN_SEQUENCES`. `custom`: teacher's picked steps. */
  source: 'preset' | 'custom';
  presetId: string;
  customSteps: CustomSequenceStep[];
  /** Show step numbers (1..N) as hints on the cut-out cards. */
  cardNumbers: boolean;
  /** Print a second page showing the steps in the correct 1..N order. */
  answerKey: boolean;
  size: SequencingSize;
}

export const SEQUENCING_MIN_STEPS = 2;
export const SEQUENCING_MAX_STEPS = 6;
export const SEQUENCING_LABEL_MAX = 48;

export interface ConnectConfig {
  /** Letter case of the words in the right column. `app` follows the app setting. */
  letterCase: TracingCase;
  /** Print a second page with the correct lines drawn in light grey. */
  answerKey: boolean;
}

export const CONNECT_MIN = 3;
export const CONNECT_MAX = 6;

/** «Моя робота»: a strip of signs for tasks a pupil does alone, and what comes after them. */
export interface WorkConfig {
  /** Picture key of «Потім»; null until the teacher picks one. */
  then: string | null;
  /** The strip goes from top to bottom or from left to right. */
  direction: 'down' | 'across';
}

/** The settings that only some kinds have. */
export interface KindSettings {
  words: boolean;
  side: number;
  boards: number;
  columns: number;
  categories: Category[];
  sorting: SortingConfig;
  choices: number;
  colouring: ColouringConfig;
  tracing: TracingConfig;
  sequencing: SequencingConfig;
  connect: ConnectConfig;
  work: WorkConfig;
}

export const KIND_SETTINGS: Readonly<Record<Kind, readonly (keyof KindSettings)[]>> = {
  pairs: ['words'],
  lotto: ['side', 'boards'],
  sort: ['columns', 'categories', 'sorting'],
  same: ['choices'],
  colour: ['colouring'],
  trace: ['tracing'],
  sequence: ['sequencing'],
  connect: ['connect'],
  work: ['work'],
};

/** What every kind has, and the settings of its own kind. */
export type WorksheetSettings = {
  count: number;
  labels: boolean;
  seed: number;
} & Partial<KindSettings>;

export const MAX_WORKSHEET_TITLE_LENGTH = 48;
export const MAX_WORKSHEET_PICTURES = 500;
export const MAX_CATEGORY_LENGTH = 24;

/** What the teacher edits. */
export interface WorksheetContent {
  title: string;
  kind: Kind;
  /** Dictionary keys (`word:…`) or symbol ids. A photo is only its id here, never a copy. */
  pictures: string[];
  settings: WorksheetSettings;
}

/** A worksheet saved under a name. */
export interface Worksheet extends WorksheetContent {
  id: string;
  createdAt: number;
  updatedAt: number;
  contentEdit?: ContentEdit;
}

export function kindTitle(kind: Kind): string {
  return TYPES.find(({ id }) => id === kind)!.title;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validColouring(value: ColouringConfig) {
  return (
    isObject(value) &&
    (COLOURING_PER_PAGE as readonly number[]).includes(value.perPage) &&
    COLOURING_LABELS.some(({ id }) => id === value.label)
  );
}

export function validTracing(value: TracingConfig) {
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

export function validSequencing(value: SequencingConfig) {
  return (
    isObject(value) &&
    (value.source === 'preset' || value.source === 'custom') &&
    typeof value.presetId === 'string' &&
    value.presetId.length <= MAX_KEY &&
    Array.isArray(value.customSteps) &&
    value.customSteps.length <= SEQUENCING_MAX_STEPS &&
    value.customSteps.every(
      (step) =>
        isObject(step) &&
        typeof step.key === 'string' &&
        step.key.length > 0 &&
        typeof step.label === 'string' &&
        step.label.length <= SEQUENCING_LABEL_MAX,
    ) &&
    typeof value.cardNumbers === 'boolean' &&
    typeof value.answerKey === 'boolean' &&
    (value.size === 'large' || value.size === 'medium')
  );
}

export function validConnect(value: ConnectConfig) {
  return (
    isObject(value) &&
    TRACING_CASES.some(({ id }) => id === value.letterCase) &&
    typeof value.answerKey === 'boolean'
  );
}

export function validWork(value: WorkConfig) {
  return (
    isObject(value) &&
    (value.then === null || isKey(value.then)) &&
    (value.direction === 'down' || value.direction === 'across')
  );
}

const isKey = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_KEY;

type Clean<T> = (value: unknown) => T | undefined;
const oneOf =
  (...allowed: number[]): Clean<number> =>
  (value) =>
    allowed.find((item) => item === value);

/** Rebuilds each setting from its known fields; undefined when it cannot be used. */
const CLEAN: { readonly [K in keyof KindSettings]: Clean<KindSettings[K]> } = {
  words: (value) => (typeof value === 'boolean' ? value : undefined),
  side: oneOf(2, 3, 4),
  boards: oneOf(2, 3, 4, 5, 6),
  columns: oneOf(2, 3),
  choices: oneOf(4, 5),
  categories: (value) =>
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => isObject(item) && typeof item['name'] === 'string')
      ? value.map(({ name, image }) => ({
          name: name.slice(0, MAX_CATEGORY_LENGTH),
          image: isKey(image) ? image : null,
        }))
      : undefined,
  sorting: (value) => {
    const { source, topics } = isObject(value) ? value : {};
    if ((source !== 'topics' && source !== 'custom') || !Array.isArray(topics)) return undefined;
    // A topic the app no longer has is replaced when the worksheet is opened.
    return { source, topics: topics.filter(isKey).slice(0, 3) };
  },
  colouring: (value) => {
    const config = value as ColouringConfig;
    return validColouring(config) ? { perPage: config.perPage, label: config.label } : undefined;
  },
  tracing: (value) => {
    if (!isObject(value) || typeof value['text'] !== 'string') return undefined;
    const config = {
      ...value,
      text: value['text'].slice(0, TRACING_TEXT_MAX),
    } as unknown as TracingConfig;
    if (!validTracing(config)) return undefined;
    const { source, text, copies, size, style, rows, picture, letterCase } = config;
    return { source, text, copies, size, style, rows, picture, letterCase };
  },
  sequencing: (value) => {
    if (!isObject(value) || !Array.isArray(value['customSteps'])) return undefined;
    const customSteps = value['customSteps'].flatMap((step): CustomSequenceStep[] =>
      isObject(step) && isKey(step['key']) && typeof step['label'] === 'string'
        ? [{ key: step['key'], label: step['label'].slice(0, SEQUENCING_LABEL_MAX) }]
        : [],
    );
    const config = { ...value, customSteps } as unknown as SequencingConfig;
    if (!validSequencing(config)) return undefined;
    const { source, presetId, cardNumbers, answerKey, size } = config;
    return { source, presetId, customSteps, cardNumbers, answerKey, size };
  },
  connect: (value) => {
    const config = value as ConnectConfig;
    return validConnect(config)
      ? { letterCase: config.letterCase, answerKey: config.answerKey }
      : undefined;
  },
  work: (value) => {
    const config = value as WorkConfig;
    return validWork(config) ? { then: config.then, direction: config.direction } : undefined;
  },
};

function cleanSettings(kind: Kind, value: unknown): WorksheetSettings | undefined {
  if (!isObject(value)) return undefined;
  const { count, labels, seed } = value;
  const { min, max } = TYPES.find(({ id }) => id === kind)!;
  if (
    !Number.isInteger(count) ||
    (count as number) < min ||
    (count as number) > max ||
    typeof labels !== 'boolean' ||
    !Number.isSafeInteger(seed)
  ) {
    return undefined;
  }
  const own = KIND_SETTINGS[kind].map((key) => [key, CLEAN[key](value[key])] as const);
  if (own.some(([, setting]) => setting === undefined)) return undefined;
  return { count: count as number, labels, seed: seed as number, ...Object.fromEntries(own) };
}

/**
 * A worksheet rebuilt field by field, both before it is stored and when it comes from a file, so
 * that everything stored can also be restored. Undefined when it cannot be a worksheet. A setting
 * added later needs a default here: the worksheets stored before do not have it.
 */
export function cleanWorksheet(value: unknown): Worksheet | undefined {
  if (!isObject(value)) return undefined;
  const { id, title, pictures, createdAt, updatedAt, contentEdit } = value;
  const kind = TYPES.find((type) => type.id === value['kind'])?.id;
  if (
    !kind ||
    typeof id !== 'string' ||
    !id ||
    typeof title !== 'string' ||
    !title.trim() ||
    !Array.isArray(pictures) ||
    !Number.isFinite(createdAt) ||
    !Number.isFinite(updatedAt)
  ) {
    return undefined;
  }
  const settings = cleanSettings(kind, value['settings']);
  if (!settings) return undefined;
  return {
    id,
    title: title.trim().slice(0, MAX_WORKSHEET_TITLE_LENGTH),
    kind,
    pictures: [...new Set(pictures.filter(isKey))].slice(0, MAX_WORKSHEET_PICTURES),
    settings,
    createdAt: createdAt as number,
    updatedAt: updatedAt as number,
    ...(contentEdit ? { contentEdit: contentEdit as ContentEdit } : {}),
  };
}

/** `info` of the navigation that opens a worksheet right after it was saved. */
export const JUST_SAVED = 'worksheet-saved';

/**
 * What the page of the worksheet shows, for sharing. Its editor also keeps what another choice hid
 * (own steps behind a ready sequence, own categories behind ready topics, typed words behind
 * pictures): the sender cannot see that, so it must not travel unnoticed. Colouring never uses a
 * photo, so the sheets do not have it and there is nothing to send it for.
 */
export function visibleContent({
  title,
  kind,
  pictures,
  settings,
}: WorksheetContent): WorksheetContent {
  const { sorting, columns, categories, tracing, sequencing } = settings;
  const topics = sorting?.source === 'topics';
  const shown = kind === 'colour' ? pictures.filter((key) => !key.startsWith('photo:')) : pictures;
  return {
    title,
    kind,
    pictures: topics || kind === 'sequence' ? [] : shown,
    settings: {
      ...settings,
      ...(categories && {
        categories: categories.map((category, index) =>
          topics || index >= columns! ? { name: '', image: null } : category,
        ),
      }),
      ...(tracing?.source === 'pictures' && { tracing: { ...tracing, text: '' } }),
      ...(sequencing?.source === 'preset' && { sequencing: { ...sequencing, customSteps: [] } }),
    },
  };
}

function pictureKeys({ pictures, settings }: WorksheetContent): string[] {
  return [
    ...pictures,
    ...(settings.categories ?? []).flatMap(({ image }) => image ?? []),
    ...(settings.sequencing?.customSteps ?? []).map(({ key }) => key),
    ...(settings.work?.then ? [settings.work.then] : []),
  ];
}

/** The library pictures of a worksheet, each once. A dictionary word is not one. */
export function worksheetSymbolIds(sheet: WorksheetContent): string[] {
  return [...new Set(pictureKeys(sheet))].filter((key) => !key.startsWith('word:'));
}

export function worksheetUsesSymbol(sheet: Worksheet, symbolId: string): boolean {
  return pictureKeys(sheet).includes(symbolId);
}

/** In how many places the worksheet has the picture: its list, a category, a step, «Потім». */
export function worksheetPlaces(sheet: Worksheet, symbolId: string): number {
  return pictureKeys(sheet).filter((key) => key === symbolId).length;
}

export function worksheetSteps(sheet: Worksheet, symbolId: string): number {
  return (sheet.settings.sequencing?.customSteps ?? []).filter(({ key }) => key === symbolId)
    .length;
}

/**
 * The worksheet with each picture put through `map`; null takes it away, and a step with it. The
 * list never has a picture twice. `word` is for a step without a caption that gets another picture.
 */
export function mapWorksheetPictures<T extends WorksheetContent>(
  sheet: T,
  map: (key: string) => string | null,
  word?: string,
): T {
  const { categories, sequencing, work } = sheet.settings;
  return {
    ...sheet,
    pictures: [...new Set(sheet.pictures.flatMap((key) => map(key) ?? []))],
    settings: {
      ...sheet.settings,
      ...(categories && {
        categories: categories.map((item) => ({ ...item, image: item.image && map(item.image) })),
      }),
      ...(sequencing && {
        sequencing: {
          ...sequencing,
          customSteps: sequencing.customSteps.flatMap((step) => {
            const key = map(step.key);
            if (!key) return [];
            const label = step.label.trim() || key === step.key || !word ? step.label : word;
            return [{ key, label: label.slice(0, SEQUENCING_LABEL_MAX) }];
          }),
        },
      }),
      ...(work && { work: { ...work, then: work.then && map(work.then) } }),
    },
  };
}

export function clearWorksheetSymbol(sheet: Worksheet, symbolId: string, now: number): Worksheet {
  if (!worksheetUsesSymbol(sheet, symbolId)) return sheet;
  return {
    ...mapWorksheetPictures(sheet, (key) => (key === symbolId ? null : key)),
    updatedAt: Math.max(now, sheet.updatedAt + 1),
  };
}

export function swapWorksheetPicture(sheet: Worksheet, { from, to, word }: PictureSwap): Worksheet {
  return mapWorksheetPictures(sheet, (key) => (key === from ? to : key), word);
}
