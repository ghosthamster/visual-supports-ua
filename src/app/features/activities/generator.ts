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
  for (let i = 0; i < count; i++) {
    // Deal cyclically to cover as much of the deck as possible, without repeats on a board.
    const hand = Array.from({ length: size }, (_, j) => deck[(i * size + j) % deck.length]);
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
  return { boards, calls: deck.slice(0, count * size) };
}
