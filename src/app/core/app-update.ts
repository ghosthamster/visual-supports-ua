import { Component, DestroyRef, DOCUMENT, inject, InjectionToken, signal } from '@angular/core';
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

/** The service worker only looks for a new version when the page loads; tablets stay open for days. */
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** Coming back to the tab or reconnecting checks again, but never more often than this. */
const MIN_UPDATE_CHECK_GAP_MS = 15 * 60 * 1000;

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
    '(window:online)': 'onOnline()',
    '(window:offline)': 'online.set(false)',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class AppUpdate {
  // Absent when no service worker is provided (tests, dev server).
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly reloadPage = inject(RELOAD_PAGE);
  private readonly document = inject(DOCUMENT);
  private lastCheck = Date.now();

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

    if (this.swUpdate?.isEnabled) {
      const timer = setInterval(
        () => this.checkForUpdate(MIN_UPDATE_CHECK_GAP_MS),
        UPDATE_CHECK_INTERVAL_MS,
      );
      inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }
  }

  protected onOnline(): void {
    this.online.set(true);
    this.checkForUpdate(MIN_UPDATE_CHECK_GAP_MS);
  }

  protected onVisibilityChange(): void {
    if (this.document.visibilityState === 'visible') this.checkForUpdate(MIN_UPDATE_CHECK_GAP_MS);
  }

  /** Asks the worker to fetch ngsw.json; a new version then arrives as VERSION_READY. */
  private checkForUpdate(minGapMs: number): void {
    if (!this.swUpdate?.isEnabled || !this.online()) return;
    if (Date.now() - this.lastCheck < minGapMs) return;
    this.lastCheck = Date.now();
    this.swUpdate.checkForUpdate().catch(() => {
      // Offline or a flaky connection: the next trigger tries again.
    });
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
