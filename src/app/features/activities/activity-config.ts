import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import { ARASAAC_ATTRIBUTION, SymbolRecord } from '../../core/models';
import { arasaacImageUrl, resolveVocabularyEntry } from '../card-sets/card-sets.data';
import { GAME_TOPICS } from '../games/game-topics';
import { BUILTIN_SEQUENCES } from './sequences';
import { clampRows } from './tracing';

export const TYPES = [
  { id: 'pairs', title: 'Знайди пару', quantity: 'Кількість пар', min: 3, max: 8 },
  { id: 'lotto', title: 'Лото', quantity: 'Кількість малюнків', min: 4, max: 24 },
  { id: 'sort', title: 'Сортування', quantity: 'Кількість карток', min: 2, max: 8 },
  { id: 'same', title: 'Знайди такий самий', quantity: 'Кількість рядків', min: 1, max: 6 },
  { id: 'colour', title: 'Розмальовка', quantity: 'Кількість малюнків', min: 1, max: 24 },
  { id: 'trace', title: 'Пиши по пунктиру', quantity: 'Кількість малюнків', min: 1, max: 12 },
  { id: 'sequence', title: 'Послідовність', quantity: 'Кількість кроків', min: 2, max: 6 },
  { id: 'connect', title: 'З’єднай лінією', quantity: 'Кількість малюнків', min: 3, max: 6 },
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

/** The pictures the teacher chose for one kind of worksheet. */
export interface PictureList {
  kind: Kind;
  pictures: string[];
}

export interface ActivityConfig {
  kind: Kind;
  options: Record<Kind, Options>;
  /**
   * What a kind starts with until its own list is changed. Older versions kept one list for all
   * kinds here, so it is never written over: read a kind's pictures with {@link picturesOf}.
   */
  pictures: string[];
  /** The kinds with a list of their own, the last changed first. */
  lists: PictureList[];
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
}

/** The pictures of one kind of worksheet; the open one by default. */
export function picturesOf(config: ActivityConfig, kind = config.kind): string[] {
  return config.lists.find((list) => list.kind === kind)?.pictures ?? config.pictures;
}

/** The lists after the open worksheet got these pictures. */
export function withPictures({ kind, lists }: ActivityConfig, pictures: string[]): PictureList[] {
  return [{ kind, pictures }, ...lists.filter((list) => list.kind !== kind)];
}

/** Whether the page shows a list of pictures for this kind. */
export function hasPictureList({ sorting }: ActivityConfig, kind: Kind): boolean {
  return kind !== 'sequence' && (kind !== 'sort' || sorting.source === 'custom');
}

/** The kind whose pictures an empty worksheet can take: the last changed one that has any. */
export function pictureSource(config: ActivityConfig): Kind | undefined {
  const kinds = [...config.lists.map(({ kind }) => kind), ...TYPES.map(({ id }) => id)];
  return kinds.find(
    (kind) =>
      kind !== config.kind && hasPictureList(config, kind) && picturesOf(config, kind).length > 0,
  );
}

/**
 * The settings to store when another tab may have stored its own meanwhile: what this tab changed
 * since `base` goes over what is stored, kind by kind.
 */
export function mergeConfig(
  stored: ActivityConfig,
  base: ActivityConfig,
  own: ActivityConfig,
): ActivityConfig {
  const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  const changesOf = <T extends object>(from: T, to: T) =>
    Object.fromEntries(
      Object.entries(to).filter(([key, value]) => differs(from[key as keyof T], value)),
    ) as Partial<T>;
  const listOf = ({ lists }: ActivityConfig, kind: Kind) =>
    lists.find((list) => list.kind === kind)?.pictures;
  const isOwn = ({ kind }: PictureList) => differs(listOf(base, kind), listOf(own, kind));
  return {
    ...stored,
    ...changesOf(base, own),
    kind: own.kind,
    options: { ...stored.options, ...changesOf(base.options, own.options) },
    lists: [...own.lists.filter(isOwn), ...stored.lists.filter((list) => !isOwn(list))],
  };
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
export const STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.activities;

const initial: ActivityConfig = {
  kind: 'pairs',
  options: {
    pairs: { title: 'Знайди пару', count: 6, labels: true, seed: 1 },
    lotto: { title: 'Лото', count: 24, labels: true, seed: 1 },
    sort: { title: 'Сортування', count: 6, labels: true, seed: 1 },
    same: { title: 'Знайди такий самий', count: 5, labels: false, seed: 1 },
    colour: { title: 'Розмальовка', count: 4, labels: false, seed: 1 },
    trace: { title: 'Пиши по пунктиру', count: 5, labels: false, seed: 1 },
    sequence: { title: BUILTIN_SEQUENCES[0].title, count: 4, labels: true, seed: 1 },
    connect: { title: 'З’єднай лінією', count: 5, labels: false, seed: 1 },
  },
  pictures: STARTER,
  lists: [],
  words: false,
  side: 2,
  boards: 2,
  columns: 2,
  categories: ['Їжа', 'Іграшки', 'Одяг'].map((name) => ({ name, image: null })),
  sorting: { source: 'topics', topics: ['topic:fruit', 'topic:toys', 'topic:clothes'] },
  choices: 4,
  colouring: { perPage: 2, label: 'plain' },
  tracing: {
    source: 'text',
    text: 'мама, тато, баба, дід, кіт',
    copies: 2,
    size: 'large',
    style: 'dotted',
    rows: 5,
    picture: true,
    letterCase: 'app',
  },
  sequencing: {
    source: 'preset',
    presetId: BUILTIN_SEQUENCES[0].id,
    customSteps: [],
    cardNumbers: false,
    answerKey: false,
    size: 'large',
  },
  connect: { letterCase: 'app', answerKey: false },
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

function validSequencing(value: SequencingConfig) {
  return (
    isObject(value) &&
    (value.source === 'preset' || value.source === 'custom') &&
    typeof value.presetId === 'string' &&
    BUILTIN_SEQUENCES.some(({ id }) => id === value.presetId) &&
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

function validConnect(value: ConnectConfig) {
  return (
    isObject(value) &&
    TRACING_CASES.some(({ id }) => id === value.letterCase) &&
    typeof value.answerKey === 'boolean'
  );
}

/** A damaged list is left out: its kind starts again with the common pictures. */
function loadLists(value: unknown): PictureList[] {
  const lists: PictureList[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (!isObject(item)) continue;
    const { kind, pictures } = item;
    const type = TYPES.find(({ id }) => id === kind);
    if (!type || !Array.isArray(pictures) || lists.some((list) => list.kind === type.id)) continue;
    if (!pictures.every((key) => typeof key === 'string')) continue;
    lists.push({ kind: type.id, pictures });
  }
  return lists;
}

/** A topic can be retired later: it is replaced, and the rest of the settings stay. */
function loadSorting(value: unknown, categories: unknown, pictures: unknown): SortingConfig {
  const { source, topics } = isObject(value) ? value : {};
  const stored = Array.isArray(topics) ? topics : [];
  const known = GAME_TOPICS.map(({ id }) => id).filter((id) => stored.includes(id));
  known.sort((a, b) => stored.indexOf(a) - stored.indexOf(b));
  const spare = initial.sorting.topics.filter((id) => !known.includes(id));
  // Settings saved before topics existed keep the columns and pictures the teacher chose.
  const own =
    JSON.stringify(categories) !== JSON.stringify(initial.categories) ||
    (Array.isArray(pictures) && pictures.some((key) => !String(key).startsWith('word:')));
  return {
    source:
      source === 'topics' || source === 'custom' ? source : own ? 'custom' : initial.sorting.source,
    topics: [...known, ...spare].slice(0, 3),
  };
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
      sequencing: stored['sequencing'] === undefined ? initial.sequencing : stored['sequencing'],
      connect: stored['connect'] === undefined ? initial.connect : stored['connect'],
      lists: loadLists(stored['lists']),
    } as ActivityConfig;
    value.sorting = loadSorting(stored['sorting'], value.categories, value.pictures);
    if (
      validColouring(value.colouring) &&
      validTracing(value.tracing) &&
      validSequencing(value.sequencing) &&
      validConnect(value.connect) &&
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
