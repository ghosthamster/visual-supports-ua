import {
  NUMBER_SHAPE_VALUES,
  isNumberShapeValue,
  type NumberShapeSettings,
  type NumberShapeSign,
  type NumberShapeValue,
} from '../../core/number-shapes';
import { shuffled } from '../activities/generator';

export const TASK_TITLES = {
  number: 'Яке число?',
  find: 'Знайди фігуру',
  add: 'Додавання',
  subtract: 'Віднімання',
  compare: 'Порівняння',
  compose: 'Склади число',
};
export type TaskKind = keyof typeof TASK_TITLES;
export const TASK_KINDS = Object.keys(TASK_TITLES) as TaskKind[];

export interface TaskOptions {
  kind: TaskKind | 'mixed';
  max: 5 | 10;
  sum: 10 | 20;
  count: number;
  simultaneous: boolean;
  seed: number;
}

// a and b are the physical pieces, including the missing addend in "compose".
// The target is a printed outline. Written answers and printed operators cost no pieces.
export interface NumberShapeTask {
  kind: TaskKind;
  a: NumberShapeValue;
  b?: NumberShapeValue;
  target?: NumberShapeValue;
  answer: number | NumberShapeSign;
}

function candidates(options: TaskOptions, set: NumberShapeSettings): NumberShapeTask[] {
  const values = NUMBER_SHAPE_VALUES.filter((n) => n <= options.max && set.counts[n - 1] > 0);
  const tasks: NumberShapeTask[] = [];
  for (const a of values) {
    tasks.push({ kind: 'number', a, answer: a }, { kind: 'find', a, answer: a });
    for (const b of values) {
      if (a === b && set.counts[a - 1] < 2) continue;
      const total = a + b;
      if (total <= options.sum) tasks.push({ kind: 'add', a, b, answer: total });
      if (a > b) tasks.push({ kind: 'subtract', a, b, answer: a - b });
      const sign = a === b ? 'eq' : a < b ? 'lt' : 'gt';
      if (set.signs[sign]) tasks.push({ kind: 'compare', a, b, answer: sign });
      if (isNumberShapeValue(total) && values.includes(total)) {
        tasks.push({ kind: 'compose', a, b, target: total, answer: b });
      }
    }
  }
  return tasks.filter(({ kind }) => options.kind === 'mixed' || options.kind === kind);
}

/**
 * The answers shown when the teacher asks for only a few: `count` neighbours in `values`, the right
 * one among them. The seed picks which neighbours, so the right one is not always in the middle.
 */
export function nearAnswers<T>(values: readonly T[], answer: T, count: number, seed: number): T[] {
  const at = values.indexOf(answer);
  if (!count || count >= values.length || at < 0) return [...values];
  const first = Math.max(0, at - count + 1);
  const last = Math.min(at, values.length - count);
  const [start] = shuffled(
    Array.from({ length: last - first + 1 }, (_, i) => first + i),
    seed,
  );
  return values.slice(start, start + count);
}

type Stock = Pick<NumberShapeSettings, 'counts' | 'signs'>;

function fits({ a, b, answer }: NumberShapeTask, stock: Stock) {
  return (
    stock.counts[a - 1] >= (a === b ? 2 : 1) &&
    (!b || stock.counts[b - 1] > 0) &&
    (typeof answer === 'number' || stock.signs[answer] > 0)
  );
}

function take({ a, b, answer }: NumberShapeTask, stock: Stock): Stock {
  const counts = stock.counts.slice();
  counts[a - 1]--;
  if (b) counts[b - 1]--;
  const signs = { ...stock.signs };
  if (typeof answer === 'string') signs[answer]--;
  return { counts, signs };
}

// If a random choice leaves a dead end, find a matching for the whole sheet.
// For a given value we can use a pair containing it, or leave all its copies
// unused. Branch on the value with the fewest partners to keep the search small.
function matchPairs(
  pool: NumberShapeTask[],
  stock: Stock,
  needed: number,
  failed = new Set<string>(),
): NumberShapeTask[] | null {
  if (!needed) return [];
  const { counts, signs } = stock;
  const key = [needed, ...counts, signs.eq, signs.lt + signs.gt].join(',');
  if (failed.has(key)) return null;
  failed.add(key);
  const available = pool.filter((task) => fits(task, stock));
  const groups = NUMBER_SHAPE_VALUES.map((n) => ({
    n,
    pairs: available.filter(({ a, b }) => n === a || n === b),
  })).filter(({ pairs }) => pairs.length);
  const total = groups.reduce((sum, { n }) => sum + counts[n - 1], 0);
  if (total < needed * 2) return null;
  // Every unequal pair needs at least one plate outside the largest stack.
  const distinct = total - Math.max(...groups.map(({ n }) => counts[n - 1]));
  if (pool[0].kind === 'subtract' && distinct < needed) return null;
  if (pool[0].kind === 'compare') {
    const equals = groups.reduce((sum, { n }) => sum + Math.floor(counts[n - 1] / 2), 0);
    if (Math.min(distinct, signs.lt + signs.gt) + Math.min(signs.eq, equals) < needed) return null;
  }
  const { n, pairs } = groups.sort((x, y) => x.pairs.length - y.pairs.length)[0];
  const tried = new Set<number>();
  for (const task of pairs) {
    // Either orientation consumes the same two plates. For unequal comparisons
    // swapping the operands also swaps the sign, so only their combined stock matters.
    const sum = task.a + task.b!;
    if (tried.has(sum)) continue;
    tried.add(sum);
    const rest = matchPairs(pool, take(task, stock), needed - 1, failed);
    if (rest) return [task, ...rest];
  }
  const remaining = counts.slice();
  remaining[n - 1] = 0;
  return matchPairs(pool, { counts: remaining, signs }, needed, failed);
}

/** All requested tasks or an empty array. Never silently shorten a worksheet. */
export function generateTasks(options: TaskOptions, set: NumberShapeSettings): NumberShapeTask[] {
  const { count, seed, simultaneous, max } = options;
  if (!Number.isInteger(count) || count < 6 || count > 20) return [];
  const pool = shuffled(candidates(options, set), seed);
  if (!pool.length) return [];
  const kinds = shuffled([...new Set(pool.map((task) => task.kind))], seed);
  const deck = pool.slice();
  const result: NumberShapeTask[] = [];
  let stock: Stock = set;
  let left = set.counts.slice(0, max).reduce((a, b) => a + b, 0);
  const singles = pool.some((task) => !task.b);
  if (simultaneous && left < count * (singles ? 1 : 2)) return [];

  while (result.length < count) {
    // Cycle through types and put each chosen example at the back of the deck.
    // Reserve one plate per remaining task if single-plate prompts are allowed.
    const preferred = kinds[result.length % kinds.length];
    const usable = deck.filter(
      (task) =>
        !simultaneous ||
        (fits(task, stock) && !(singles && task.b && left === count - result.length)),
    );
    const task = usable.find((item) => item.kind === preferred) ?? usable[0];
    if (!task) return matchPairs(pool, set, count) ?? [];
    result.push(task);
    deck.push(...deck.splice(deck.indexOf(task), 1));
    if (simultaneous) {
      stock = take(task, stock);
      left -= task.b ? 2 : 1;
    }
  }
  return result;
}
