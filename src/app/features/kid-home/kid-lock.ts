import { DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { isKidAllowedRoute, KidSession } from './kid-session';

/**
 * Last line of defence behind {@link kidSessionGuard}. While a child session is active it
 * makes sure the app never *rests* on an adult page, however the page was reached:
 *
 * - after every navigation (`NavigationEnd`), whatever route or guard path produced it;
 * - when a page is resurrected from the back/forward cache (`pageshow`), whose in-memory
 *   session state may predate the session;
 * - when the tab becomes visible again (`visibilitychange`).
 *
 * The session flag is re-read from `sessionStorage` first, because that is shared by every
 * document of the tab. The guard stays the primary mechanism; this only catches what it cannot
 * see (no navigation happens when the browser restores a cached document).
 */
@Injectable({ providedIn: 'root' })
export class KidLock {
  private readonly router = inject(Router);
  private readonly session = inject(KidSession);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private started = false;

  /** Starts watching. Safe to call more than once. */
  start(): void {
    if (this.started) return;
    this.started = true;

    const events = this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) this.enforce();
    });
    this.destroyRef.onDestroy(() => events.unsubscribe());

    const win = this.document.defaultView;
    const revalidate = (): void => {
      this.session.syncFromStorage();
      this.enforce();
    };
    const onVisibility = (): void => {
      if (this.document.visibilityState === 'visible') revalidate();
    };
    win?.addEventListener('pageshow', revalidate);
    this.document.addEventListener('visibilitychange', onVisibility);
    this.destroyRef.onDestroy(() => {
      win?.removeEventListener('pageshow', revalidate);
      this.document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  /**
   * Sends the child back to `/kid` when a session is active and the router rests on a
   * destination that is not child-allowed. Returns whether a redirect was issued.
   */
  enforce(): boolean {
    if (!this.session.active()) return false;
    // Before the first navigation the guard still has to run; a navigation in flight will end
    // in NavigationEnd or a redirect of its own.
    if (!this.router.navigated) return false;
    if (isKidAllowedRoute(this.router.routerState.snapshot.root)) return false;
    void this.router.navigateByUrl('/kid', { replaceUrl: true });
    return true;
  }
}
