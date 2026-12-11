import { Component, DOCUMENT, inject, InjectionToken, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';

/** Reloads the page; an injection token so tests can replace it (jsdom cannot reload). */
export const RELOAD_PAGE = new InjectionToken<() => void>('RELOAD_PAGE', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return () => document.location.reload();
  },
});

/**
 * Shows an "offline" chip while the browser has no network, a small banner when the service
 * worker has downloaded a new app version (dismissable), and a reload prompt when the worker
 * reports an unrecoverable state. Both sit at the bottom edge and are hidden in print.
 */
@Component({
  selector: 'app-update',
  styleUrl: './app-update.scss',
  templateUrl: './app-update.html',
  host: {
    class: 'no-print',
    '(window:online)': 'online.set(true)',
    '(window:offline)': 'online.set(false)',
  },
})
export class AppUpdate {
  // Absent when no service worker is provided (tests, dev server).
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly reloadPage = inject(RELOAD_PAGE);

  protected readonly online = signal(navigator.onLine);
  protected readonly updateReady = signal(false);
  protected readonly updating = signal(false);
  /** The worker's caches are broken (e.g. a missing hashed file); only a reload recovers. */
  protected readonly unrecoverable = signal(false);

  constructor() {
    this.swUpdate?.versionUpdates
      .pipe(
        filter((event): event is VersionReadyEvent => event.type === 'VERSION_READY'),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.updateReady.set(true));

    this.swUpdate?.unrecoverable
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.unrecoverable.set(true));
  }

  /** Hides the update banner; a later VERSION_READY shows it again. */
  protected dismissUpdate(): void {
    this.updateReady.set(false);
  }

  protected reloadNow(): void {
    this.reloadPage();
  }

  protected async applyUpdate(): Promise<void> {
    if (this.updating()) return;
    this.updating.set(true);
    try {
      await this.swUpdate?.activateUpdate();
    } catch {
      // Reloading still picks up whatever the worker serves next.
    }
    this.reloadPage();
  }
}
