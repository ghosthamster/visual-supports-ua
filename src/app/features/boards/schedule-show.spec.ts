import { describe, expect, it } from 'vitest';
import { BoardItem } from '../../core/models';
import { computeScheduleFocusState } from './schedule-show';

describe('computeScheduleFocusState', () => {
  it('identifies first undone filled step as current and second as next', () => {
    const items: BoardItem[] = [
      { symbolId: 'sym:0', done: true },
      { symbolId: 'sym:1', done: false },
      { symbolId: 'sym:2', done: false },
      { symbolId: 'sym:3', done: false },
    ];

    const state = computeScheduleFocusState(items);
    expect(state.currentIndex).toBe(1);
    expect(state.nextIndex).toBe(2);
    expect(state.allDone).toBe(false);
    expect(state.filledCount).toBe(4);
    expect(state.doneCount).toBe(1);
    expect(state.statuses).toEqual(['done', 'current', 'next', 'upcoming']);
  });

  it('skips empty slots when finding current, next, and completion', () => {
    const items: BoardItem[] = [
      { symbolId: 'sym:0', done: true },
      { symbolId: null, done: false },
      { symbolId: 'sym:2', done: false },
      { symbolId: null, done: true },
      { symbolId: 'sym:4', done: false },
    ];

    const state = computeScheduleFocusState(items);
    expect(state.currentIndex).toBe(2);
    expect(state.nextIndex).toBe(4);
    expect(state.filledCount).toBe(3);
    expect(state.doneCount).toBe(1);
    expect(state.allDone).toBe(false);
    expect(state.statuses).toEqual(['done', 'empty', 'current', 'empty', 'next']);
  });

  it('returns nextIndex null on the final remaining step and allDone when all filled are done', () => {
    const lastStep: BoardItem[] = [
      { symbolId: 'sym:0', done: true },
      { symbolId: 'sym:1', done: false },
    ];
    expect(computeScheduleFocusState(lastStep)).toMatchObject({
      currentIndex: 1,
      nextIndex: null,
      allDone: false,
    });

    const finished: BoardItem[] = [
      { symbolId: 'sym:0', done: true },
      { symbolId: 'sym:1', done: true },
      { symbolId: null, done: false },
    ];
    expect(computeScheduleFocusState(finished)).toMatchObject({
      currentIndex: null,
      nextIndex: null,
      allDone: true,
      filledCount: 2,
      doneCount: 2,
    });
  });

  it('does not mark an all-empty schedule as allDone', () => {
    const empty: BoardItem[] = [
      { symbolId: null, done: false },
      { symbolId: null, done: true },
    ];
    const state = computeScheduleFocusState(empty);
    expect(state.filledCount).toBe(0);
    expect(state.doneCount).toBe(0);
    expect(state.allDone).toBe(false);
  });

  it('skips a cancelled step, does not count it and lets the plan be finished without it', () => {
    const steps: BoardItem[] = [
      { symbolId: 'a', done: true },
      { symbolId: 'b', done: false, cancelled: true },
      { symbolId: 'c', done: false },
    ];
    const state = computeScheduleFocusState(steps);
    expect(state).toMatchObject({ currentIndex: 2, nextIndex: null, filledCount: 2, doneCount: 1 });
    expect(state.statuses).toEqual(['done', 'cancelled', 'current']);
    steps[2].done = true;
    expect(computeScheduleFocusState(steps).allDone).toBe(true);
    const off = computeScheduleFocusState([steps[1]]);
    expect([off.allDone, off.filledCount]).toEqual([false, 0]);
  });
});
