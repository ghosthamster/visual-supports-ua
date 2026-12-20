import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { from, type ObservableInput, type Subscription } from 'rxjs';

/**
 * How long a first read may take. A Dexie live query stays silent, rather than failing, when
 * IndexedDB is unavailable or an upgrade is blocked by another tab; after this long without a
 * first result the page shows its storage error instead of staying blank.
 */
export const LIVE_QUERY_TIMEOUT_MS = 2500;

export interface LiveQuerySignal<T> {
  /** The latest result; undefined until the first one arrives (and after a failure, see below). */
  readonly value: Signal<T | undefined>;
  /** True when the read errored or gave nothing in time. Cleared by the next result. */
  readonly failed: Signal<boolean>;
}

/**
 * Reads a live query (or any observable) into signals and never throws on read. An error, or no
 * first result within `timeoutMs`, sets `failed` so the page can show a clear message; a result
 * that arrives later still renders and clears it. On an error `value` becomes `fallback` when one
 * is given (an empty list, say), so the rest of the page keeps working.
 *
 * Call it in an injection context (a field initialiser or a constructor).
 */
export function liveQuerySignal<T>(
  source: ObservableInput<T>,
  options: { timeoutMs?: number; fallback?: T } = {},
): LiveQuerySignal<T> {
  const value = signal<T | undefined>(undefined);
  const failed = signal(false);
  let received = false;
  let subscription: Subscription | undefined;
  const stop = () => {
    clearTimeout(timer);
    subscription?.unsubscribe();
  };
  inject(DestroyRef).onDestroy(stop);

  const timer = setTimeout(() => {
    if (!received) failed.set(true);
  }, options.timeoutMs ?? LIVE_QUERY_TIMEOUT_MS);
  try {
    subscription = from(source).subscribe({
      next: (result) => {
        received = true;
        failed.set(false);
        value.set(result);
      },
      error: () => {
        // IndexedDB can be blocked, closed or broken (some private modes, a failed upgrade).
        received = true;
        failed.set(true);
        if (options.fallback !== undefined) value.set(options.fallback);
      },
    });
  } catch {
    // A source that throws while it is being subscribed to counts as a failed read.
    received = true;
    failed.set(true);
    if (options.fallback !== undefined) value.set(options.fallback);
  }
  return { value: value.asReadonly(), failed: failed.asReadonly() };
}

/** The text a list page shows when its saved items cannot be read. */
export function loadFailedMessage(what: string): string {
  return (
    `Не вдалося відкрити ${what}. Можливо, браузер блокує сховище (приватний режим), ` +
    'інша вкладка із цим застосунком не дає його оновити або на пристрої закінчилося місце. ' +
    'Закрийте інші вкладки й оновіть сторінку.'
  );
}
