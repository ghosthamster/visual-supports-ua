import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import type { Board, SymbolRecord } from '../../core/models';
import { CATEGORY_LABELS } from '../../data/category-labels';
import { VOCABULARY_PINS } from '../../data/vocabulary-pins';
import { shuffled } from '../activities/generator';
import { BUILTIN_SEQUENCES } from '../activities/sequences';
import {
  CARD_SETS_PRESETS,
  getFitzgeraldSpec,
  resolveVocabularyEntry,
} from '../card-sets/card-sets.data';
import { GAME_TOPICS } from './game-topics';
import { ownPictureIds, ownSequence, playableSchedules } from './own-sequences';
import {
  dealPairs,
  oddOneOut,
  type Pool,
  receptiveRound,
  SEQUENCE_MIN_STEPS,
  type SequenceSource,
  sortRound,
} from './rounds';

export const GAMES = [
  { id: 'pairs', title: 'Знайди пару', quantity: 'Кількість пар', counts: [2, 3, 4, 5, 6, 7, 8] },
  { id: 'odd', title: 'Що зайве?', quantity: 'Кількість малюнків', counts: [3, 4] },
  { id: 'sort', title: 'Розклади по групах', quantity: 'Кількість груп', counts: [2, 3] },
  { id: 'show', title: 'Покажи…', quantity: 'Кількість малюнків', counts: [2, 3, 4, 5, 6] },
  // 0 shows every step of a sequence; 3 is the gentle start.
  { id: 'sequence', title: 'Що спочатку?', quantity: 'Кількість кроків', counts: [0, 3] },
] as const;
export type Game = (typeof GAMES)[number]['id'];

// Single-pool games can also use actions and people. Omit requests, social
// phrases and descriptors, including those filed under another category.
function isPicture(label: string) {
  const entry = resolveVocabularyEntry(label);
  if (!entry?.arasaacId || entry.category === 'requests') return false;
  const { group } = getFitzgeraldSpec(entry.category, label);
  return group !== 'requests' && group !== 'emotions';
}

export const SETS = CARD_SETS_PRESETS.map(({ id, titleUk, labels }) => ({
  id: 'set:' + id,
  name: titleUk,
  labels: labels.filter(isPicture),
})).filter(({ labels }) => labels.length >= 2);
export const CATEGORIES = Object.entries(CATEGORY_LABELS)
  .map(([category, name]) => ({
    id: 'category:' + category,
    name,
    labels: VOCABULARY_PINS.filter(
      (entry) => entry.category === category && isPicture(entry.uk),
    ).map((entry) => entry.uk),
  }))
  .filter(({ labels }) => labels.length >= 2);

const topicIds = new Set(GAME_TOPICS.map(({ id }) => id));
const sources = new Map(
  [...GAME_TOPICS, ...SETS, ...CATEGORIES].map((source) => [source.id, source]),
);

export interface Group {
  source: string;
  name: string;
  picks: string[];
  // Reuse the same sample when reopening a prepared game offline.
  seed?: number;
}

export function poolKeys(group: Group) {
  const source = sources.get(group.source);
  if (!source) return group.picks;
  const { labels } = source;
  const sample = labels.length > 40 ? shuffled(labels, group.seed ?? 0).slice(0, 40) : labels;
  return sample.map((label) => 'word:' + label);
}

export function groupName(group: Group, index: number) {
  return sources.get(group.source)?.name ?? (group.name.trim() || 'Група ' + (index + 1));
}

export interface SequenceSettings {
  /** Play every built-in sequence in turn; otherwise only the ones in `ids`. */
  all: boolean;
  ids: string[];
  /** Ids of the teacher's own schedules to play too, before the built-in sequences. */
  own: string[];
  /** A card dropped in the wrong place returns by itself. Otherwise «Перевірити» shows mistakes. */
  errorless: boolean;
}

export interface GameConfig {
  game: Game;
  counts: Record<Game, number>;
  groups: Group[];
  labels: boolean;
  speech: boolean;
  sequence: SequenceSettings;
}

export const STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.games;
export const DEFAULT_CONFIG: GameConfig = {
  game: 'pairs',
  counts: { pairs: 4, odd: 3, sort: 2, show: 3, sequence: 0 },
  groups: ['topic:fruit', 'topic:transport', 'topic:mammals'].map((source, i) => ({
    source,
    name: 'Група ' + (i + 1),
    picks: [],
  })),
  labels: true,
  speech: false,
  sequence: { all: true, ids: [], own: [], errorless: true },
};

// Apply the same migration on restore and when switching from a single-pool game.
// Keep custom pictures and names, even when their group currently uses a preset.
export function normalizeSources(config: GameConfig): GameConfig {
  const allowed = config.game === 'odd' || config.game === 'sort' ? topicIds : sources;
  const used = new Set(config.groups.map((group) => group.source));
  const groups = config.groups.map((group, i) => {
    if (group.source === 'custom' || allowed.has(group.source)) return group;
    const fallback = DEFAULT_CONFIG.groups[i];
    const { source } = used.has(fallback.source)
      ? DEFAULT_CONFIG.groups.find((candidate) => !used.has(candidate.source))!
      : fallback;
    used.add(source);
    return { ...group, source };
  });
  return { ...config, groups };
}

