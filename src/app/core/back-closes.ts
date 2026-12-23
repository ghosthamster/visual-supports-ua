import { DestroyRef, DOCUMENT, effect, inject, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationSkipped, NavigationStart, Router, Scroll } from '@angular/router';

const MARK = 'fullScreenView';

/**
 * Makes the browser's (or phone's) Back close a full-screen view opened inside a page, instead of
 * leaving the page and its choices. Call it in the page's constructor.
 *
 * While the view is open the history holds one more entry with the same address. Closing the view
 * by any other way takes that entry out again, so Back never needs a second press. The view does
 * not open by itself: after a reload, or on Forward, a leftover entry is stepped over. A page that
 * opens its view again while it is being built (the timer after a reload) keeps the entry.
 *
 * `open` must be false during a child session: there Back belongs to the child lock.
 */
export function backCloses(open: () => boolean, close: () => void): void {
  const win = inject(DOCUMENT).defaultView;
  if (!win) return;
  const { history } = win;
  const router = inject(Router, { optional: true });
  // `history.back()` takes effect later, with a `popstate`.
  let returning = false;
  // The router answers that `popstate` later still, in a timer.
  let settling = false;
  // A link followed just before or during that step, which would undo it.
  let wanted: string | undefined;
  let destroyed = false;
  const marked = (): boolean => !!(history.state as Record<string, unknown> | null)?.[MARK];

  const sync = (): void => {
    if (returning || open() === marked()) return;
    if (open()) {
      // The router's own state is kept, so it takes this entry for the page it already shows.
      history.pushState({ ...(history.state as object | null), [MARK]: true }, '');
    } else {
      returning = true;
      const navigation = router?.navigated ? router.currentNavigation() : null;
      if (navigation?.trigger === 'imperative') wanted = navigation.extractedUrl.toString();
      history.back();
    }
  };

  const stopListening = (): void => win.removeEventListener('popstate', onPopState);
  const onPopState = (): void => {
    if (returning) {
      returning = false;
      if (destroyed) stopListening();
      settling = true;
      // Set after the router's own timer, so it runs after it.
      setTimeout(() => {
        settling = false;
        const url = wanted;
        wanted = undefined;
        // When the link's page is already shown, only `reload` makes the router put its address back.
        if (url !== undefined) void router?.navigateByUrl(url, { onSameUrlNavigation: 'reload' });
      });
      if (wanted !== undefined) return;
    } else if (open() && !marked()) close();
    sync();
  };

  effect(() => {
    open();
    untracked(sync);
  });
  win.addEventListener('popstate', onPopState);
  inject(DestroyRef).onDestroy(() => {
    destroyed = true;
    if (!returning) stopListening();
  });

  // To the router such a step is a navigation to the same page, after which it scrolls to the top.
  // The adult is back at the button that opened the view: keep it on the screen.
  router?.events.pipe(takeUntilDestroyed()).subscribe((event) => {
    if (
      (returning || settling) &&
      event instanceof NavigationStart &&
      event.navigationTrigger === 'imperative'
    ) {
      wanted = event.url;
    }
    if (event instanceof Scroll && event.routerEvent instanceof NavigationSkipped && !open()) {
      // The router's scroller hears of the event after this listener.
      queueMicrotask(() => {
        const { activeElement, body } = win.document;
        if (activeElement === body) return;
        activeElement?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      });
    }
  });
}
