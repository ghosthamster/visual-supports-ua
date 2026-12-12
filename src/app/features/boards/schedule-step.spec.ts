import { describe, expect, it } from 'vitest';
import {
  clampPosition,
  nextPosition,
  resolvePosition,
  startPosition,
  stepKeyAction,
  stepProgressLabel,
} from './schedule-step';

const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({
  key: k,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});

describe('stepKeyAction', () => {
  it('goes on with Space, Enter and the right arrow', () => {
    expect(stepKeyAction(key(' '))).toBe('next');
    expect(stepKeyAction(key('Enter'))).toBe('next');
    expect(stepKeyAction(key('ArrowRight'))).toBe('next');
  });

  it('goes back with the left arrow', () => {
    expect(stepKeyAction(key('ArrowLeft'))).toBe('back');
  });

  it('ignores other keys and modified keys', () => {
    expect(stepKeyAction(key('a'))).toBeNull();
    expect(stepKeyAction(key('Escape'))).toBeNull();
    expect(stepKeyAction(key('ArrowUp'))).toBeNull();
    expect(stepKeyAction(key('ArrowRight', { ctrlKey: true }))).toBeNull();
    expect(stepKeyAction(key('ArrowLeft', { altKey: true }))).toBeNull();
    expect(stepKeyAction(key('Enter', { metaKey: true }))).toBeNull();
    expect(stepKeyAction(key('Enter', { shiftKey: true }))).toBeNull();
  });
});

describe('startPosition', () => {
  it('starts at the first step that is not done', () => {
    expect(startPosition([false, false, false])).toBe(0);
    expect(startPosition([true, true, false, false])).toBe(2);
    expect(startPosition([true, false, true, false])).toBe(1);
  });

  it('starts at the finish screen when everything is done, and at 0 for nothing', () => {
    expect(startPosition([true, true, true])).toBe(3);
    expect(startPosition([])).toBe(0);
  });
});

describe('clampPosition', () => {
  it('keeps the position inside the steps', () => {
    expect(clampPosition(-1, 5, false)).toBe(0);
    expect(clampPosition(2, 5, false)).toBe(2);
  });

  it('reaches the finish screen only when every step is done', () => {
    expect(clampPosition(5, 5, false)).toBe(4);
    expect(clampPosition(5, 5, true)).toBe(5);
    expect(clampPosition(9, 5, true)).toBe(5);
  });
});

describe('stepProgressLabel', () => {
  it('counts from one', () => {
    expect(stepProgressLabel(0, 7)).toBe('Крок 1 з 7');
    expect(stepProgressLabel(2, 7)).toBe('Крок 3 з 7');
    expect(stepProgressLabel(6, 7)).toBe('Крок 7 з 7');
  });
});

describe('nextPosition', () => {
  it('goes to the next step that is not done', () => {
    expect(nextPosition([false, false, false], 0)).toBe(1);
    expect(nextPosition([true, false, true, false], 1)).toBe(3);
  });

  it('finishes when nothing else is open, whatever order the steps were done in', () => {
    expect(nextPosition([true, true, true, true], 0)).toBe(4);
    expect(nextPosition([true, true, true], 2)).toBe(3);
  });

  it('goes back to an earlier open step before finishing', () => {
    expect(nextPosition([true, false, true], 2)).toBe(1);
  });

  it('handles an empty schedule', () => {
    expect(nextPosition([], 0)).toBe(0);
  });
});

describe('resolvePosition', () => {
  it('follows the board while the teacher has not moved', () => {
    expect(resolvePosition(null, [true, false, false])).toBe(1);
    expect(resolvePosition(null, [true, true])).toBe(2);
  });

  it('keeps the chosen step, inside the steps', () => {
    expect(resolvePosition(0, [true, true, false])).toBe(0);
    expect(resolvePosition(9, [false, false, false])).toBe(0);
    expect(resolvePosition(-3, [true, true])).toBe(0);
  });

  it('does not stick to the finish screen when a step is inserted or comes undone', () => {
    // Finished three steps; a new open step appears where the finish screen was.
    expect(resolvePosition(3, [true, true, true, false])).toBe(3);
    // The open step is in front: go there, not to the last step.
    expect(resolvePosition(5, [true, false, true, true, true])).toBe(1);
    expect(resolvePosition(3, [false, true, true])).toBe(0);
  });

  it('stays on the finish screen only while every step is done', () => {
    expect(resolvePosition(3, [true, true, true])).toBe(3);
    expect(resolvePosition(5, [true, true, true])).toBe(3);
  });
});
