import { describe, expect, it } from 'vitest';
import { vocabularyPicture } from '../activities/activity-config';
import { CATEGORIES, DEFAULT_CONFIG, loadGames, poolKeys, SETS, STORAGE_KEY } from './game-config';
import { GAME_TOPICS } from './game-topics';
import { BUILTIN_SEQUENCES, isRightOrder } from '../activities/sequences';
import {
  dealPairs,
  oddOneOut,
  type Pool,
  receptiveRound,
  type SequenceSource,
  sequenceRound,
  sortRound,
} from './rounds';

const pools: Pool[] = DEFAULT_CONFIG.groups.map((group) => ({
  name: group.source,
  pictures: poolKeys(group).map((key) => vocabularyPicture(key)!),
}));
const [food, transport, animals] = pools;

describe('seeded games', () => {
  it('deals exactly two of each picture for every memory size, without mutating the pool', () => {
    const original = [...food.pictures];
    for (let count = 2; count <= 8; count++) {
      const { cards } = dealPairs(food, count, 31);
      expect(cards).toEqual(dealPairs(food, count, 31).cards);
      expect(cards).toHaveLength(count * 2);
      expect(new Set(cards.map((c) => c.id)).size).toBe(count);
      for (const card of cards) expect(cards.filter((c) => c.id === card.id)).toHaveLength(2);
    }
    expect(food.pictures).toEqual(original);
  });

  it('removes shared pictograms, variants and duplicate labels from both sides before sampling one outsider', () => {
    const shared = food.pictures[0];
    const mixed = {
      ...transport,
      pictures: [
        ...transport.pictures,
        { ...shared, id: shared.id + ':variant', labelUk: 'інший підпис' },
        { ...animals.pictures[0], labelUk: food.pictures[1].labelUk.toUpperCase() },
      ],
    };
    for (let seed = 0; seed < 60; seed++) {
      const n = 3 + (seed % 2);
      const { cards, answer } = oddOneOut(food, mixed, n, seed);
      expect(cards).toHaveLength(n);
      expect(cards.filter((p) => transport.pictures.includes(p))).toEqual([cards[answer!]]);
      expect(cards.filter((p) => food.pictures.slice(2).includes(p))).toHaveLength(n - 1);
      expect(oddOneOut(food, mixed, n, seed)).toEqual({ cards, answer });
    }
  });

  it('gives every sorting card exactly one bin and each bin a distinct example when available', () => {
    for (const groups of [pools.slice(0, 2), pools]) {
      const round = sortRound(groups, 42);
      expect(round).toEqual(sortRound(groups, 42));
      expect(round.cards).toHaveLength(groups.length * 2);
      expect(round.bins?.map((bin) => bin.name)).toEqual(groups.map((pool) => pool.name));
      for (const card of round.cards) {
        expect(round.bins?.filter((bin) => bin.cards.includes(card))).toHaveLength(1);
        expect(round.bins?.some((bin) => bin.example.id === card.id)).toBe(false);
      }
    }
  });

  it('offers exactly one target among distinct receptive choices at each difficulty', () => {
    for (let count = 2; count <= 6; count++) {
      const { cards, answer } = receptiveRound(animals, count, 24);
      expect(cards).toHaveLength(count);
      expect(new Set(cards.map((c) => c.labelUk)).size).toBe(count);
      expect(animals.pictures).toContain(cards[answer!]);
      expect(receptiveRound(animals, count, 24)).toEqual({ cards, answer });
    }
  });

  it('rejects invalid counts, exhausted pools and ambiguous rounds', () => {
    expect(() => dealPairs(food, 9, 0)).toThrow(RangeError);
    expect(() =>
      dealPairs({ ...food, pictures: [food.pictures[0], food.pictures[0]] }, 2, 0),
    ).toThrow(RangeError);
    expect(() => oddOneOut(food, food, 4, 0)).toThrow(RangeError);
    expect(() => sortRound([food], 0)).toThrow(RangeError);
    expect(() => sortRound([food, food], 0)).toThrow(RangeError);
    expect(() => receptiveRound(food, 7, 0)).toThrow(RangeError);
  });

  it('falls back safely for missing, corrupt or out-of-range settings', () => {
    expect(loadGames(null)).toEqual(DEFAULT_CONFIG);
    for (const value of [
      '{',
      '{}',
      JSON.stringify({
        ...DEFAULT_CONFIG,
        game: 'sort',
        counts: { ...DEFAULT_CONFIG.counts, sort: 4 },
      }),
    ]) {
      sessionStorage.setItem(STORAGE_KEY, value);
      expect(loadGames(sessionStorage)).toEqual(DEFAULT_CONFIG);
    }
    sessionStorage.removeItem(STORAGE_KEY);
  });
});

