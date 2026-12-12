import { describe, expect, it } from 'vitest';
import { vocabularyPicture } from '../activities/activity-config';
import { DEFAULT_CONFIG, loadGames, poolKeys, STORAGE_KEY } from './game-config';
import { dealPairs, oddOneOut, type Pool, receptiveRound, sortRound } from './rounds';

const pools: Pool[] = DEFAULT_CONFIG.groups.map((group) => ({
  name: group.source,
  pictures: poolKeys(group).map((key) => vocabularyPicture(key)!),
}));
const [food, clothes, animals] = pools;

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
      ...clothes,
      pictures: [
        ...clothes.pictures,
        { ...shared, id: shared.id + ':variant', labelUk: 'інший підпис' },
        { ...animals.pictures[0], labelUk: food.pictures[1].labelUk.toUpperCase() },
      ],
    };
    for (let seed = 0; seed < 60; seed++) {
      const n = 3 + (seed % 2);
      const { cards, answer } = oddOneOut(food, mixed, n, seed);
      expect(cards).toHaveLength(n);
      expect(cards.filter((p) => clothes.pictures.includes(p))).toEqual([cards[answer!]]);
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
