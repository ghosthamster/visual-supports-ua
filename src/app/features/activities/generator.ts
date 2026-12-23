/** Mulberry32. Each worksheet starts a fresh stream so rendering never advances the seed. */
function randomStream(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], random: () => number, singleCycle = false): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    // Sattolo's algorithm excludes i, producing a single cycle with no fixed points.
    const j = Math.floor(random() * (singleCycle ? i : i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function shuffled<T>(items: readonly T[], seed: number): T[] {
  return shuffle(items, randomStream(seed));
}

const isIdentity = (order: readonly number[]) => order.every((value, i) => value === i);

/**
 * Seedable shuffle for sequencing cards that never returns a solved order when given two or more
 * steps. `solved` tells which orders of indices are right; by default only the listed one. Uses
 * Fisher-Yates with rejection of solved permutations and falls back to Sattolo's single-cycle
 * derangement. That moves every step, so it is unsolved whenever some step has just one place.
 */
export function shuffleSequence<T>(
  items: readonly T[],
  seed: number,
  solved: (order: readonly number[]) => boolean = isIdentity,
): T[] {
  if (items.length < 2) return [...items];
  const random = randomStream(seed);
  const indices = Array.from({ length: items.length }, (_, i) => i);
  let order = shuffle(indices, random);
  for (let tries = 0; tries < 16 && solved(order); tries++) {
    order = shuffle(indices, random);
  }
  if (solved(order)) {
    order = shuffle(indices, random, true);
  }
  return order.map((index) => items[index]);
}

/** Advances past repeated layouts when clicking «Перемішати ще раз» on a sequence. */
export function nextSequenceSeed(
  length: number,
  seed: number,
  solved?: (order: readonly number[]) => boolean,
) {
  if (length <= 2) return (seed + 1) >>> 0;
  const indices = Array.from({ length }, (_, i) => i);
  const previous = shuffleSequence(indices, seed, solved);
  let next = (seed + 1) >>> 0;
  for (let tries = 0; tries < 32; tries++) {
    if (shuffleSequence(indices, next, solved).some((value, i) => value !== previous[i])) break;
    next = (next + 1) >>> 0;
  }
  return next;
}

/** Small decks can repeat the same permutation for several consecutive seeds.
 * Sorting and the left column of matching both start with this shuffle.
 */
export function nextShuffleSeed(items: readonly string[], seed: number) {
  const previous = shuffled(items, seed);
  let next = (seed + 1) >>> 0;
  for (let tries = 0; tries < 32; tries++) {
    if (shuffled(items, next).some((item, i) => item !== previous[i])) break;
    next = (next + 1) >>> 0;
  }
  return next;
}

/** The caller supplies one entry per distinct picture. */
export function matchingPairs<T>(items: readonly T[], seed: number) {
  if (items.length < 3 || items.length > 8 || new Set(items).size !== items.length) {
    throw new RangeError('Matching needs 3–8 distinct pictures');
  }
  const random = randomStream(seed);
  const left = shuffle(items, random);
  const right = shuffle(left, random, true);
  return left.map((target, i) => ({ target, match: right[i] }));
}

/**
 * Picture-to-word worksheet: the pictures keep their order in the left column, the same items
 * come back in the right column in a seeded shuffle that is never the identity order.
 * `answers[i]` is the right-column position of the word for `left[i]`.
 */
export function connectLines<T>(items: readonly T[], seed: number) {
  if (items.length < 3 || items.length > 6 || new Set(items).size !== items.length) {
    throw new RangeError('Connecting needs 3–6 distinct pictures');
  }
  const order = shuffleSequence(
    items.map((_, index) => index),
    seed,
  );
  const answers = items.map((_, index) => order.indexOf(index));
  return { left: [...items], right: order.map((index) => items[index]), answers };
}

export function findSame<T>(items: readonly T[], rows: number, options: number, seed: number) {
  const pool = [...new Set(items)];
  if (
    ![4, 5].includes(options) ||
    pool.length < options ||
    !Number.isInteger(rows) ||
    rows < 1 ||
    rows > pool.length
  ) {
    throw new RangeError('Insufficient distinct pictures for the requested rows and options');
  }
  const random = randomStream(seed);
  return shuffle(pool.slice(0, rows), random).map((target) => {
    const others = shuffle(
      pool.filter((item) => item !== target),
      random,
    );
    return { target, choices: shuffle([target, ...others.slice(0, options - 1)], random) };
  });
}

export function lotto<T>(items: readonly T[], side: number, count: number, seed: number) {
  const random = randomStream(seed);
  const deck = shuffle([...new Set(items)], random);
  const size = side * side;
  if (
    ![2, 3, 4].includes(side) ||
    deck.length < size ||
    !Number.isInteger(count) ||
    count < 2 ||
    count > 6
  ) {
    throw new RangeError('Invalid lotto dimensions, board count or picture pool');
  }

  const boards: T[][] = [];
  const hands: Set<T>[] = [];
  const repeatsHand = (hand: readonly T[]) =>
    hands.some((other) => hand.every((item) => other.has(item)));
  for (let i = 0; i < count; i++) {
    // Deal cyclically to cover as much of the deck as possible, without repeats on a board.
    let hand = Array.from({ length: size }, (_, j) => deck[(i * size + j) % deck.length]);
    // Once the deck wraps, a cyclic hand can repeat an earlier board's pictures, and two
    // children would then win on the same call. Draw fresh hands until the set differs.
    for (let tries = 0; tries < 64 && repeatsHand(hand); tries++) {
      hand = shuffle(deck, random).slice(0, size);
    }
    hands.push(new Set(hand));
    const board = shuffle(hand, random);
    // Even a 2×2 hand has eight distinct rotations/reversed rotations for at most six boards.
    for (
      let attempt = 1;
      boards.some((other) => other.every((item, j) => item === board[j]));
      attempt++
    ) {
      if (attempt === size) board.reverse();
      else board.push(board.shift()!);
    }
    boards.push(board);
  }
  const used = new Set(boards.flat());
  return { boards, calls: deck.filter((item) => used.has(item)) };
}

/** True when every board can hold a different set of pictures. */
export function lottoHandsCanDiffer(pictures: number, side: number, boards: number) {
  const size = side * side;
  // C(pictures, size) >= boards, computed incrementally to stay small.
  let combinations = 1;
  for (let k = 1; k <= size && combinations < boards; k++) {
    combinations = (combinations * (pictures - size + k)) / k;
  }
  return pictures >= size && combinations >= boards;
}
