import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAssistiveClick } from './assistive-click';
import { REPEATED_TAP_MS, RepeatedTap } from './repeated-tap';

const finger = () => new MouseEvent('click', { detail: 1 });
const key = () => new MouseEvent('click', { detail: 0 });

/** A click as Chrome sends it: with the kind of pointer. */
function pointerClick(init: MouseEventInit): Event {
  const event = new MouseEvent('click', init);
  Object.defineProperty(event, 'pointerType', { value: 'touch' });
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
    expect(isAssistiveClick(pointerClick({ detail: 1 }))).toBe(false);
    // TalkBack: with a pointer type, and the button still pressed.
    expect(isAssistiveClick(pointerClick({ detail: 1, buttons: 1 }))).toBe(true);
    expect(isAssistiveClick(new Event('click'))).toBe(false);
  });
});
