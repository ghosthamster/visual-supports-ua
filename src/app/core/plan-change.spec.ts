import type { Board, BoardItem } from './models';
import { backupSchemaVersionFor } from './models';
import {
  cancelStep,
  hasPlanChange,
  isReplacement,
  moveStep,
  placeStep,
  removeStep,
  restoreStep,
  tidyPlan,
  usualPlan,
} from './plan-change';
import { buildSharePayload, validateSharePayload } from './share/board-share';
import { copyDay, resetProgress, usualBoard } from './week';

const step = (symbolId: string | null): BoardItem => ({ symbolId, done: false });
/** One letter is one picture, `-` after it: cancelled, `+` before it: in the stead of the last one. */
const plan = (text: string): BoardItem[] =>
  [...text.matchAll(/(\+?)([a-z_])(-?)/g)].map(([, replaces, id, cancelled]) => ({
    ...step(id === '_' ? null : id),
    ...(cancelled ? { cancelled: true as const } : {}),
    ...(replaces ? { replaces: true as const } : {}),
  }));
const text = (items: readonly BoardItem[]) =>
  items
    .map((i) => `${i.replaces ? '+' : ''}${i.symbolId ?? '_'}${i.cancelled ? '-' : ''}`)
    .join('');

describe('a change of plan', () => {
  it('cancels a step in its place and takes its tick', () => {
    const items = cancelStep([{ ...step('a'), done: true }, step('b')], 0);
    expect(text(items)).toBe('a-b');
    expect(items[0].done).toBe(false);
  });

  it('puts the new step right after the one it replaces, also a second time', () => {
    const once = placeStep(plan('abc'), 1, step('x'), true);
    expect([text(once.items), once.index]).toEqual(['ab-+xc', 2]);
    const twice = placeStep(once.items, 2, step('y'), true);
    expect([text(twice.items), twice.index]).toEqual(['ab-+x-+yc', 3]);
  });

  it('puts an ordinary step after the pair, never between', () => {
    expect(text(placeStep(plan('abc'), 0, step('x'), false).items)).toBe('axbc');
    expect(text(placeStep(plan('a-+bc'), 0, step('x'), false).items)).toBe('a-+bxc');
  });

  it('takes a cancellation back together with its replacement', () => {
    expect(text(restoreStep(plan('a-b'), 0))).toBe('ab');
    expect(text(restoreStep(plan('a-+xbc'), 0))).toBe('abc');
    expect(text(restoreStep(plan('a-+x-+yb'), 0))).toBe('ab');
    expect(text(restoreStep(plan('a-+x-+yb'), 1))).toBe('a-+xb');
    expect(text(restoreStep(plan('a-+xb'), 0, 3))).toBe('ab_');
  });

  it('moves a cancelled step with its replacement, and others past both', () => {
    const move = (items: string, index: number, direction: number) => {
      const moved = moveStep(plan(items), index, direction);
      return moved && [text(moved.items), moved.index];
    };
    expect(move('abc', 1, 1)).toEqual(['acb', 2]);
    expect(move('ab-+xc', 1, -1)).toEqual(['b-+xac', 0]);
    expect(move('ab-+xc', 2, 1)).toEqual(['acb-+x', 3]);
    expect(move('ab-+xc', 3, -1)).toEqual(['acb-+x', 1]);
    expect(move('ab-+xc', 0, 1)).toEqual(['b-+xac', 2]);
    expect(move('a-+xc', 1, -1)).toBeUndefined();
    expect(move('ca-+x', 1, 1)).toBeUndefined();
  });

  it('gives the replacement of a deleted card to no other cancelled one', () => {
    expect(text(removeStep(plan('p-a-+xb'), 1))).toBe('p-xb');
    expect(text(removeStep(plan('a-+x-+yb'), 1))).toBe('a-+yb');
    expect(text(removeStep(plan('ba-+x'), 0))).toBe('a-+x');
  });

  it('drops marks that mean nothing any more', () => {
    expect(text(tidyPlan([...plan('_-'), ...plan('+xb')]))).toBe('_xb');
    expect(text(tidyPlan(plan('+xa-+y')))).toBe('xa-+y');
    expect(isReplacement(plan('a+x'), 1)).toBe(false);
    expect(hasPlanChange(plan('_-a'))).toBe(false);
  });

  it('gives the usual plan back and keeps the ticks', () => {
    const items = plan('ab-+xc-d');
    items[0].done = true;
    expect(text(usualPlan(items))).toBe('abcd');
    expect(usualPlan(items)[0].done).toBe(true);
    expect(text(usualPlan(plan('a-+xb'), 3))).toBe('ab_');
  });

  it('stays after the ticks are cleared', () => {
    const items = resetProgress({ type: 'schedule', items: plan('ab-+x') } as Board);
    expect(text(items)).toBe('ab-+x');
  });

  it('is not copied to another day', () => {
    const week = {
      type: 'week',
      items: plan('a-+xb-'),
      days: [{ count: 2 }, { count: 1 }, { count: 0 }],
    } as Board;
    const copied = copyDay(week, 0, [2]);
    expect(text(copied.items)).toBe('a-+xb-a');
    const usual = usualBoard(week);
    expect(text(usual.items)).toBe('ab');
    expect(usual.days).toEqual([{ count: 1 }, { count: 1 }, { count: 0 }]);
  });

  it('is not shared: the receiver gets the usual plan in the old format', () => {
    const ids = [1, 2, 3, 4].map((n) => `arasaac:${n}`);
    const board = {
      type: 'schedule',
      title: 'День',
      items: [
        step(ids[0]),
        { ...step(ids[1]), cancelled: true },
        { ...step(ids[2]), replaces: true },
        step(ids[3]),
      ],
      style: {
        symbolSize: 'M',
        labelPosition: 'below',
        letterCase: 'upper',
        fontFamily: 'Nunito',
        boardColor: '#ffffff',
        highContrast: false,
      },
    } as Board;
    const symbols = ids.map((id, i) => ({
      id,
      source: 'arasaac' as const,
      sourceId: String(i + 1),
      labelUk: id,
      keywords: [],
    }));
    const { payload } = buildSharePayload(board, symbols, { includePhotos: false });
    expect(payload.version).toBe(1);
    expect(payload.board.items).toEqual([step(ids[0]), step(ids[1]), step(ids[3])]);
    expect(payload.symbols.map(({ id }) => id)).not.toContain(ids[2]);
    expect(validateSharePayload(payload)).toEqual(payload);
  });

  it('gives a backup a number that older apps refuse', () => {
    expect(backupSchemaVersionFor([{ type: 'schedule', items: plan('abc') }])).toBe(5);
    expect(backupSchemaVersionFor([{ type: 'schedule', items: plan('ab-c') }])).toBe(12);
  });
});
