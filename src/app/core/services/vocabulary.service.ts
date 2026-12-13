import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import type { VocabularyEntry } from '../../data/vocabulary-uk';

/**
 * Loads the full dictionary (aliases and English search terms, ~490 kB). Only search needs it, so it is
 * a separate lazy chunk: fixed datasets use the slim `data/vocabulary-pins` index instead. The service
 * worker precaches the chunk, so search keeps working offline.
 */
export const VOCABULARY_LOADER = new InjectionToken<() => Promise<readonly VocabularyEntry[]>>(
  'VOCABULARY_LOADER',
  {
    factory: () => () => import('../../data/vocabulary-uk').then((module) => module.VOCABULARY_UK),
  },
);

@Injectable({ providedIn: 'root' })
export class VocabularyService {
  private readonly loader = inject(VOCABULARY_LOADER);
  private pending: Promise<readonly VocabularyEntry[]> | null = null;

  private readonly loaded = signal<readonly VocabularyEntry[] | null>(null);
  private readonly failed = signal(false);

  /** The dictionary once loaded, otherwise `null`. Reading it in a template or computed is reactive. */
  readonly entries = this.loaded.asReadonly();
  /** The last load attempt failed (for example the chunk is not cached and the device is offline). */
  readonly loadFailed = this.failed.asReadonly();

  /** Starts loading on first call; later calls share the result. A failed load can be retried. */
  load(): Promise<readonly VocabularyEntry[]> {
    this.pending ??= this.loader().then(
      (entries) => {
        this.loaded.set(entries);
        this.failed.set(false);
        return entries;
      },
      (error: unknown) => {
        this.pending = null;
        this.failed.set(true);
        throw error;
      },
    );
    return this.pending;
  }
}
