import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Signal, signal } from '@angular/core';

/**
 * Checks whether the user prefers reduced motion via the browser media query.
 * Safe in SSR and test environments where `matchMedia` may be absent.
 */
export function prefersReducedMotion(doc?: Document | null): boolean {
  const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  if (!win || typeof win.matchMedia !== 'function') {
    return false;
  }
  return win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Reactive signal tracking `(prefers-reduced-motion: reduce)` with live `matchMedia` change updates.
 * Must be called in an Angular injection context.
 */
export function reducedMotionSignal(): Signal<boolean> {
  const doc = inject(DOCUMENT);
  const destroyRef = inject(DestroyRef);
  const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  const query =
    win && typeof win.matchMedia === 'function'
      ? win.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  const reduced = signal(Boolean(query?.matches));

  if (query) {
    const onChange = (event: MediaQueryListEvent): void => {
      reduced.set(event.matches);
    };
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
      destroyRef.onDestroy(() => query.removeEventListener('change', onChange));
    } else if (typeof query.addListener === 'function') {
      query.addListener(onChange);
      destroyRef.onDestroy(() => query.removeListener(onChange));
    }
  }

  return reduced.asReadonly();
}
