import type { SymbolRecord } from '../../core/models';
import { VOCABULARY_PINS } from '../../data/vocabulary-pins';
import type { VocabularyCategory } from '../../data/vocabulary-uk';
import { normalizeUkSearch } from '../card-sets/card-sets.data';
import { GAME_TOPICS } from '../games/game-topics';
import { vocabularyPicture } from './activity-config';
import { shuffled } from './generator';

export interface SortColumn {
  name: string;
  image?: SymbolRecord;
}

/**
 * Columns, their example pictures and the cards for 2–3 of the checked topics, which share no
 * picture. The cards are spread evenly over the columns and never repeat an example. `skip` holds
 * the ids of pictures the teacher has swapped out; a topic with too few others uses them again.
 */
export function topicSorting(
  topicIds: readonly string[],
  count: number,
  seed: number,
  skip: ReadonlySet<string>,
): { categories: SortColumn[]; cards: SymbolRecord[] } {
  const perColumn = Math.ceil(count / topicIds.length);
  const groups = topicIds.map((id, index) => {
    const topic = GAME_TOPICS.find((item) => item.id === id)!;
    const all = topic.labels.flatMap((label) => vocabularyPicture('word:' + label) ?? []);
    const left = all.filter((picture) => !skip.has(picture.id));
    const pictures = left.length > perColumn ? left : all;
    return { name: topic.name, pictures: shuffled(pictures, seed + index) };
  });
  const cards = Array.from(
    { length: count },
    (_, i) => groups[i % groups.length].pictures[Math.floor(i / groups.length)],
  );
  return {
    categories: groups.map(({ name, pictures }) => ({ name, image: pictures[perColumn] })),
    cards: shuffled(cards, seed),
  };
}

interface KnownColumn {
  topics: string[];
  /** For dictionary pictures that are in no topic. Wide on purpose: a doubt is not a mistake. */
  categories: VocabularyCategory[];
}

const TOPIC_CATEGORIES: Record<string, VocabularyCategory[]> = {
  'topic:fruit': ['food'],
  'topic:vegetables': ['food'],
  'topic:mammals': ['animals'],
  'topic:birds': ['animals'],
  'topic:insects': ['animals'],
  'topic:transport': ['transport', 'toys'],
  'topic:clothes': ['clothes'],
  'topic:furniture': ['home', 'school'],
  'topic:dishes': ['home', 'food'],
  'topic:toys': ['toys', 'play', 'sport'],
  'topic:instruments': ['music', 'toys'],
  'topic:body': ['body', 'animals'],
  'topic:school': ['school'],
  'topic:sweets': ['food', 'rewards'],
  'topic:weather': ['nature', 'time'],
  'topic:appliances': ['home', 'food', 'play'],
};

const food: KnownColumn = {
  topics: ['topic:fruit', 'topic:vegetables', 'topic:sweets'],
  categories: ['food', 'rewards'],
};
const mammals: KnownColumn = { topics: ['topic:mammals'], categories: ['animals'] };

/** Column names that say which dictionary pictures belong under them. */
const KNOWN_NAMES: [string, KnownColumn][] = [
  ...GAME_TOPICS.map(({ id, name }): [string, KnownColumn] => [
    name,
    { topics: [id], categories: TOPIC_CATEGORIES[id] ?? [] },
  ]),
  // Drums, scooters and rockets are toys too.
  [
    'Іграшки',
    {
      topics: ['topic:toys', 'topic:transport', 'topic:instruments'],
      categories: TOPIC_CATEGORIES['topic:toys'],
    },
  ],
  ['Їжа', food],
  ['Їжа та напої', food],
  ['Продукти', food],
  [
    'Тварини',
    { topics: ['topic:mammals', 'topic:birds', 'topic:insects'], categories: ['animals'] },
  ],
  ['Звірі', mammals],
  ['Ссавці', mammals],
];
const KNOWN_COLUMNS = new Map(
  KNOWN_NAMES.map(([name, column]) => [normalizeUkSearch(name), column]),
);

const topicOf = new Map(GAME_TOPICS.flatMap(({ id, labels }) => labels.map((l) => [l, id])));

function fits(picture: SymbolRecord, column: KnownColumn): boolean {
  // Only the teacher knows what is in a photo.
  if (picture.source !== 'arasaac') return true;
  // Several words can share one pictogram; one that fits is enough.
  const words = VOCABULARY_PINS.filter((pin) => String(pin.arasaacId) === picture.sourceId);
  return (
    !words.length ||
    words.some(({ uk, category }) => {
      const topic = topicOf.get(uk);
      return topic ? column.topics.includes(topic) : column.categories.includes(category);
    })
  );
}

/**
 * The cards that clearly belong under none of the teacher's own columns. When a column has a name
 * we do not know, any picture may belong there, so nothing is reported.
 */
export function misfits(cards: readonly SymbolRecord[], names: readonly string[]): SymbolRecord[] {
  const columns = names.flatMap((name) => KNOWN_COLUMNS.get(normalizeUkSearch(name)) ?? []);
  if (columns.length < names.length) return [];
  return cards.filter((card) => !columns.some((column) => fits(card, column)));
}
