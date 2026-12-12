import { CATEGORY_LABELS } from '../../data/category-labels';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { shuffled } from '../activities/generator';
import {
  CARD_SETS_PRESETS,
  getFitzgeraldSpec,
  resolveVocabularyEntry,
} from '../card-sets/card-sets.data';
import { dealPairs, oddOneOut, type Pool, receptiveRound, sortRound } from './rounds';

export const GAMES = [
  { id: 'pairs', title: 'Знайди пару', quantity: 'Кількість пар', counts: [2, 3, 4, 5, 6, 7, 8] },
  { id: 'odd', title: 'Що зайве?', quantity: 'Кількість малюнків', counts: [3, 4] },
  { id: 'sort', title: 'Розклади по групах', quantity: 'Кількість груп', counts: [2, 3] },
  { id: 'show', title: 'Покажи…', quantity: 'Кількість малюнків', counts: [2, 3, 4, 5, 6] },
] as const;
export type Game = (typeof GAMES)[number]['id'];

// Presets on a narrower theme still belong to their parent vocabulary topic.
const topics: Record<string, string> = {
  'school-day': 'school',
  'classroom-instructions': 'school',
  'play-rewards': 'play',
  rewards: 'play',
  toys: 'play',
  clothing: 'clothes',
  'body-health': 'body',
  'body-parts': 'body',
  'colors-shapes': 'descriptors',
  'weather-seasons': 'nature',
  'sensory-needs': 'requests',
  'polite-words': 'requests',
  'ukrainian-cuisine': 'food',
  'fruit-veg': 'food',
  'food-2': 'food',
  'pets-farm': 'animals',
  'wild-animals': 'animals',
  'birds-insects': 'animals',
  'sea-life': 'animals',
  professions: 'people',
  'professions-2': 'people',
  instruments: 'music',
  'time-calendar': 'time',
  'holidays-dates': 'holidays',
  city: 'places',
  'emotions-2': 'emotions',
  chores: 'home',
};

export const SETS = CARD_SETS_PRESETS.map(({ id, titleUk, labels }) => ({
  id: 'set:' + id,
  name: titleUk,
  topic: topics[id] ?? id,
  labels,
}));
export const CATEGORIES = Object.entries(CATEGORY_LABELS).map(([category, name]) => ({
  id: 'category:' + category,
  name,
  topic: topics[category] ?? category,
  labels: VOCABULARY_UK.filter((entry) => entry.category === category && entry.arasaacId).map(
    (entry) => entry.uk,
  ),
}));

const sources = new Map([...SETS, ...CATEGORIES].map((source) => [source.id, source]));

export interface Group {
  source: string;
  name: string;
  picks: string[];
  // Reuse the same sample when reopening a prepared game offline.
  seed?: number;
}

export function sameTopic(groups: Group[]) {
  const known = groups.flatMap((group) => sources.get(group.source)?.topic ?? []);
  return new Set(known).size !== known.length;
}

function isAction(label: string) {
  const entry = resolveVocabularyEntry(label);
  return (
    entry &&
    (entry.category === 'actions' || getFitzgeraldSpec(entry.category, label).group === 'actions')
  );
}

export function poolKeys(group: Group, grouped = true) {
  const source = sources.get(group.source);
  if (!source) return group.picks;
  // The standalone actions category is already homogeneous.
  const labels =
    grouped && source.topic !== 'actions'
      ? source.labels.filter((label) => !isAction(label))
      : source.labels;
  const sample = labels.length > 40 ? shuffled(labels, group.seed ?? 0).slice(0, 40) : labels;
  return sample.map((label) => 'word:' + label);
}

export function groupName(group: Group, index: number) {
  return sources.get(group.source)?.name ?? (group.name.trim() || 'Група ' + (index + 1));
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
  groups: ['set:fruit-veg', 'set:transport', 'set:animals'].map((source, i) => ({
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
          (group.seed === undefined || Number.isInteger(group.seed)) &&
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
