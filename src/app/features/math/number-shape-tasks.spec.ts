import { defaultNumberShapeSettings, type NumberShapeSettings } from '../../core/number-shapes';
import {
  generateTasks,
  nearAnswers,
  TASK_KINDS,
  type NumberShapeTask,
  type TaskOptions,
} from './number-shape-tasks';

const options: TaskOptions = {
  kind: 'mixed',
  max: 10,
  sum: 10,
  count: 12,
  simultaneous: false,
  seed: 42,
};

function checkStock(tasks: NumberShapeTask[], set: NumberShapeSettings) {
  const { counts, signs } = structuredClone(set);
  for (const { a, b, answer } of tasks) {
    expect(--counts[a - 1]).toBeGreaterThanOrEqual(0);
    if (b) expect(--counts[b - 1]).toBeGreaterThanOrEqual(0);
    if (typeof answer === 'string') expect(--signs[answer]).toBeGreaterThanOrEqual(0);
  }
}

describe('Number shape tasks', () => {
  it('reproduces a mix from the seed without changing the stock', () => {
    const set = defaultNumberShapeSettings();
    const first = generateTasks(options, set);
    expect(first).toHaveLength(12);
    expect(new Set(first.map((task) => task.kind))).toEqual(new Set(TASK_KINDS));
    expect(generateTasks(options, set)).toEqual(first);
    expect(generateTasks({ ...options, seed: 43 }, set)).not.toEqual(first);
    expect(set).toEqual(defaultNumberShapeSettings());
  });

  it.each(TASK_KINDS)('generates valid %s prompts and answers in both ranges', (kind) => {
    const set = defaultNumberShapeSettings();
    set.signs.lt = 0;
    set.counts[3] = 0;
    for (const max of [5, 10] as const) {
      const tasks = generateTasks({ ...options, kind, max, count: 20 }, set);
      expect(tasks).toHaveLength(20);
      for (const t of tasks) {
        checkStock([t], set);
        expect(t.kind).toBe(kind);
        expect(Math.max(t.a, t.b ?? 0, t.target ?? 0)).toBeLessThanOrEqual(max);
        const { a, b, target, answer } = t;
        switch (kind) {
          case 'compose':
            expect(answer).toBe(b);
            expect(target).toBe(a + b!);
            expect(target).not.toBe(4);
            break;
          case 'add':
            expect(answer).toBe(a + b!);
            expect(answer).toBeLessThanOrEqual(10);
            break;
          case 'subtract':
            expect(a).toBeGreaterThan(b!);
            expect(answer).toBe(a - b!);
            break;
          case 'compare':
            expect(answer).toBe(a === b ? 'eq' : a > b! ? 'gt' : 'lt');
            break;
          default:
            expect(b).toBeUndefined();
            expect(answer).toBe(a);
        }
      }
    }
  });

  it('allows sums to 20, but cannot use the same plate twice', () => {
    const set = defaultNumberShapeSettings();
    set.counts.fill(0);
    set.counts[9] = 1;
    const config = { ...options, kind: 'add', sum: 20 } as const;
    expect(generateTasks(config, set)).toEqual([]);
    set.counts[9] = 2;
    expect(generateTasks(config, set)[0].answer).toBe(20);
    expect(generateTasks({ ...config, sum: 10 }, set)).toEqual([]);
    expect(generateTasks({ ...config, max: 5 }, set)).toEqual([]);
  });

  it.each([...TASK_KINDS, 'mixed'] as const)('shares the stock across all %s tasks', (kind) => {
    const set = defaultNumberShapeSettings();
    set.signs = { lt: 2, eq: 2, gt: 2 };
    for (let seed = 0; seed < 12; seed++) {
      const tasks = generateTasks({ ...options, seed, kind, simultaneous: true, count: 6 }, set);
      expect(tasks).toHaveLength(6);
      checkStock(tasks, set);
    }
  });

  it('can repeat comparisons separately but needs enough sign pieces simultaneously', () => {
    const set = defaultNumberShapeSettings();
    const compare = { ...options, kind: 'compare' } as const;
    expect(generateTasks(compare, set)).toHaveLength(12);
    expect(generateTasks({ ...compare, simultaneous: true }, set)).toEqual([]);
    set.signs = { lt: 0, eq: 0, gt: 0 };
    expect(generateTasks(compare, set)).toEqual([]);
  });

  it('offers a few answers next to the right one, which is not always in the same place', () => {
    const values = Array.from({ length: 21 }, (_, n) => n);
    const seeds = Array.from({ length: 30 }, (_, seed) => seed);
    for (const count of [2, 3, 4]) {
      const places = new Set<number>();
      for (const seed of seeds) {
        const answers = nearAnswers(values, 7, count, seed);
        expect(answers).toHaveLength(count);
        expect(answers.at(-1)! - answers[0]).toBe(count - 1);
        places.add(answers.indexOf(7));
      }
      expect(places.size).toBe(count);
      expect(nearAnswers(values, 0, count, 1)[0]).toBe(0);
      expect(nearAnswers(values, 20, count, 1).at(-1)).toBe(20);
    }
    expect(nearAnswers(values, 7, 0, 1)).toEqual(values);
    expect(nearAnswers([2, 5], 5, 3, 1)).toEqual([2, 5]);
  });

  it('recovers from a greedy dead end with just enough plates for six sums', () => {
    const set = defaultNumberShapeSettings();
    set.counts.fill(0);
    set.counts[0] = set.counts[8] = 6;
    for (let seed = 0; seed < 20; seed++) {
      const tasks = generateTasks(
        { ...options, kind: 'add', seed, count: 6, simultaneous: true },
        set,
      );
      expect(tasks.map((t) => t.answer)).toEqual(Array(6).fill(10));
      checkStock(tasks, set);
    }
  });

  it('reserves the missing addend and never returns a partial sheet', () => {
    const set = defaultNumberShapeSettings();
    set.counts.fill(0);
    set.counts[0] = 11;
    set.counts[1] = 1;
    const config = { ...options, kind: 'compose', count: 6, simultaneous: true } as const;
    expect(generateTasks(config, set)).toEqual([]);
    set.counts[0] = 12;
    expect(generateTasks(config, set)).toHaveLength(6);
    set.counts.fill(0);
    expect(generateTasks(options, set)).toEqual([]);
  });
});
