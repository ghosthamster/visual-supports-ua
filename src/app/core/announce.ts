import type { WritableSignal } from '@angular/core';

const latest = new WeakMap<WritableSignal<string>, number>();

/**
 * Puts a message into the text signal of a `role="status"` element so that a screen reader
 * announces it, also when it is the same text as the last message (two deletes of items with the
 * same title). A live region only announces a change, so the text is cleared first and set again
 * on the next frame. A newer call replaces one still waiting.
 */
export function announceText(target: WritableSignal<string>, text: string): void {
  const token = (latest.get(target) ?? 0) + 1;
  latest.set(target, token);
  target.set('');
  let done = false;
  const set = (): void => {
    if (done) return;
    done = true;
    if (latest.get(target) === token) target.set(text);
  };
  // A hidden tab pauses animation frames, so a timer is the fallback.
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(set);
  setTimeout(set, 50);
}

/** Empties the signal and drops any message still waiting for its frame. */
export function clearAnnouncement(target: WritableSignal<string>): void {
  latest.set(target, (latest.get(target) ?? 0) + 1);
  target.set('');
}
