import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAssistiveClick } from './assistive-click';
import { REPEATED_TAP_MS, RepeatedTap, swallowTapBurst } from './repeated-tap';

const finger = () => new MouseEvent('click', { detail: 1 });
const key = () => new MouseEvent('click', { detail: 0 });

/** A click as today's browsers send it: with the kind of pointer and its place in the target. */
function pointerClick(pointerType: string, init: MouseEventInit, offset = 20): Event {
  const event = new MouseEvent('click', init);
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    offsetX: { value: offset },
    offsetY: { value: offset },
  });
  return event;
}

describe('RepeatedTap', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('takes a whole burst for one tap and a later tap for a new one', () => {
    const taps = new RepeatedTap();
    expect(taps.isRepeat(finger())).toBe(false);
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(300);
      expect(taps.isRepeat(finger())).toBe(true);
    }
    vi.advanceTimersByTime(REPEATED_TAP_MS);
    expect(taps.isRepeat(finger())).toBe(false);
  });

  it('lets a quick tap on another control through, but not on the same spot', () => {
    const at = (clientX: number, clientY: number) =>
      new MouseEvent('click', { detail: 1, clientX, clientY });
    const taps = new RepeatedTap();
    expect(taps.isRepeat(at(100, 100), 'a')).toBe(false);
    expect(taps.isRepeat(at(100, 200), 'b')).toBe(false);
    // The page has moved: another control lies under the finger.
    expect(taps.isRepeat(at(104, 203), 'c')).toBe(true);
    // The same control, touched elsewhere.
    expect(taps.isRepeat(at(300, 203), 'c')).toBe(true);
  });

  it('knows a control that has moved from its neighbour', () => {
    const place = { left: 0, right: 100, top: 0, bottom: 60 } as DOMRect;
    const tap = (taps: RepeatedTap, target: string, clientX: number, clientY: number) => {
      const button = document.createElement('button');
      button.getBoundingClientRect = () => place;
      let repeat = false;
      button.addEventListener('click', (event) => (repeat = taps.isRepeat(event, target)));
      button.dispatchEvent(new MouseEvent('click', { detail: 1, clientX, clientY }));
      return repeat;
    };
    const taps = new RepeatedTap();
    expect(tap(taps, 'a', 10, 10)).toBe(false);
    // Far from the first tap, but where the first control was.
    expect(tap(taps, 'b', 90, 50)).toBe(true);
    const neighbours = new RepeatedTap();
    expect(tap(neighbours, 'a', 85, 30)).toBe(false);
    // Small tokens side by side: close to the first tap, but beside its control.
    expect(tap(neighbours, 'b', 115, 30)).toBe(false);
  });

  it('counts from the moment a button appears', () => {
    const taps = new RepeatedTap();
    taps.start();
    expect(taps.isRepeat(finger())).toBe(true);
  });

  it('never holds back a key press', () => {
    const taps = new RepeatedTap();
    taps.start();
    expect(taps.isRepeat(key())).toBe(false);
    expect(taps.isRepeat(key())).toBe(false);
  });
});

describe('isAssistiveClick', () => {
  it('knows keys and screen readers from fingers', () => {
    expect(isAssistiveClick(key())).toBe(true);
    expect(isAssistiveClick(finger())).toBe(false);
    expect(isAssistiveClick(pointerClick('mouse', { detail: 1 }))).toBe(false);
    // TalkBack: a mouse whose button is still pressed.
    expect(isAssistiveClick(pointerClick('mouse', { detail: 1, buttons: 1 }))).toBe(true);
    // VoiceOver in WebKit since October 2026: a mouse without a place in the target.
    expect(isAssistiveClick(pointerClick('mouse', { detail: 1 }, 0))).toBe(true);
    // Enter in a browser whose click is a pointer event.
    expect(isAssistiveClick(pointerClick('', { detail: 0 }))).toBe(true);
    expect(isAssistiveClick(new Event('click'))).toBe(false);
  });

  it('never takes a finger or a pencil for a screen reader', () => {
    for (const type of ['touch', 'pen']) {
      for (const init of [{ detail: 0 }, { detail: 1 }, { detail: 1, buttons: 1 }]) {
        expect(isAssistiveClick(pointerClick(type, init, 0))).toBe(false);
      }
    }
  });
});

describe('swallowTapBurst', () => {
  it('stops a burst, also when each tap counts as a first one, then lets go', () => {
    vi.useFakeTimers();
    const tile = document.body.appendChild(document.createElement('button'));
    const opened = vi.fn();
    tile.addEventListener('click', opened);
    const tap = () => tile.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
    swallowTapBurst(document);
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(300);
      tap();
    }
    expect(opened).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REPEATED_TAP_MS);
    tap();
    tap();
    expect(opened).toHaveBeenCalledTimes(2);
    tile.remove();
    vi.useRealTimers();
  });

  it('after a tap that is being handled, stops only quick taps on the same place', () => {
    vi.useFakeTimers();
    const button = document.body.appendChild(document.createElement('button'));
    const opened = vi.fn();
    const tap = (clientX: number) =>
      button.dispatchEvent(
        new MouseEvent('click', { detail: 1, bubbles: true, clientX, clientY: 9 }),
      );
    const first = (event: Event) => swallowTapBurst(document, event);
    button.addEventListener('click', first, { once: true });
    tap(50);
    button.addEventListener('click', opened);
    vi.advanceTimersByTime(400);
    tap(53);
    expect(opened).not.toHaveBeenCalled();
    tap(200);
    tap(200);
    expect(opened).toHaveBeenCalledTimes(2);
    button.remove();
    vi.useRealTimers();
  });
});
