import { ViewportScroller } from '@angular/common';
import {
  afterNextRender,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injector,
  type Signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router, Scroll } from '@angular/router';
import { filter, map, take } from 'rxjs';

/**
 * For the constructor of a list page: after «Назад» it shows the same place of the list. The router
 * scrolls back before the list is read, when the page is still short; this waits for `ready`. A
 * teacher who has started to scroll or to use the page meanwhile is not moved any more.
 */
export function returnToPlace(ready: () => boolean): void {
  const router = inject(Router);
  if (router.currentNavigation()?.trigger !== 'popstate') return;
  const document = inject(DOCUMENT);
  const injector = inject(Injector);
  const scroller = inject(ViewportScroller);
  const place: Signal<[number, number] | null | undefined> = toSignal(
    router.events.pipe(
      filter((event) => event instanceof Scroll),
      take(1),
      map(({ position }) => position),
    ),
  );
  const moved = new AbortController();
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
    document.addEventListener(type, () => moved.abort(), { passive: true, signal: moved.signal });
  inject(DestroyRef).onDestroy(() => moved.abort());
  const restored = effect(() => {
    const position = place();
    if (!position || !ready()) return;
    restored.destroy();
    afterNextRender(
      () => {
        if (!moved.signal.aborted) scroller.scrollToPosition(position, { behavior: 'instant' });
        moved.abort();
      },
      { injector },
    );
  });
}
