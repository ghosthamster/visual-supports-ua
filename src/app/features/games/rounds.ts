import type { SymbolRecord } from '../../core/models';
import { shuffled, shuffleSequence } from '../activities/generator';
import { isRightOrder } from '../activities/sequences';
import { cardsConflict } from './fair-cards';

export interface Pool {
  name: string;
  pictures: readonly SymbolRecord[];
}

export interface Round {
  cards: SymbolRecord[];
  /** Index of the one correct choice in odd-one-out and receptive identification. */
  answer?: number;
  /** Each bin owns its example and the cards to be sorted into it. */
  bins?: { name: string; example: SymbolRecord; cards: SymbolRecord[] }[];
}

// Two labels may share a pinned pictogram. Different photos can share a spoken label.
// Neither makes a fair choice. Remove shared items from *both* groups before sampling.
function keys(picture: SymbolRecord) {
  return [
    picture.source === 'arasaac' ? 'arasaac:' + picture.sourceId : picture.id,
    'label:' + picture.labelUk.trim().toLowerCase().replace(/[’ʼ`]/gu, "'"),
  ];
}

export function distinctPools(pools: readonly Pool[]): Pool[] {
  const owners = new Map<string, number>();
  pools.forEach((pool, i) => {
    for (const picture of pool.pictures) {
      for (const key of keys(picture)) {
        if (!owners.has(key)) owners.set(key, i);
        if (owners.get(key) !== i) owners.set(key, -1);
      }
    }
  });
  return pools.map(({ name, pictures }, i) => ({
    name,
    pictures: pictures.filter((picture) => {
      const ids = keys(picture);
      if (ids.some((key) => owners.get(key) !== i)) return false;
      ids.forEach((key) => owners.delete(key));
      return true;
    }),
  }));
}

function sample(pool: Pool, count: number, seed: number) {
  if (!Number.isInteger(count) || pool.pictures.length < count) {
    throw new RangeError('Недостатньо різних малюнків');
  }
  return shuffled(pool.pictures, seed).slice(0, count);
}

export function dealPairs(pool: Pool, count: number, seed: number): Round {
  if (count < 2 || count > 8) throw new RangeError('Потрібно від 2 до 8 пар');
  const chosen = sample(distinctPools([pool])[0], count, seed);
  return { cards: shuffled([...chosen, ...chosen], seed + 1) };
}

export function oddOneOut(main: Pool, other: Pool, count: number, seed: number): Round {
  if (count !== 3 && count !== 4) throw new RangeError('Потрібно 3 або 4 малюнки');
  const [inside, outside] = distinctPools([main, other]);
  const [odd] = sample(outside, 1, seed + 1);
  const cards = shuffled([...sample(inside, count - 1, seed), odd], seed + 2);
  return { cards, answer: cards.indexOf(odd) };
}

export function sortRound(pools: readonly Pool[], seed: number): Round {
  if (pools.length < 2 || pools.length > 3) throw new RangeError('Потрібно 2 або 3 групи');
  const bins = distinctPools(pools).map((pool, i) => {
    const [first, second, example] = sample(pool, Math.min(3, pool.pictures.length), seed + i);
    if (!first) throw new RangeError('Група порожня');
    return {
      name: pool.name,
      example: example ?? first,
      cards: second ? [first, second] : [first],
    };
  });
  return {
    bins,
    cards: shuffled(
      bins.flatMap((bin) => bin.cards),
      seed + bins.length,
    ),
  };
}

/** The cards that may lie next to the asked one: none of them is a second right answer. */
function fairOthers(cards: readonly SymbolRecord[], asked: SymbolRecord) {
  return cards.filter((card) => card !== asked && !cardsConflict(card.labelUk, asked.labelUk));
}

/** Whether «Покажи…» can deal `count` cards with exactly one right answer. */
export function canAskFrom(pool: Pool, count: number): boolean {
  const { pictures } = distinctPools([pool])[0];
  return pictures.some((asked) => fairOthers(pictures, asked).length >= count - 1);
}

export function receptiveRound(pool: Pool, count: number, seed: number): Round {
  if (!Number.isInteger(count) || count < 2 || count > 6) {
    throw new RangeError('Потрібно від 2 до 6 малюнків');
  }
  const pictures = shuffled(distinctPools([pool])[0].pictures, seed);
  for (const asked of pictures) {
    const others = fairOthers(pictures, asked).slice(0, count - 1);
    if (others.length < count - 1) continue;
    const cards = shuffled([asked, ...others], seed + 1);
    return { cards, answer: cards.indexOf(asked) };
  }
  throw new RangeError('Недостатньо різних малюнків');
}

export const SEQUENCE_MIN_STEPS = 3;

/** One step of a sequence, with its picture already loaded. */
export interface SequenceStepCard {
  /** Dictionary word: it has a voice file even when the caption is a longer phrase. */
  word: string;
  /** Caption shown under the picture and read aloud. */
  label: string;
  /** The teacher's own recording of this step, on a schedule of theirs. */
  recordingId?: string;
  /** Absent only for a step of the teacher's own schedule that has no picture. */
  symbol?: SymbolRecord;
  /** Show the caption even when captions are off: the picture alone does not tell the step. */
  captioned?: boolean;
  /** Steps of one group fit each other's places. */
  group?: string;
}

export interface SequenceSource {
  id: string;
  title: string;
  steps: readonly SequenceStepCard[];
}

export interface SequenceRound {
  id: string;
  title: string;
  /** A correct order. Slot `i` takes `steps[i]` or another step of its group (`fitsPlace`). */
  steps: SequenceStepCard[];
  /** Indices into `steps` in the order the cards lie in the tray. Never a correct order. */
  deck: number[];
}

/**
 * `count` of 0 shows every step; otherwise the first `count` steps (3 for beginners).
 * The tray never starts in a correct order, whatever the seed.
 */
export function sequenceRound(source: SequenceSource, count: number, seed: number): SequenceRound {
  if (!Number.isInteger(count) || count < 0 || (count > 0 && count < SEQUENCE_MIN_STEPS)) {
    throw new RangeError('Потрібно щонайменше ' + SEQUENCE_MIN_STEPS + ' кроки');
  }
  const steps = source.steps.slice(0, count || undefined);
  if (steps.length < SEQUENCE_MIN_STEPS) {
    throw new RangeError('У послідовності замало кроків');
  }
  const deck = shuffleSequence(
    steps.map((_, index) => index),
    seed,
    (order) => isRightOrder(steps, order),
  );
  return { id: source.id, title: source.title, steps, deck };
}
