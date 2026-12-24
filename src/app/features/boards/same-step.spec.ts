import type { Board, BoardItem } from '../../core/models';
import { findStep, sameSteps } from './same-step';

const item = (symbolId: string | null, label?: string): BoardItem => ({
  symbolId,
  done: false,
  ...(label === undefined ? {} : { label }),
});
/** One letter is one picture; a space is an empty place. */
const row = (letters: string) => [...letters].map((id) => item(id === ' ' ? null : id));
const board = (items: BoardItem[], patch: Partial<Board> = {}) =>
  ({ type: 'schedule', items, ...patch }) as Board;
const find = (before: string, index: number, now: string) =>
  findStep(board(row(before)), index, board(row(now)));

describe('the same step in a newer version of a board', () => {
  it('follows a step that others were put before, taken from, or that was moved', () => {
    expect(find('abc', 1, 'xabc')).toBe(2);
    expect(find('abc', 2, 'bc')).toBe(1);
    expect(find('abc', 0, 'bca')).toBe(2);
  });

  it('gives nothing for a step that is gone, even when another took its place', () => {
    expect(find('abc', 1, 'ac')).toBeUndefined();
    expect(find('abc', 1, 'axc')).toBeUndefined();
    expect(find('abc', 1, 'a c')).toBeUndefined();
  });

  it('tells two equal steps apart by their neighbours', () => {
    expect(find('abac', 2, 'bac')).toBe(1);
    expect(find('abac', 0, 'bac')).toBeUndefined();
    expect(find('abac', 2, 'xabac')).toBe(3);
  });

  it('knows a step by its picture after a new caption, and by its caption after a new picture', () => {
    const before = board([item('a', 'Читати'), item('b', 'Гуляти')]);
    expect(findStep(before, 0, board([item('b', 'Гуляти'), item('a', 'Книга')]))).toBe(1);
    expect(findStep(before, 1, board([item('c', 'Гуляти'), item('a', 'Читати')]))).toBe(0);
  });

  it('does not take another step with the same picture for one that is gone', () => {
    const before = board([item('a', 'Руки'), item('a', 'Обличчя')]);
    expect(findStep(before, 0, board([item('a', 'Обличчя')]))).toBeUndefined();
  });

  it('looks only at the same day of a week, and at the number of a token', () => {
    const week = (letters: string, counts: number[]) =>
      board(row(letters), { type: 'week', days: counts.map((count) => ({ count })) });
    expect(findStep(week('abab', [2, 2]), 2, week('xabab', [3, 2]))).toBe(3);
    expect(findStep(week('ab', [1, 1]), 1, week('ab', [2, 0]))).toBeUndefined();
    const tokens = (count: number) => board(row(' '.repeat(count)), { type: 'token' });
    expect(findStep(tokens(5), 3, tokens(10))).toBe(3);
    expect(findStep(tokens(5), 3, tokens(3))).toBeUndefined();
  });

  it('finds a step whose neighbour was replaced, and gives nothing for a cancelled one', () => {
    const now = board([
      item('a'),
      { ...item('b'), cancelled: true },
      { ...item('x'), replaces: true },
      item('c'),
    ]);
    expect(findStep(board(row('abc')), 2, now)).toBe(3);
    expect(findStep(board(row('abc')), 1, now)).toBeUndefined();
    expect(sameSteps(row('abc'), now.items)).toEqual([0, 1, undefined, 2]);
  });

  it('pairs every card at most once', () => {
    expect(sameSteps(row('aab'), row('baaa'))).toEqual([2, 0, 1, undefined]);
  });
});
