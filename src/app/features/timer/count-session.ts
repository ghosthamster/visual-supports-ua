import { parseTimerSettings, type PieceCount, type TimerSettings } from './timer-settings';
import { readRun, writeRun } from './timer-session';

/** The countdown of the adult; the child screen has none. */
const OWNER = 'count';

/** Where a countdown without a clock stands. */
export interface CountState {
  readonly pieces: PieceCount;
  readonly left: number;
  /** One piece may come back, and only right after it was taken: for a slip of the adult. */
  readonly canReturn: boolean;
}

/** What it needs to go on after a reload. */
export interface CountRunState extends CountState {
  readonly sound: boolean;
  readonly look: Pick<TimerSettings, 'color' | 'then'>;
}

export const startCount = (pieces: PieceCount): CountState => ({
  pieces,
  left: pieces,
  canReturn: false,
});

export function takePiece(state: CountState): CountState {
  return state.left > 0 ? { ...state, left: state.left - 1, canReturn: true } : state;
}

export function returnPiece(state: CountState): CountState {
  return state.canReturn ? { ...state, left: state.left + 1, canReturn: false } : state;
}

export function loadCountRun(): CountRunState | null {
  const value = readRun(OWNER);
  if (!value) return null;
  const { pieces, color, then } = parseTimerSettings({
    ...(value['look'] as object | null),
    pieces: value['pieces'],
  });
  const left = value['left'];
  if (pieces !== value['pieces'] || typeof left !== 'number') return null;
  if (!Number.isInteger(left) || left < 0 || left > pieces) return null;
  return {
    pieces,
    left,
    canReturn: value['canReturn'] === true && left < pieces,
    sound: value['sound'] === true,
    look: { color, then },
  };
}

export function saveCountRun(state: CountRunState): void {
  writeRun(OWNER, state);
}
