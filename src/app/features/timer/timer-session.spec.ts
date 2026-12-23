import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearTimerRun, loadTimerRun, saveTimerRun, TIMER_RUN_STORAGE_KEY } from './timer-session';

const state = {
  timer: { totalMs: 60_000, elapsedMs: 5_000, runningSince: 1_000 },
  digits: true,
  sound: false,
  look: { color: 'green' as const, then: { arasaacId: 5, label: 'гуляти' } },
};

describe('timer kept for a reload', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('comes back only for the one who started it', () => {
    saveTimerRun('kid:60', state);
    expect(loadTimerRun('kid:60')).toEqual(state);
    expect(loadTimerRun('kid:120')).toBeNull();
    expect(loadTimerRun('teacher')).toBeNull();
    clearTimerRun();
    expect(loadTimerRun('kid:60')).toBeNull();
  });

  it('ignores broken data and a clock that was set back', () => {
    for (const bad of [
      '{',
      'null',
      '{"owner":"a"}',
      JSON.stringify({ owner: 'a', timer: { totalMs: 'x', elapsedMs: 0, runningSince: null } }),
      JSON.stringify({ owner: 'a', timer: { totalMs: 1e300, elapsedMs: 0, runningSince: null } }),
      JSON.stringify({ owner: 'a', timer: { totalMs: 5, elapsedMs: 0, runningSince: 'x' } }),
    ]) {
      sessionStorage.setItem(TIMER_RUN_STORAGE_KEY, bad);
      expect(loadTimerRun('a')).toBeNull();
    }
    saveTimerRun('a', state);
    expect(loadTimerRun('a', 400)?.timer.runningSince).toBe(400);
  });

  it('does not break the timer when storage is blocked', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('denied');
      });
    }
    saveTimerRun('a', state);
    expect(loadTimerRun('a')).toBeNull();
    clearTimerRun();
  });
});