function loadSequence(value: unknown): SequenceSettings | undefined {
  // Settings saved before «Що спочатку?» existed have none: use the defaults.
  if (value === undefined) return DEFAULT_CONFIG.sequence;
  const { all, ids, own, errorless } = (value ?? {}) as Partial<SequenceSettings>;
  if (typeof all !== 'boolean' || typeof errorless !== 'boolean' || !Array.isArray(ids)) return;
  // Sequences can be retired later. Keep only the ones that still exist, in their own order.
  return {
    all,
    errorless,
    ids: BUILTIN_SEQUENCES.map(({ id }) => id).filter((id) => ids.includes(id)),
    // Absent in older settings. A deleted schedule is skipped when the game is dealt.
    own: Array.isArray(own) ? [...new Set(own.filter((id) => typeof id === 'string'))] : [],
  };
}

export function loadGames(storage: Storage | null): GameConfig {
  try {
    const stored = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    const sequence = loadSequence(stored?.sequence);
    const value: GameConfig | null = stored && {
      ...stored,
      sequence,
      counts: { ...DEFAULT_CONFIG.counts, ...stored.counts },
    };
    if (
      value &&
      sequence &&
      GAMES.some((g) => g.id === value.game) &&
      GAMES.every((g) => g.counts.some((n) => n === value.counts[g.id])) &&
      typeof value.labels === 'boolean' &&
      typeof value.speech === 'boolean' &&
      Array.isArray(value.groups) &&
      value.groups.length === 3 &&
      value.groups.every(
        (group) =>
          typeof group.source === 'string' &&
          (group.seed === undefined || Number.isInteger(group.seed)) &&
          typeof group.name === 'string' &&
          group.name.length <= 40 &&
          Array.isArray(group.picks) &&
          group.picks.every((key) => typeof key === 'string'),
      )
    )
      return normalizeSources(value);
  } catch {
    // Storage can be blocked or contain an older, invalid configuration.
  }
  return DEFAULT_CONFIG;
}

export function requiredCounts({ game, counts }: GameConfig): number[] {
  if (game === 'sequence') return [];
  if (game === 'sort') return Array(counts.sort).fill(1);
  if (game === 'odd') return [counts.odd - 1, 1];
  return [counts[game]];
}

export function buildRound({ game, counts }: GameConfig, pools: Pool[], seed: number) {
  switch (game) {
    case 'pairs':
      return dealPairs(pools[0], counts.pairs, seed);
    case 'odd':
      return oddOneOut(pools[0], pools[1], counts.odd, seed);
    case 'sort':
      return sortRound(pools, seed);
    case 'show':
      return receptiveRound(pools[0], counts.show, seed);
    case 'sequence':
      throw new RangeError('«Що спочатку?» має власний хід гри');
  }
}

/** Dictionary keys of the pictures one sequence needs. */
export const sequenceKey = (word: string) => 'word:' + word;

/** The sequences to play, in the order of the built-in list. */
export function chosenSequences({ sequence }: GameConfig) {
  return BUILTIN_SEQUENCES.filter(({ id }) => sequence.all || sequence.ids.includes(id));
}

export function sequenceKeys(config: GameConfig): string[] {
  return [
    ...new Set(
      chosenSequences(config).flatMap(({ steps }) => steps.map(({ word }) => sequenceKey(word))),
    ),
  ];
}

/**
 * The ticked schedules as they are now. The settings keep only ids, so one that was deleted, or
 * changed until it no longer suits the game, is simply not there.
 */
export function chosenSchedules({ sequence }: GameConfig, boards: readonly Board[]): Board[] {
  return playableSchedules(boards.filter(({ id }) => sequence.own.includes(id)));
}

export const scheduleKeys = (config: GameConfig, boards: readonly Board[]) =>
  ownPictureIds(chosenSchedules(config, boards));

/**
 * Sequences whose pictures have all loaded, the teacher's own first. A built-in one that lacks a
 * picture, or would have fewer than three steps, is left out rather than played with a gap.
 */
export function playableSequences(
  config: GameConfig,
  records: ReadonlyMap<string, SymbolRecord | null>,
  boards: readonly Board[] = [],
): SequenceSource[] {
  const own = chosenSchedules(config, boards).flatMap((board) => ownSequence(board, records) ?? []);
  const builtin = chosenSequences(config).flatMap(({ id, title, steps }) => {
    const cards = steps.flatMap(({ word, label, group }) => {
      const symbol = records.get(sequenceKey(word));
      return symbol ? [{ word, label: label || symbol.labelUk, symbol, group }] : [];
    });
    const shown = Math.min(config.counts.sequence || steps.length, steps.length);
    // A hole among the shown steps would shift the order; one beyond them is never dealt.
    const complete =
      cards.length >= shown && cards.slice(0, shown).every(({ word }, i) => word === steps[i].word);
    return complete && shown >= SEQUENCE_MIN_STEPS ? [{ id, title, steps: cards }] : [];
  });
  return [...own, ...builtin];
}
