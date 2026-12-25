import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import { ARASAAC_ATTRIBUTION, SymbolRecord } from '../../core/models';
import { arasaacImageUrl, resolveVocabularyEntry } from '../card-sets/card-sets.data';
import { GAME_TOPICS } from '../games/game-topics';
import { BUILTIN_SEQUENCES } from './sequences';
import { clampRows } from './tracing';
import {
  isObject,
  type Kind,
  KIND_SETTINGS,
  type KindSettings,
  type SortingConfig,
  TYPES,
  validColouring,
  validConnect,
  validSequencing,
  validTracing,
  validWork,
  type WorksheetContent,
} from '../../core/worksheet';

export * from '../../core/worksheet';

export interface Options {
  title: string;
  count: number;
  labels: boolean;
  seed: number;
}

/** The pictures the teacher chose for one kind of worksheet. */
export interface PictureList {
  kind: Kind;
  pictures: string[];
}

export interface ActivityConfig extends KindSettings {
  kind: Kind;
  options: Record<Kind, Options>;
  /**
   * What a kind starts with until its own list is changed. Older versions kept one list for all
   * kinds here, so it is never written over: read a kind's pictures with {@link picturesOf}.
   */
  pictures: string[];
  /** The kinds with a list of their own, the last changed first. */
  lists: PictureList[];
}

/** The pictures of one kind of worksheet; the open one by default. */
export function picturesOf(config: ActivityConfig, kind = config.kind): string[] {
  const own = config.lists.find((list) => list.kind === kind)?.pictures;
  return own ?? (kind === 'work' ? WORK_SIGNS[0].keys : config.pictures);
}

/** The lists after the open worksheet got these pictures. */
export function withPictures({ kind, lists }: ActivityConfig, pictures: string[]): PictureList[] {
  return [{ kind, pictures }, ...lists.filter((list) => list.kind !== kind)];
}

/** The open worksheet as it is saved under a name: only what its own kind uses. */
export function contentOf(config: ActivityConfig): WorksheetContent {
  const { kind } = config;
  const { title, count, labels, seed } = config.options[kind];
  const own = Object.fromEntries(KIND_SETTINGS[kind].map((key) => [key, config[key]]));
  return {
    title,
    kind,
    pictures: kind === 'sequence' ? [] : picturesOf(config),
    settings: { count, labels, seed, ...own },
  };
}

/** The settings of the page for a saved worksheet. What the app no longer has is replaced. */
export function configOf({ title, kind, pictures, settings }: WorksheetContent): ActivityConfig {
  const { count, labels, seed, ...own } = settings;
  const config = { ...initial, ...own, kind };
  const { sequencing, tracing } = config;
  return {
    ...config,
    options: { ...initial.options, [kind]: { title, count, labels, seed } },
    lists: [{ kind, pictures }],
    sorting: loadSorting(config.sorting, [], []),
    tracing: { ...tracing, rows: clampRows(tracing.rows, tracing.size) },
    sequencing: BUILTIN_SEQUENCES.some(({ id }) => id === sequencing.presetId)
      ? sequencing
      : { ...sequencing, presetId: initial.sequencing.presetId },
  };
}

/** Whether the page shows a list of pictures for this kind. */
export function hasPictureList({ sorting }: ActivityConfig, kind: Kind): boolean {
  return kind !== 'sequence' && (kind !== 'sort' || sorting.source === 'custom');
}

/** The kind whose pictures an empty worksheet can take: the last changed one that has any. */
export function pictureSource(config: ActivityConfig): Kind | undefined {
  // The simple signs «Моя робота» starts with are not the teacher's: only a changed list counts.
  const common = TYPES.map(({ id }) => id).filter((id) => id !== 'work');
  const kinds = [...config.lists.map(({ kind }) => kind), ...common];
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
/** Signs for the strip «Моя робота»: they differ by their shape, not only by a colour. */
export const WORK_SIGNS = [
  { id: 'signs-shapes', title: 'Форми', words: ['коло', 'квадрат', 'трикутник', 'зірка', 'серце'] },
  { id: 'signs-numbers', title: 'Числа 1–5', words: ['один', 'два', 'три', 'чотири', "п'ять"] },
  { id: 'signs-animals', title: 'Тварини', words: ['кіт', 'собака', 'птах', 'риба', 'кінь'] },
  {
    id: 'signs-transport',
    title: 'Транспорт',
    words: ['машина', 'автобус', 'поїзд', 'літак', 'корабель'],
  },
].map(({ id, title, words }) => ({ id, title, keys: words.map((word) => 'word:' + word) }));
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
    work: { title: 'Моя робота', count: 3, labels: true, seed: 1 },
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
  work: { then: 'word:перерва', direction: 'down' },
};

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
      work: stored['work'] === undefined ? initial.work : stored['work'],
      lists: loadLists(stored['lists']),
    } as ActivityConfig;
    value.sorting = loadSorting(stored['sorting'], value.categories, value.pictures);
    if (
      validColouring(value.colouring) &&
      validTracing(value.tracing) &&
      validSequencing(value.sequencing) &&
      BUILTIN_SEQUENCES.some(({ id }) => id === value.sequencing.presetId) &&
      validConnect(value.connect) &&
      validWork(value.work) &&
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
