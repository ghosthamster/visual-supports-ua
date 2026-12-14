import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import { Injectable } from '@angular/core';

export const WELCOME_DISMISSED_KEY = APP_LOCAL_STORAGE_KEYS.welcomeDismissed;

export type WelcomeStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function shouldShowWelcome(
  boards: readonly unknown[] | undefined,
  dismissed: boolean,
): boolean {
  return boards !== undefined && boards.length === 0 && !dismissed;
}

@Injectable({ providedIn: 'root' })
export class WelcomeState {
  private dismissedInMemory = false;

  isDismissed(storage?: WelcomeStorage | null): boolean {
    if (this.dismissedInMemory) return true;
    try {
      const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
      if (store?.getItem(WELCOME_DISMISSED_KEY) === '1') {
        this.dismissedInMemory = true;
        return true;
      }
      return false;
    } catch {
      return this.dismissedInMemory;
    }
  }

  /** Shows the welcome again, after the stored flag was cleared. */
  reset(): void {
    this.dismissedInMemory = false;
  }

  dismiss(storage?: WelcomeStorage | null): void {
    this.dismissedInMemory = true;
    try {
      const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
      store?.setItem(WELCOME_DISMISSED_KEY, '1');
    } catch {
      // Storage blocked (e.g. private browsing or restricted storage):
      // keep dismissal in memory for the current session.
    }
  }
}
