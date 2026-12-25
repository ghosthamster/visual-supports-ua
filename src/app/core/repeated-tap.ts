import { isAssistiveClick } from './assistive-click';

/** A second tap this soon after the last one belongs to the same quick tapping, not to a new wish. */
export const REPEATED_TAP_MS = 500;
/** How far a finger moves between two quick taps on one spot; two neighbours are further apart. */
const SAME_SPOT_PX = 12;

/**
 * Children tap fast and repeatedly. `isRepeat()` is true for a tap that follows the last one within
 * 500 ms on the same control, so that a control which switches both ways does not undo what the
 * first tap did. Every tap starts the pause anew: a whole burst counts as one tap, however long.
 *
 * One guard may serve several controls: name them with `target`. A quick tap on another one counts,
 * unless it is where the last one was a moment ago: then the page has moved under the finger.
 *
 * The keyboard, a switch and a screen reader always go ahead: their second press is meant.
 */
export class RepeatedTap {
  private last = Number.NEGATIVE_INFINITY;
  private target: unknown;
  private spot: { x: number; y: number } | null = null;
  /** Where the last control was when it was tapped. */
  private place: DOMRect | null = null;

  isRepeat(event: Event, target?: unknown): boolean {
    if (isAssistiveClick(event)) return false;
    const now = performance.now();
    const spot = event instanceof MouseEvent ? { x: event.clientX, y: event.clientY } : null;
    const repeat =
      now - this.last < REPEATED_TAP_MS &&
      (target === this.target || (!!spot && this.wasTapped(spot)));
    this.last = now;
    this.target = target;
    this.spot = spot;
    const control = event.currentTarget;
    this.place = control instanceof Element ? control.getBoundingClientRect() : null;
    return repeat;
  }

  private wasTapped({ x, y }: { x: number; y: number }): boolean {
    const { spot, place } = this;
    return (
      (!!spot && Math.hypot(x - spot.x, y - spot.y) < SAME_SPOT_PX) ||
      (!!place && x > place.left && x < place.right && y > place.top && y < place.bottom)
    );
  }

  /** Counts from now on, as if there had been a tap: for a button that appears under the finger. */
  start(): void {
    this.last = performance.now();
  }
}

/**
 * Keeps the rest of a burst of taps from the page that comes next: a tile there may lie under the
 * finger. Not by the browser's click count: on an iPad each tap of a double tap counts as a first.
 *
 * With `tap`, the click that is being handled, only quick taps on that same place are kept away.
 */
export function swallowTapBurst(doc: Document, tap?: Event): void {
  const taps = new RepeatedTap();
  if (tap) taps.isRepeat(tap, tap);
  else taps.start();
  const onClick = (event: Event): void => {
    if (taps.isRepeat(event, tap && event)) {
      event.stopImmediatePropagation();
      event.preventDefault();
    } else {
      doc.removeEventListener('click', onClick, true);
    }
  };
  doc.addEventListener('click', onClick, true);
}
