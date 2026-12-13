import { effect, inject, signal, type Signal } from '@angular/core';
import type { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';

/**
 * Object URLs for the pictures of a set, kept in step with `records` and released when they
 * change or the page goes away. Call it from an injection context (a constructor or field).
 */
export function symbolImageUrls(records: Signal<ReadonlyMap<string, SymbolRecord>>) {
  const library = inject(SymbolLibraryService);
  const images = signal<ReadonlyMap<string, string>>(new Map());
  effect((onCleanup) => {
    const current = records();
    const urls = new Map<string, string>();
    for (const record of current.values()) urls.set(record.id, library.acquireObjectUrl(record));
    images.set(urls);
    onCleanup(() => {
      for (const record of current.values()) {
        if (record.imageBlob) library.releaseObjectUrl(record.id);
      }
    });
  });
  return images.asReadonly();
}
