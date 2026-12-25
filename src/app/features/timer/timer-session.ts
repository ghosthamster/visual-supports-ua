import { APP_SESSION_STORAGE_KEYS } from '../../core/app-storage';
import type { TimerState } from './timer-clock';
import { MAX_SECONDS, parseTimerSettings, type TimerSettings } from './timer-settings';

export const TIMER_RUN_STORAGE_KEY = APP_SESSION_STORAGE_KEYS.timerRun;

/** What a running timer needs to go on after a reload. Times are timestamps, not ticks. */
export interface TimerRunState {
  readonly timer: TimerState;
  readonly digits: boolean;
  readonly sound: boolean;
  /** Another tab may have changed the stored settings meanwhile. */
  readonly look: Pick<TimerSettings, 'color' | 'then'>;
}

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** What this tab was showing, if `owner` started it: a timer, or the countdown without a clock. */
export function readRun(owner: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(storage()?.getItem(TIMER_RUN_STORAGE_KEY) ?? 'null');
    return value?.owner === owner ? value : null;
  } catch {
    return null;
  }
}

export function writeRun(owner: string, state: object): void {
  try {
    storage()?.setItem(TIMER_RUN_STORAGE_KEY, JSON.stringify({ owner, ...state }));
  } catch {
    // Private mode or full storage: the timer works, it only cannot survive a reload.
  }
}

/**
 * The timer this tab was showing, if `owner` started it. The owner is the teacher or one timer
 * of the child screen, so timers of different length never continue each other.
 */
export function loadTimerRun(owner: string, now = Date.now()): TimerRunState | null {
  try {
    const value = readRun(owner);
    if (!value) return null;
    const { totalMs, elapsedMs, runningSince } = value['timer'] as Record<string, unknown>;
    if (!isTime(totalMs) || !totalMs || !isTime(elapsedMs)) return null;
    if (totalMs > MAX_SECONDS * 1000) return null;
    if (runningSince !== null && !isTime(runningSince)) return null;
    const { color, then } = parseTimerSettings(value['look']);
    return {
      timer: {
        totalMs,
        elapsedMs,
        // The clock may have been set back meanwhile.
        runningSince: runningSince === null ? null : Math.min(runningSince, now),
      },
      digits: value['digits'] === true,
      sound: value['sound'] === true,
      look: { color, then },
    };
  } catch {
    return null;
  }
}

export function saveTimerRun(owner: string, state: TimerRunState): void {
  writeRun(owner, state);
}

export function clearTimerRun(): void {
  try {
    storage()?.removeItem(TIMER_RUN_STORAGE_KEY);
  } catch {
    // Blocked storage holds nothing to clear.
  }
}
