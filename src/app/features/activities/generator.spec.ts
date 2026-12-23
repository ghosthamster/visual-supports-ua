import { describe, expect, it } from 'vitest';
import {
  connectLines,
  findSame,
  lotto,
  lottoHandsCanDiffer,
  matchingPairs,
  nextConnectSeed,
  nextSequenceSeed,
  nextShuffleSeed,
  shuffled,
  shuffleSequence,
} from './generator';

const pictures = Array.from({ length: 24 }, (_, index) => index);
const seeds = [0, -1, 0xffffffff, ...pictures.map((i) => i * 87)];

describe('worksheet generator', () => {
  it('replays the same shuffle without mutating the source', () => {
    const original = Object.freeze([...pictures]);
    const result = shuffled(original, 710);
    expect(result).toEqual(shuffled(original, 710));
    expect(result).not.toEqual(shuffled(original, 711));
    expect(new Set(result)).toEqual(new Set(original));
    expect(shuffled([], 1)).toEqual([]);
    expect(shuffled([1], 1)).toEqual([1]);
  });

  it('advances past repeated layouts for a two-card sorting strip', () => {
    const items = ['a', 'b'];
    let seed = 1;
    for (let i = 0; i < 50; i++) {
      const next = nextShuffleSeed(items, seed);
      expect(shuffled(items, next)).not.toEqual(shuffled(items, seed));
      seed = next;
    }
  });

  it('never returns the identity order when shuffling 2 or more sequence steps', () => {
    const manySeeds = [0, -1, 0xffffffff, ...Array.from({ length: 200 }, (_, i) => i + 1)];
    for (let n = 2; n <= 6; n++) {
      const steps = Object.freeze(Array.from({ length: n }, (_, i) => i + 1));
      const seen = new Set<string>();
      for (const seed of manySeeds) {
        const result = shuffleSequence(steps, seed);
        expect(result).toEqual(shuffleSequence(steps, seed));
        expect(result).toHaveLength(n);
        expect(new Set(result)).toEqual(new Set(steps));
        expect(result.every((value, i) => value === steps[i])).toBe(false);
        seen.add(result.join(','));
      }
      if (n === 2) {
        expect(seen.size).toBe(1);
      } else {
        expect(seen.size).toBeGreaterThan(1);
      }
    }
    expect(shuffleSequence([], 1)).toEqual([]);
    expect(shuffleSequence([1], 1)).toEqual([1]);
  });

  it('advances to a visibly different sequence order for 3–6 steps', () => {
    for (let n = 3; n <= 6; n++) {
      const steps = Array.from({ length: n }, (_, i) => i + 1);
      let seed = 1;
      for (let i = 0; i < 30; i++) {
        const next = nextSequenceSeed(n, seed);
        expect(shuffleSequence(steps, next)).not.toEqual(shuffleSequence(steps, seed));
        seed = next;
      }
    }
    expect(nextSequenceSeed(2, 1)).toBe(2);
  });

  it('keeps every match off its own row at every supported size', () => {
    for (const seed of seeds) {
      for (let n = 3; n <= 8; n++) {
        const ids = pictures.slice(0, n);
        const pairs = matchingPairs(ids, seed);
        expect(pairs).toEqual(matchingPairs(ids, seed));
        expect(pairs.every(({ target, match }) => target !== match)).toBe(true);
        expect(new Set(pairs.map((row) => row.target))).toEqual(new Set(ids));
        expect(new Set(pairs.map((row) => row.match))).toEqual(new Set(ids));
      }
    }
  });

  it.each([2, 3, 4])(
    'deals distinct boards of width %i and calls each used picture once',
    (side) => {
      for (const seed of seeds) {
        for (const count of [2, 3, 4, 5, 6]) {
          for (const length of [side ** 2, side ** 2 + 1, 24]) {
            const ids = pictures.slice(0, length);
            const { boards, calls } = lotto([...ids, ids[0]], side, count, seed);
            expect(boards).toHaveLength(count);
            expect(new Set(boards.map((board) => board.join(','))).size).toBe(count);
            expect(
              boards.every(
                (board) => board.length === side ** 2 && new Set(board).size === board.length,
              ),
            ).toBe(true);
            expect(new Set(calls).size).toBe(calls.length);
            if (lottoHandsCanDiffer(length, side, count)) {
              const sets = boards.map((board) => [...board].sort((a, b) => a - b).join(','));
              expect(new Set(sets).size).toBe(count);
            }
            expect(new Set(calls)).toEqual(new Set(boards.flat()));
            expect(calls.every((id) => ids.includes(id))).toBe(true);
          }
        }
      }
    },
  );

  it('knows when every board can get its own set of pictures', () => {
    expect(lottoHandsCanDiffer(4, 2, 2)).toBe(false);
    expect(lottoHandsCanDiffer(5, 2, 5)).toBe(true);
    expect(lottoHandsCanDiffer(5, 2, 6)).toBe(false);
    expect(lottoHandsCanDiffer(16, 4, 2)).toBe(false);
    expect(lottoHandsCanDiffer(17, 4, 6)).toBe(true);
    expect(lottoHandsCanDiffer(24, 4, 6)).toBe(true);
    expect(lottoHandsCanDiffer(3, 2, 2)).toBe(false);
  });

  it('replays even a minimum deck for six players', () => {
    const ids = Object.freeze([1, 2, 3, 4]);
    expect(lotto(ids, 2, 6, 1)).toEqual(lotto(ids, 2, 6, 1));
    expect(lotto(ids, 2, 6, 1)).not.toEqual(lotto(ids, 2, 6, 2));
  });

  it.each([4, 5])('includes exactly one match among %i distinct choices', (options) => {
    const positions = new Set<number>();
    for (const seed of seeds) {
      const pool = pictures.slice(0, options);
      const rows = findSame([...pool, 0, 1], options, options, seed);
      expect(rows).toEqual(findSame(pool, options, options, seed));
      expect(new Set(rows.map((row) => row.target))).toEqual(new Set(pool));
      for (const { target, choices } of rows) {
        expect(choices).toHaveLength(options);
        expect(new Set(choices)).toEqual(new Set(pool));
        expect(choices.filter((id) => id === target)).toHaveLength(1);
        positions.add(choices.indexOf(target));
      }
    }
    expect(positions.size).toBe(options);
  });

  /** The longest run of equal values. */
  const longestRun = (values: readonly number[]) => {
    let longest = 0;
    let run = 0;
    values.forEach((value, i) => {
      run = value === values[i - 1] ? run + 1 : 1;
      longest = Math.max(longest, run);
    });
    return longest;
  };
  const thousandSeeds = Array.from({ length: 1000 }, (_, i) => i);

  it.each([4, 5])('spreads the answers evenly over %i columns, two running at most', (options) => {
    const totals = Array<number>(options).fill(0);
    for (const seed of thousandSeeds) {
      for (const rows of [1, 3, 5, 6, 12]) {
        const columns = findSame(pictures, rows, options, seed).map((row) =>
          row.choices.indexOf(row.target),
        );
        expect(longestRun(columns)).toBeLessThanOrEqual(2);
        const used = totals.map((_, column) => columns.filter((c) => c === column).length);
        expect(Math.max(...used) - Math.min(...used)).toBeLessThanOrEqual(1);
        // One row a sheet shows whether some column is preferred over many sheets.
        if (rows === 1) totals[columns[0]]++;
      }
    }
    const share = 1000 / options;
    for (const total of totals) expect(Math.abs(total - share)).toBeLessThan(share * 0.25);
  });

  it('never puts the answers of three rows running in the same place when matching', () => {
    for (const seed of thousandSeeds) {
      for (let n = 3; n <= 8; n++) {
        const ids = pictures.slice(0, n);
        const pairs = matchingPairs(ids, seed);
        const shifts = pairs.map(
          ({ target }, i) => pairs.findIndex(({ match }) => match === target) - i,
        );
        expect(longestRun(shifts)).toBeLessThanOrEqual(2);
        if (n > 6) continue;
        const { answers } = connectLines(ids, seed);
        expect(longestRun(answers.map((row, i) => row - i))).toBeLessThanOrEqual(2);
      }
    }
  });

  it('advances to a visibly different order of words', () => {
    for (let n = 3; n <= 6; n++) {
      const ids = pictures.slice(0, n);
      let seed = 1;
      for (let i = 0; i < 30; i++) {
        const next = nextConnectSeed(n, seed);
        expect(connectLines(ids, next).right).not.toEqual(connectLines(ids, seed).right);
        seed = next;
      }
    }
  });

  it('can use a larger pool for distractors than for targets', () => {
    const [row] = findSame(pictures, 1, 4, 0);
    expect(row.target).toBe(0);
    expect(new Set(row.choices).size).toBe(4);
  });

  it('rejects impossible or unsupported settings', () => {
    expect(() => matchingPairs([1, 2], 0)).toThrow(RangeError);
    expect(() => matchingPairs([1, 2, 2], 0)).toThrow(RangeError);
    expect(() => matchingPairs(pictures, 0)).toThrow(RangeError);
    expect(() => lotto([1, 2, 3, 3], 2, 2, 0)).toThrow(RangeError);
    expect(() => lotto(pictures, 5, 3, 0)).toThrow(RangeError);
    expect(() => lotto(pictures, 2, 7, 0)).toThrow(RangeError);
    expect(() => findSame([1, 2, 3, 4], 3, 5, 0)).toThrow(RangeError);
    expect(() => findSame([1, 2, 3, 4], 6, 4, 0)).toThrow(RangeError);
    expect(() => findSame(pictures, 4, 3, 0)).toThrow(RangeError);
  });

  it('connects pictures to words in a shuffled right column that is never in the left order', () => {
    const manySeeds = [...seeds, ...Array.from({ length: 200 }, (_, i) => i + 1)];
    for (let n = 3; n <= 6; n++) {
      const ids = pictures.slice(0, n);
      const outcomes = new Set<string>();
      for (const seed of manySeeds) {
        const lines = connectLines(ids, seed);
        expect(lines).toEqual(connectLines(ids, seed));
        expect(lines.left).toEqual(ids);
        expect(new Set(lines.right)).toEqual(new Set(ids));
        expect(lines.right).toHaveLength(n);
        expect(lines.right).not.toEqual(ids);
        outcomes.add(lines.right.join(','));
      }
      expect(outcomes.size).toBeGreaterThan(1);
    }
  });

  it('maps every picture to the right-column row that holds its word', () => {
    for (let n = 3; n <= 6; n++) {
      const ids = pictures.slice(0, n);
      for (const seed of seeds) {
        const { left, right, answers } = connectLines(ids, seed);
        expect(answers).toHaveLength(n);
        // Every right-column row is the answer of exactly one picture.
        expect([...answers].sort((a, b) => a - b)).toEqual(ids.map((_, i) => i));
        expect(answers.every((row, i) => right[row] === left[i])).toBe(true);
      }
    }
  });

  it('keeps connecting to 3–6 distinct pictures', () => {
    expect(() => connectLines(pictures.slice(0, 2), 1)).toThrow(RangeError);
    expect(() => connectLines(pictures.slice(0, 7), 1)).toThrow(RangeError);
    expect(() => connectLines([1, 2, 2, 3], 1)).toThrow(RangeError);
    expect(() => connectLines(pictures.slice(0, 3), 1)).not.toThrow();
    expect(() => connectLines(pictures.slice(0, 6), 1)).not.toThrow();
  });

  it('does not change the pictures it was given', () => {
    const ids = Object.freeze(pictures.slice(0, 5));
    expect(() => connectLines(ids, 9)).not.toThrow();
    expect(ids).toEqual(pictures.slice(0, 5));
  });
});
