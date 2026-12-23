import { inject, Injectable, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';

/** Where a teacher makes something for the child screen. Any other section ends the trip. */
const TRIP_PAGES = /^\/(?:templates|board|stories|talk|scales)?(?:[/?#]|$)/;

/**
 * A teacher left the child screen's setup to make a board, a story, a talk board or a scale for it.
 * While they are at it the app shows the way back, and the setup then offers what they made first.
 */
@Injectable({ providedIn: 'root' })
export class KidSetupTrip {
  private readonly startedAt = signal<number | undefined>(undefined);
  /** The teacher is on the way: not on the setup page itself. */
  readonly active = signal(false);

  constructor() {
    inject(Router).events.subscribe((event) => {
      if (!(event instanceof NavigationEnd) || this.startedAt() === undefined) return;
      const onTrip = TRIP_PAGES.test(event.urlAfterRedirects);
      this.active.set(onTrip);
      if (!onTrip) this.startedAt.set(undefined);
    });
  }

  start(): void {
    this.startedAt.set(Date.now());
  }

  /** Ends the trip and tells when it began; undefined when the setup was opened in another way. */
  finish(): number | undefined {
    const startedAt = this.startedAt();
    this.startedAt.set(undefined);
    this.active.set(false);
    return startedAt;
  }
}
