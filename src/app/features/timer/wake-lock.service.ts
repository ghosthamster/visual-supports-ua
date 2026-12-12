import { DOCUMENT } from '@angular/common';
import { inject, Injectable, OnDestroy } from '@angular/core';

/**
 * Keeps the screen awake while a timer runs (Screen Wake Lock API). Browsers drop the lock
 * whenever the tab is hidden, so it is requested again when the tab becomes visible.
 * Everything is feature-detected: where the API is missing, every call is a harmless no-op.
 */
@Injectable({ providedIn: 'root' })
export class ScreenWakeLock implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private sentinel: WakeLockSentinel | null = null;
  private wanted = false;
  private listening = false;
  private generation = 0;

  isSupported(): boolean {
    const nav = this.document.defaultView?.navigator;
    return !!nav && 'wakeLock' in nav && typeof nav.wakeLock?.request === 'function';
  }

  ngOnDestroy(): void {
    void this.release();
  }

  /** True when a lock is currently held. */
  get held(): boolean {
    return this.sentinel !== null;
  }

  async acquire(): Promise<boolean> {
    this.wanted = true;
    if (!this.isSupported()) return false;
    if (!this.listening) {
      this.document.addEventListener('visibilitychange', this.onVisibilityChange);
      this.listening = true;
    }
    return this.request();
  }

  async release(): Promise<void> {
    this.wanted = false;
    this.generation += 1;
    if (this.listening) {
      this.document.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.listening = false;
    }
    const sentinel = this.sentinel;
    this.sentinel = null;
    try {
      await sentinel?.release();
    } catch {
      // Already released by the browser.
    }
  }

  private readonly onVisibilityChange = (): void => {
    if (this.wanted && this.document.visibilityState === 'visible' && !this.sentinel) {
      void this.request();
    }
  };

  private async request(): Promise<boolean> {
    if (this.sentinel) return true;
    const gen = ++this.generation;
    try {
      const sentinel = await this.document.defaultView!.navigator.wakeLock.request('screen');
      if (!this.wanted || gen !== this.generation) {
        // Released or superseded by a newer request while in flight.
        await sentinel.release().catch(() => undefined);
        return false;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null;
      });
      return true;
    } catch {
      // Denied (battery saver, hidden tab): the timer works without it.
      return false;
    }
  }
}
