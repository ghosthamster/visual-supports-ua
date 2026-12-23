import { effect, Signal } from '@angular/core';
import { SymbolRecord } from '../../core/models';
import { ARASAAC_TIMEOUT_MS } from '../../core/services/arasaac-client';

/** `failed` also means «not here yet»: a picture that arrives late becomes `ready` after all. */
export type PictureState = 'loading' | 'ready' | 'failed';

/** One picture on a sheet, for the check before printing. */
export interface SheetPicture {
  readonly symbol: Signal<SymbolRecord>;
  readonly imageState: Signal<PictureState>;
}

/**
 * The address for one more try. A request that never got an answer is still pending, and the
 * browser would join it again under the same address. Files on this device have nothing to retry.
 */
export function retryAddress(url: string, attempt: number): string {
  if (!attempt || !/^https?:/.test(url)) return url;
  return url + (url.includes('?') ? '&' : '?') + 'retry=' + attempt;
}

/**
 * Calls `late` when `address` has been loading for as long as the app waits for ARASAAC, so a
 * request without an answer cannot hold up the worksheet for ever. Call in a constructor.
 */
export function pictureDeadline(
  state: Signal<PictureState>,
  address: Signal<string | undefined>,
  late: () => void,
): void {
  effect((cleanup) => {
    if (state() !== 'loading' || !address()) return;
    const timer = setTimeout(late, ARASAAC_TIMEOUT_MS);
    cleanup(() => clearTimeout(timer));
  });
}
