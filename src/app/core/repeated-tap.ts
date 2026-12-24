import { isAssistiveClick } from './assistive-click';

/** A second tap this soon after the last one belongs to the same quick tapping, not to a new wish. */
export const REPEATED_TAP_MS = 500;
/** Less than the distance between two controls, more than a finger moves between two quick taps. */
const SAME_SPOT_PX = 40;

/**
 * Children tap fast and repeatedly. `isRepeat()` is true for a tap that follows the last one within
 * 500 ms on the same control, so that a control which switches both ways does not undo what the
 * first tap did. Every tap starts the pause anew: a whole burst counts as one tap, however long.
 *
 * One guard may serve several controls: name them with `target`. A quick tap on another one counts,
 * unless it is on the same spot of the screen: then the page has moved under the finger.
 *
 * The keyboard, a switch and a screen reader always go ahead: their second press is meant.
 */
export class RepeatedTap {
  private last = Number.NEGATIVE_INFINITY;
  private target: unknown;
  private spot: { x: number; y: number } | null = null;

  isRepeat(event: Event, target?: unknown): boolean {
    if (isAssistiveClick(event)) return false;
    const now = performance.now();
    const spot = event instanceof MouseEvent ? { x: event.clientX, y: event.clientY } : null;
    const repeat =
      now - this.last < REPEATED_TAP_MS &&
      (target === this.target ||
        (!!spot &&
          !!this.spot &&
          Math.hypot(spot.x - this.spot.x, spot.y - this.spot.y) < SAME_SPOT_PX));
    this.last = now;
    this.target = target;
    this.spot = spot;
    return repeat;
  }

  /** Counts from now on, as if there had been a tap: for a button that appears under the finger. */
  start(): void {
    this.last = performance.now();
  }
}