describe('game sources', () => {
  const group = (source: string) => ({ source, name: '', picks: [], seed: 123 });

  it('starts with three distinct curated topics', () => {
    const ids = DEFAULT_CONFIG.groups.map(({ source }) => source);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(GAME_TOPICS.some((topic) => topic.id === id)).toBe(true);
  });

  it('limits a large source to a repeatable sample for the saved selection', () => {
    const animals = group('category:animals');
    const sample = poolKeys(animals);
    expect(sample).toHaveLength(40);
    expect(poolKeys({ ...animals })).toEqual(sample);
    expect(poolKeys({ ...animals, seed: 321 })).not.toEqual(sample);
  });

  it('keeps picture actions but removes requests and descriptors from single-pool sources', () => {
    expect(poolKeys(group('category:actions'))).toHaveLength(40);
    expect(poolKeys(group('set:food'))).toContain('word:їсти');
    const labels = [...SETS, ...CATEGORIES].flatMap((source) => source.labels);
    for (const label of ['солодкий', 'готово', 'стоп', 'молодець', 'мені подобається']) {
      expect(labels).not.toContain(label);
    }
  });

  it.each(['odd', 'sort'])(
    'migrates old %s groups without losing custom picks or options',
    (game) => {
      const custom = { ...group('custom'), name: 'Наш клас', picks: ['photo:1'] };
      const saved = {
        ...DEFAULT_CONFIG,
        game,
        speech: true,
        groups: [group('set:school-day'), group('category:routine'), custom],
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      const restored = loadGames(sessionStorage);
      sessionStorage.removeItem(STORAGE_KEY);
      expect(restored.game).toBe(game);
      expect(restored.speech).toBe(true);
      expect(restored.groups.map((g) => g.source)).toEqual([
        'topic:fruit',
        'topic:transport',
        'custom',
      ]);
      expect(restored.groups[2]).toEqual(custom);
    },
  );

  it('avoids duplicating an existing topic when replacing a legacy source', () => {
    const saved = {
      ...DEFAULT_CONFIG,
      game: 'sort',
      groups: [group('set:numbers'), group('topic:fruit'), group('topic:mammals')],
    };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    const restored = loadGames(sessionStorage);
    sessionStorage.removeItem(STORAGE_KEY);
    expect(restored.groups.map((g) => g.source)).toEqual([
      'topic:transport',
      'topic:fruit',
      'topic:mammals',
    ]);
  });
});

describe('sequence round', () => {
  const source = (id: string, length: number): SequenceSource => ({
    id,
    title: 'Послідовність ' + length,
    steps: Array.from({ length }, (_, i) => ({
      word: 'крок ' + i,
      label: 'Крок ' + i,
      symbol: { ...food.pictures[0], id: 'step-' + i },
    })),
  });

  it('never leaves the cards in the correct order, for every size and many seeds', () => {
    for (let length = 3; length <= 6; length++) {
      for (let seed = 0; seed < 300; seed++) {
        const { deck } = sequenceRound(source('s', length), 0, seed);
        expect([...deck].sort()).toEqual(Array.from({ length }, (_, i) => i));
        expect(
          deck.every((step, i) => step === i),
          `${length} steps, seed ${seed}`,
        ).toBe(false);
      }
    }
  });

  it('repeats for the same seed and varies between seeds', () => {
    const sequence = source('s', 6);
    const deck = sequenceRound(sequence, 0, 5).deck;
    expect(sequenceRound(sequence, 0, 5).deck).toEqual(deck);
    const decks = new Set(
      Array.from({ length: 20 }, (_, seed) => sequenceRound(sequence, 0, seed).deck.join()),
    );
    expect(decks.size).toBeGreaterThan(5);
  });

  it('shows every step, or only the first three for beginners', () => {
    const sequence = source('s', 5);
    const all = sequenceRound(sequence, 0, 1);
    expect(all.steps).toEqual(sequence.steps);
    expect(all.deck).toHaveLength(5);
    const beginner = sequenceRound(sequence, 3, 1);
    expect(beginner.steps).toEqual(sequence.steps.slice(0, 3));
    expect([...beginner.deck].sort()).toEqual([0, 1, 2]);
    expect(beginner.deck).not.toEqual([0, 1, 2]);
    // A short sequence is simply shown whole.
    expect(sequenceRound(source('s', 3), 3, 1).steps).toHaveLength(3);
  });

  it('rejects fewer than three steps', () => {
    expect(() => sequenceRound(source('s', 2), 0, 0)).toThrow(RangeError);
    expect(() => sequenceRound(source('s', 5), 2, 0)).toThrow(RangeError);
    expect(() => sequenceRound(source('s', 5), 1.5, 0)).toThrow(RangeError);
    expect(() => sequenceRound(source('s', 5), -1, 0)).toThrow(RangeError);
  });

  it('plays the built-in sequences without copying their data', () => {
    for (const { id, title, steps } of BUILTIN_SEQUENCES) {
      const cards = steps.map(({ word, label }) => ({
        word,
        label,
        symbol: vocabularyPicture('word:' + word)!,
      }));
      const round = sequenceRound({ id, title, steps: cards }, 0, 9);
      expect(round.steps.map((step) => step.word)).toEqual(steps.map((step) => step.word));
      expect(round.deck.every((step, i) => step === i)).toBe(false);
    }
  });

  it('never starts in any right order, also when steps are interchangeable', () => {
    for (const { id, title, steps } of BUILTIN_SEQUENCES) {
      const cards = steps.map(({ word, label, group }) => ({
        word,
        label,
        group,
        symbol: vocabularyPicture('word:' + word)!,
      }));
      for (const count of [0, 3]) {
        for (let seed = 0; seed < 200; seed++) {
          const round = sequenceRound({ id, title, steps: cards }, count, seed);
          expect(isRightOrder(round.steps, round.deck), `${id}, ${count}, ${seed}`).toBe(false);
        }
      }
    }
  });
});
