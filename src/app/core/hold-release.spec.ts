import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { ignoreHoldRelease } from './hold-release';

describe('ignoreHoldRelease', () => {
  let button: HTMLButtonElement;
  let clicks: Mock<() => void>;
  const pointer = (type: string, isPrimary = true) =>
    button.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary }));
  const click = (detail = 1) =>
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));

  beforeEach(() => {
    vi.useFakeTimers();
    button = document.body.appendChild(document.createElement('button'));
    clicks = vi.fn<() => void>();
    button.addEventListener('click', clicks);
  });
  afterEach(() => {
    pointer('pointerdown');
    button.remove();
    vi.useRealTimers();
  });

  it('swallows what the lifted finger does to the next page, however long it stayed down', () => {
    ignoreHoldRelease(window);
    vi.advanceTimersByTime(10_000);
    pointer('pointerup');
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1 });
    button.dispatchEvent(press);
    click();
    expect(press.defaultPrevented).toBe(true);
    expect(clicks).not.toHaveBeenCalled();
  });

  it('lets the next press through at once', () => {
    ignoreHoldRelease(window);
    pointer('pointerup');
    pointer('pointerdown');
    pointer('pointerup');
    click();
    expect(clicks).toHaveBeenCalledOnce();
  });

  it('keeps waiting for the holding finger when a second one touches the screen', () => {
    ignoreHoldRelease(window);
    pointer('pointerdown', false);
    pointer('pointerup', false);
    vi.advanceTimersByTime(1000);
    pointer('pointerup');
    click();
    expect(clicks).not.toHaveBeenCalled();
  });

  it('never blocks the keyboard, and ends by itself after the release', () => {
    ignoreHoldRelease(window);
    click(0);
    expect(clicks).toHaveBeenCalledOnce();
    pointer('pointerup');
    vi.advanceTimersByTime(400);
    click();
    expect(clicks).toHaveBeenCalledTimes(2);
  });
});
