import { isAssistiveClick } from './assistive-click';

/** A second tap this soon after the last one belongs to the same quick tapping, not to a new wish. */
export const REPEATED_TAP_MS = 500;

/**
 * Children tap fast and repeatedly. `isRepeat()` is true for a tap that follows the last one within
 * 500 ms, so that a control which switches both ways does not undo what the first tap did. Every
 * tap starts the pause anew: a whole burst counts as one tap, however long it is.
 *
 * It goes by time alone: the click count of the browser follows the pointer over other targets. The
 * keyboard, a switch and a screen reader always go ahead: their second press is meant.
 */
export class RepeatedTap {
  private last = Number.NEGATIVE_INFINITY;

  isRepeat(event: Event): boolean {
    if (isAssistiveClick(event)) return false;
    const now = performance.now();
    const repeat = now - this.last < REPEATED_TAP_MS;
    this.last = now;
    return repeat;
  }

  /** Counts from now on, as if there had been a tap: for a button that appears under the finger. */
  start(): void {
    this.last = performance.now();
  }
}
