/**
 * Pure timer arithmetic. Remaining time is always derived from timestamps (`now` is passed in),
 * never from counting interval ticks, so throttled or suspended tabs cannot make it drift.
 */
export interface TimerState {
  /** Full length of the timer, including any added minutes. */
  readonly totalMs: number;
  /** Time already used up before the current run started. */
  readonly elapsedMs: number;
  /** Timestamp when the current run started; `null` while paused. */
  readonly runningSince: number | null;
}

export const MINUTE_MS = 60_000;

export function startTimer(totalMs: number, now: number): TimerState {
  return { totalMs: Math.max(0, totalMs), elapsedMs: 0, runningSince: now };
}

export function elapsedMs(state: TimerState, now: number): number {
  const current = state.runningSince === null ? 0 : Math.max(0, now - state.runningSince);
  return Math.min(state.totalMs, state.elapsedMs + current);
}

export function remainingMs(state: TimerState, now: number): number {
  return Math.max(0, state.totalMs - elapsedMs(state, now));
}

export function isRunning(state: TimerState): boolean {
  return state.runningSince !== null;
}

export function isFinished(state: TimerState, now: number): boolean {
  return remainingMs(state, now) <= 0;
}

export function pauseTimer(state: TimerState, now: number): TimerState {
  if (state.runningSince === null) return state;
  return { ...state, elapsedMs: elapsedMs(state, now), runningSince: null };
}

export function resumeTimer(state: TimerState, now: number): TimerState {
  if (state.runningSince !== null || isFinished(state, now)) return state;
  return { ...state, runningSince: now };
}

/** Lengthens the timer. A running timer keeps running; a paused one stays paused. */
export function addTime(state: TimerState, ms: number): TimerState {
  return { ...state, totalMs: Math.max(0, state.totalMs + ms) };
}

/** Whole seconds shown on the digital readout: rounds up, so 00:00 appears only when done. */
export function displaySeconds(remaining: number): number {
  return Math.ceil(Math.max(0, remaining) / 1000);
}

export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Ukrainian plural form: 1 хвилина, 2 хвилини, 5 хвилин. */
export function plural(count: number, one: string, few: string, many: string): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

/** Spoken form for screen readers, e.g. «2 хвилини 30 секунд». */
export function spokenDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const parts: string[] = [];
  if (minutes) parts.push(`${minutes} ${plural(minutes, 'хвилина', 'хвилини', 'хвилин')}`);
  if (rest || !minutes) parts.push(`${rest} ${plural(rest, 'секунда', 'секунди', 'секунд')}`);
  return parts.join(' ');
}

const DISC_CENTER = 100;

/**
 * SVG path of the remaining-time wedge (Time-Timer style). The wedge starts at 12 o'clock and
 * extends counter-clockwise, so its trailing edge sweeps clockwise toward 12 as time passes.
 */
export function wedgePath(fraction: number, radius: number): string {
  const f = Math.min(1, Math.max(0, fraction));
  if (f <= 0) return '';
  if (f >= 0.9999) {
    // A full circle cannot be one arc: draw two half arcs.
    const top = DISC_CENTER - radius;
    const bottom = DISC_CENTER + radius;
    return `M${DISC_CENTER} ${top} A${radius} ${radius} 0 1 0 ${DISC_CENTER} ${bottom} A${radius} ${radius} 0 1 0 ${DISC_CENTER} ${top} Z`;
  }
  const theta = f * 2 * Math.PI;
  const x = DISC_CENTER - radius * Math.sin(theta);
  const y = DISC_CENTER - radius * Math.cos(theta);
  const large = f > 0.5 ? 1 : 0;
  const round = (n: number) => Math.round(n * 100) / 100;
  return `M${DISC_CENTER} ${DISC_CENTER} L${DISC_CENTER} ${DISC_CENTER - radius} A${radius} ${radius} 0 ${large} 0 ${round(x)} ${round(y)} Z`;
}
