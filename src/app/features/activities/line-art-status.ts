import { computed, Injectable, signal } from '@angular/core';

/**
 * Shared by the colouring pictures of one worksheet: which of them could not load their outline
 * version (so the sheet can say so), and a retry counter that makes all of them try again.
 */
@Injectable()
export class LineArtStatus {
  private readonly fallbacks = signal<ReadonlySet<object>>(new Set());
  /** How many pictures show the simplified colour version instead of the outline. */
  readonly count = computed(() => this.fallbacks().size);
  readonly retries = signal(0);

  report(owner: object, fallback: boolean) {
    if (this.fallbacks().has(owner) === fallback) return;
    this.fallbacks.update((current) => {
      const next = new Set(current);
      if (fallback) next.add(owner);
      else next.delete(owner);
      return next;
    });
  }

  retry() {
    this.retries.update((n) => n + 1);
  }
}
