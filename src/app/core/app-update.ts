import {
  Component,
  DestroyRef,
  DOCUMENT,
  inject,
  Injectable,
  InjectionToken,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { PageLoad } from './page-load-failure';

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
 * Persistent app-scoped update and connectivity state so a ready update or unrecoverable worker
 * error that arrives while `<app-update>` is unmounted (e.g. during a child session) is still
 * shown once the adult returns to the normal shell.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  // Absent when no service worker is provided (tests, dev server).
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly reloadPage = inject(RELOAD_PAGE);

  private lastCheck = Date.now();

  readonly online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
  readonly updateReady = signal(false);
  readonly updating = signal(false);
  /** The worker's caches are broken (e.g. a missing hashed file); only a reload recovers. */
  readonly unrecoverable = signal(false);

  constructor() {
    const win = this.document.defaultView;
    if (win) {
      const handleOnline = () => {
        this.online.set(true);
        this.checkForUpdate(MIN_UPDATE_CHECK_GAP_MS);
      };
      const handleOffline = () => this.online.set(false);
      const handleVisibility = () => {
        if (this.document.visibilityState === 'visible') {
          this.checkForUpdate(MIN_UPDATE_CHECK_GAP_MS);
        }
      };
      win.addEventListener('online', handleOnline);
      win.addEventListener('offline', handleOffline);
      this.document.addEventListener('visibilitychange', handleVisibility);
      this.destroyRef.onDestroy(() => {
        win.removeEventListener('online', handleOnline);
        win.removeEventListener('offline', handleOffline);
        this.document.removeEventListener('visibilitychange', handleVisibility);
      });
    }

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
      this.destroyRef.onDestroy(() => clearInterval(timer));
    }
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
  dismissUpdate(): void {
    this.updateReady.set(false);
  }

  reloadNow(): void {
    this.reloadPage();
  }

  async applyUpdate(): Promise<void> {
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

/**
 * Shows an "offline" chip while the browser has no network, a small banner when the service
 * worker has downloaded a new app version (dismissable), a reload prompt when the worker reports an
 * unrecoverable state, and a message when the code of a page could not be loaded. All sit at the
 * bottom edge and are hidden in print.
 */
@Component({
  selector: 'app-update',
  styleUrl: './app-update.scss',
  templateUrl: './app-update.html',
  host: {
    class: 'no-print',
  },
})
export class AppUpdate {
  private readonly service = inject(AppUpdateService);
  protected readonly pageLoad = inject(PageLoad);
  protected readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  protected readonly online = this.service.online;
  protected readonly updateReady = this.service.updateReady;
  protected readonly updating = this.service.updating;
  protected readonly unrecoverable = this.service.unrecoverable;

  /** The pressed button goes away: the page that stayed gets the focus. */
  protected closeFailure(): void {
    this.pageLoad.failed.set(null);
    const heading = this.document.querySelector<HTMLElement>('main h1');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }

  protected dismissUpdate(): void {
    this.service.dismissUpdate();
  }

  protected reloadNow(): void {
    this.service.reloadNow();
  }

  protected applyUpdate(): Promise<void> {
    return this.service.applyUpdate();
  }
}
