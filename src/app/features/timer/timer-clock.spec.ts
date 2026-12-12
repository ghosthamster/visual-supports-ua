import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addTime,
  displaySeconds,
  elapsedMs,
  formatClock,
  isFinished,
  isRunning,
  pauseTimer,
  plural,
  remainingMs,
  resumeTimer,
  spokenDuration,
  startTimer,
  wedgePath,
} from './timer-clock';

describe('timer clock', () => {
  it('derives remaining time from timestamps, not ticks', () => {
    const state = startTimer(60_000, 1_000);
    expect(remainingMs(state, 1_000)).toBe(60_000);
    expect(remainingMs(state, 16_000)).toBe(45_000);
    // One long jump (a background tab that never ticked) gives the same answer as many ticks.
    expect(remainingMs(state, 1_000 + 59_999)).toBe(1);
    expect(remainingMs(state, 1_000 + 600_000)).toBe(0);
    expect(isFinished(state, 61_000)).toBe(true);
    expect(isFinished(state, 60_999)).toBe(false);
  });

  it('never reports negative remaining time or a clock that runs backwards', () => {
    const state = startTimer(10_000, 5_000);
    expect(remainingMs(state, 4_000)).toBe(10_000);
    expect(elapsedMs(state, 1_000_000)).toBe(10_000);
  });

  it('pauses and resumes without losing or gaining time', () => {
    let state = startTimer(60_000, 0);
    state = pauseTimer(state, 20_000);
    expect(isRunning(state)).toBe(false);
    expect(remainingMs(state, 20_000)).toBe(40_000);
    // Time spent paused does not count.
    expect(remainingMs(state, 500_000)).toBe(40_000);
    state = resumeTimer(state, 500_000);
    expect(isRunning(state)).toBe(true);
    expect(remainingMs(state, 510_000)).toBe(30_000);
    // Pausing twice and resuming twice is harmless.
    expect(pauseTimer(pauseTimer(state, 510_000), 900_000)).toEqual(pauseTimer(state, 510_000));
    expect(resumeTimer(state, 600_000)).toBe(state);
  });

  it('does not resume a finished timer', () => {
    const state = pauseTimer(startTimer(1_000, 0), 5_000);
    expect(resumeTimer(state, 6_000)).toBe(state);
  });

  it('adds a minute to a running, paused or finished timer', () => {
    const running = addTime(startTimer(60_000, 0), 60_000);
    expect(remainingMs(running, 30_000)).toBe(90_000);
    const paused = addTime(pauseTimer(startTimer(60_000, 0), 30_000), 60_000);
    expect(remainingMs(paused, 99_000)).toBe(90_000);
    const finished = pauseTimer(startTimer(60_000, 0), 70_000);
    expect(isFinished(finished, 70_000)).toBe(true);
    expect(remainingMs(addTime(finished, 60_000), 70_000)).toBe(60_000);
  });

  it('shows 00:00 only when the time is really up', () => {
    expect(displaySeconds(60_000)).toBe(60);
    expect(displaySeconds(59_001)).toBe(60);
    expect(displaySeconds(1)).toBe(1);
    expect(displaySeconds(0)).toBe(0);
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(65)).toBe('01:05');
    expect(formatClock(15 * 60)).toBe('15:00');
    expect(formatClock(99 * 60 + 55)).toBe('99:55');
  });

  it('speaks durations with correct Ukrainian plurals', () => {
    expect(plural(1, 'хвилина', 'хвилини', 'хвилин')).toBe('хвилина');
    expect(plural(3, 'хвилина', 'хвилини', 'хвилин')).toBe('хвилини');
    expect(plural(5, 'хвилина', 'хвилини', 'хвилин')).toBe('хвилин');
    expect(plural(11, 'хвилина', 'хвилини', 'хвилин')).toBe('хвилин');
    expect(plural(21, 'хвилина', 'хвилини', 'хвилин')).toBe('хвилина');
    expect(spokenDuration(60)).toBe('1 хвилина');
    expect(spokenDuration(150)).toBe('2 хвилини 30 секунд');
    expect(spokenDuration(5)).toBe('5 секунд');
    expect(spokenDuration(0)).toBe('0 секунд');
  });
});

describe('wedgePath', () => {
  it('is empty when nothing remains', () => {
    expect(wedgePath(0, 86)).toBe('');
  });

  it('draws a full circle at 100%', () => {
    const path = wedgePath(1, 86);
    expect(path).toContain('A86 86 0 1 0 100 186');
    expect(path).toContain('100 14');
  });

  it('keeps the remaining part counter-clockwise from 12 o’clock, so the disc shrinks clockwise', () => {
    // A quarter left: the wedge runs from 12 o'clock back to 9 o'clock.
    expect(wedgePath(0.25, 86)).toBe('M100 100 L100 14 A86 86 0 0 0 14 100 Z');
    // Half left: 12 o'clock back to 6 o'clock (the left half).
    expect(wedgePath(0.5, 86)).toBe('M100 100 L100 14 A86 86 0 0 0 100 186 Z');
    // Three quarters left uses the large arc, ending at 3 o'clock.
    expect(wedgePath(0.75, 86)).toBe('M100 100 L100 14 A86 86 0 1 0 186 100 Z');
  });
});

describe('with fake timers', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('survives a long gap with no ticks (background tab) using the real clock', () => {
    vi.setSystemTime(new Date('2026-01-01T09:00:00Z'));
    const state = startTimer(5 * 60_000, Date.now());
    vi.advanceTimersByTime(2 * 60_000);
    expect(remainingMs(state, Date.now())).toBe(3 * 60_000);
    // The clock jumps (laptop slept): nothing ticked, yet the answer is exact.
    vi.setSystemTime(new Date('2026-01-01T09:04:30Z'));
    expect(remainingMs(state, Date.now())).toBe(30_000);
  });
});
