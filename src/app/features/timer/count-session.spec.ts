import { afterEach, describe, expect, it } from 'vitest';
import {
  loadCountRun,
  returnPiece,
  saveCountRun,
  startCount,
  takePiece,
  type CountRunState,
} from './count-session';
import { clearTimerRun, loadTimerRun, TIMER_RUN_STORAGE_KEY } from './timer-session';

const run: CountRunState = {
  pieces: 5,
  left: 2,
  canReturn: true,
  sound: true,
  look: { color: 'blue', then: { arasaacId: 5, label: 'обід' } },
};

describe('countdown without a clock', () => {
  afterEach(() => sessionStorage.clear());

  it('takes the pieces away one by one and stops at none', () => {
    let state = startCount(3);
    for (const left of [2, 1, 0, 0]) {
      state = takePiece(state);
      expect(state.left).toBe(left);
    }
  });

  it('gives back only the last piece, once, and never more than there were', () => {
    const start = startCount(3);
    expect(returnPiece(start)).toBe(start);
    const back = returnPiece(takePiece(takePiece(start)));
    expect(back).toEqual({ pieces: 3, left: 2, canReturn: false });
    expect(returnPiece(back)).toBe(back);
    expect(takePiece(back).canReturn).toBe(true);
  });

  it('goes on after a reload and never mixes with a timer', () => {
    saveCountRun(run);
    expect(loadCountRun()).toEqual(run);
    expect(loadTimerRun('teacher')).toBeNull();
    clearTimerRun();
    expect(loadCountRun()).toBeNull();
  });

  it('ignores broken data', () => {
    for (const bad of [{ pieces: 4 }, { left: 6 }, { left: -1 }, { left: 1.5 }, { left: '2' }]) {
      sessionStorage.setItem(
        TIMER_RUN_STORAGE_KEY,
        JSON.stringify({ owner: 'count', ...run, ...bad }),
      );
      expect(loadCountRun()).toBeNull();
    }
    sessionStorage.setItem(TIMER_RUN_STORAGE_KEY, '{');
    expect(loadCountRun()).toBeNull();
  });
});
