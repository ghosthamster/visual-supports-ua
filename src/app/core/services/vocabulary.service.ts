import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import type { VocabularyEntry } from '../../data/vocabulary-uk';

/**
 * Loads the full dictionary (aliases and English search terms, ~490 kB) for search and for saving
 * scale and passport keywords. Fixed datasets use the slim `data/vocabulary-pins` index.
 * The service worker precaches the chunk, so search keeps working offline.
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
  /** The last load failed and no retry is in flight. */
  readonly loadFailed = this.failed.asReadonly();

  /** Starts loading on first call; later calls share the result. A failed load can be retried. */
  load(): Promise<readonly VocabularyEntry[]> {
    if (this.pending) return this.pending;
    this.failed.set(false);
    this.pending = this.loader().then(
      (entries) => {
        this.loaded.set(entries);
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
