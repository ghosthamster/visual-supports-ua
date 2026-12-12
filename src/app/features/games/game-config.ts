import { CATEGORY_LABELS } from '../../data/category-labels';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { CARD_SETS_PRESETS } from '../card-sets/card-sets.data';
import { dealPairs, oddOneOut, type Pool, receptiveRound, sortRound } from './rounds';

export const GAMES = [
  { id: 'pairs', title: 'Знайди пару', quantity: 'Кількість пар', counts: [2, 3, 4, 5, 6, 7, 8] },
  { id: 'odd', title: 'Що зайве?', quantity: 'Кількість малюнків', counts: [3, 4] },
  { id: 'sort', title: 'Розклади по групах', quantity: 'Кількість груп', counts: [2, 3] },
  { id: 'show', title: 'Покажи…', quantity: 'Кількість малюнків', counts: [2, 3, 4, 5, 6] },
] as const;
export type Game = (typeof GAMES)[number]['id'];

export const SETS = CARD_SETS_PRESETS.map(({ id, titleUk, labels }) => ({
  id: 'set:' + id,
  name: titleUk,
  labels,
}));
export const CATEGORIES = Object.entries(CATEGORY_LABELS).map(([category, name]) => ({
  id: 'category:' + category,
  name,
  labels: VOCABULARY_UK.filter((entry) => entry.category === category && entry.arasaacId).map(
    (entry) => entry.uk,
  ),
}));

const sources = new Map([...SETS, ...CATEGORIES].map((source) => [source.id, source]));

export interface Group {
  source: string;
  name: string;
  picks: string[];
}

export function poolKeys(group: Group) {
  const source = sources.get(group.source);
  return source ? source.labels.map((label) => 'word:' + label) : group.picks;
}

export function groupName(group: Group) {
  return sources.get(group.source)?.name ?? group.name.trim();
}

export interface GameConfig {
  game: Game;
  counts: Record<Game, number>;
  groups: Group[];
  labels: boolean;
  speech: boolean;
}

export const STORAGE_KEY = 'vs.games.v1';
export const DEFAULT_CONFIG: GameConfig = {
  game: 'pairs',
  counts: { pairs: 4, odd: 3, sort: 2, show: 3 },
  groups: ['set:food', 'category:clothes', 'set:animals'].map((source, i) => ({
    source,
    name: 'Група ' + (i + 1),
    picks: [],
  })),
  labels: true,
  speech: false,
};

export function loadGames(storage: Storage | null): GameConfig {
  try {
    const value: GameConfig = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    if (
      value &&
      GAMES.some((g) => g.id === value.game) &&
      GAMES.every((g) => g.counts.some((n) => n === value.counts[g.id])) &&
      typeof value.labels === 'boolean' &&
      typeof value.speech === 'boolean' &&
      Array.isArray(value.groups) &&
      value.groups.length === 3 &&
      value.groups.every(
        (group) =>
          (group.source === 'custom' || sources.has(group.source)) &&
          typeof group.name === 'string' &&
          group.name.length <= 40 &&
          Array.isArray(group.picks) &&
          group.picks.every((key) => typeof key === 'string'),
      )
    )
      return value;
  } catch {
    // Storage can be blocked or contain an older, invalid configuration.
  }
  return DEFAULT_CONFIG;
}

export function requiredCounts({ game, counts }: GameConfig): number[] {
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
  }
}
