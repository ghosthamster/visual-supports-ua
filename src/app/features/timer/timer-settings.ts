import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import type { VocabularyEntry } from '../../data/vocabulary-uk';

export const TIMER_STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.timer;

export const MIN_SECONDS = 5;
export const MAX_SECONDS = 99 * 60 + 55;
export const PRESET_MINUTES = [1, 2, 3, 5, 10, 15] as const;

export type TimerColor = 'red' | 'green' | 'blue' | 'gold';

/** Each colour is bound to a step token pair, so it adapts to every theme. */
export const TIMER_COLORS: readonly { id: TimerColor; label: string; step: 1 | 2 | 3 | 4 }[] = [
  { id: 'red', label: 'Червоний', step: 1 },
  { id: 'green', label: 'Зелений', step: 2 },
  { id: 'blue', label: 'Синій', step: 3 },
  { id: 'gold', label: 'Золотий', step: 4 },
];

export interface TimerThen {
  arasaacId: number;
  label: string;
}

/** The disc that follows the clock, or pieces an adult takes away when the time is unknown. */
export type TimerMode = 'clock' | 'count';
export const PIECE_COUNTS = [3, 5] as const;
export type PieceCount = (typeof PIECE_COUNTS)[number];

export interface TimerSettings {
  mode: TimerMode;
  pieces: PieceCount;
  durationSec: number;
  color: TimerColor;
  then: TimerThen | null;
  showDigits: boolean;
  sound: boolean;
}

export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  mode: 'clock',
  pieces: 5,
  durationSec: 5 * 60,
  color: 'red',
  then: null,
  showDigits: false,
  sound: true,
};

export function clampSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_TIMER_SETTINGS.durationSec;
  return Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(seconds)));
}

export function pictogramUrl(id: number): string {
  return `https://static.arasaac.org/pictograms/${id}/${id}_500.png`;
}

export function pictogramThumbUrl(id: number): string {
  return `https://static.arasaac.org/pictograms/${id}/${id}_300.png`;
}

/** Validates whatever is stored: a bad or hand-edited value falls back to its default. */
export function parseTimerSettings(raw: unknown): TimerSettings {
  const defaults = DEFAULT_TIMER_SETTINGS;
  if (typeof raw !== 'object' || raw === null) return { ...defaults };
  const value = raw as Record<string, unknown>;
  const color = TIMER_COLORS.find((c) => c.id === value['color'])?.id ?? defaults.color;
  const then = value['then'] as Partial<TimerThen> | null | undefined;
  const validThen =
    then &&
    typeof then === 'object' &&
    typeof then.arasaacId === 'number' &&
    Number.isInteger(then.arasaacId) &&
    then.arasaacId > 0 &&
    typeof then.label === 'string' &&
    then.label.length > 0 &&
    then.label.length <= 80
      ? { arasaacId: then.arasaacId, label: then.label }
      : null;
  return {
    mode: value['mode'] === 'count' ? 'count' : defaults.mode,
    pieces: PIECE_COUNTS.find((count) => count === value['pieces']) ?? defaults.pieces,
    durationSec:
      typeof value['durationSec'] === 'number'
        ? clampSeconds(value['durationSec'])
        : defaults.durationSec,
    color,
    then: validThen,
    showDigits:
      typeof value['showDigits'] === 'boolean' ? value['showDigits'] : defaults.showDigits,
    sound: typeof value['sound'] === 'boolean' ? value['sound'] : defaults.sound,
  };
}

export function loadTimerSettings(
  storage: Pick<Storage, 'getItem'> | null = safeStorage(),
): TimerSettings {
  try {
    const text = storage?.getItem(TIMER_STORAGE_KEY);
    return parseTimerSettings(text ? JSON.parse(text) : null);
  } catch {
    return { ...DEFAULT_TIMER_SETTINGS };
  }
}

export function saveTimerSettings(
  settings: TimerSettings,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
  try {
    storage?.setItem(TIMER_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or full storage: the timer still works, it just forgets the settings.
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

// --- «Що потім?» pictogram options -------------------------------------------------------

export interface ThenOption {
  arasaacId: number;
  label: string;
  searchText: string[];
}

function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’ʼ`‘´]/gu, "'")
    .trim();
}

function toOption(entry: VocabularyEntry): ThenOption | null {
  if (!entry.arasaacId) return null;
  return {
    arasaacId: entry.arasaacId,
    label: entry.uk,
    searchText: [entry.uk, ...(entry.aliases ?? [])].map(normalize),
  };
}

/** Searchable options from the full dictionary (a lazy chunk, see `VocabularyService`). */
export function buildThenOptions(entries: readonly VocabularyEntry[]): readonly ThenOption[] {
  return entries.map(toOption).filter((option): option is ThenOption => option !== null);
}

/**
 * What a teacher is most likely to announce after a timer, shown before they type anything. The
 * pictures are written here, not read from the index of the dictionary: the home page and the child
 * screen use this file too and would download the whole index (33 kB) for these words.
 * `timer-settings.spec.ts` compares them with the dictionary.
 */
export const POPULAR_THEN_OPTIONS: readonly ThenOption[] = (
  [
    ['їсти', 2349],
    ['пити', 2276],
    ['обід', 4611],
    ['сніданок', 4626],
    ['прогулянка', 29951],
    ['перерва', 36109],
    ['урок', 40029],
    ['мити руки', 8975],
    ['піти в туалет', 10177],
    ['малювати', 8088],
    ['читати', 31680],
    ['танцювати', 35747],
    ['співати', 32015],
    ['фізкультура', 10258],
    ['додому', 29714],
    ['сон', 2369],
  ] as const
).map(([label, arasaacId]) => ({ arasaacId, label, searchText: [normalize(label)] }));

export const THEN_RESULT_LIMIT = 24;

export function searchThenOptions(
  query: string,
  options: readonly ThenOption[],
): readonly ThenOption[] {
  const term = normalize(query);
  if (!term) return POPULAR_THEN_OPTIONS;
  const starts: ThenOption[] = [];
  const contains: ThenOption[] = [];
  for (const option of options) {
    if (option.searchText.some((text) => text.startsWith(term))) starts.push(option);
    else if (option.searchText.some((text) => text.includes(term))) contains.push(option);
  }
  return [...starts, ...contains].slice(0, THEN_RESULT_LIMIT);
}
