import { effect, signal, type Signal } from '@angular/core';

/**
 * What a search finds among ready things, for a link under a list that found nothing. `load` imports
 * their data, and only once there is a search: the home page must not download it.
 */
export function readyFinds<T>(
  query: Signal<string>,
  nothing: T,
  load: () => Promise<(query: string) => T>,
): Signal<T> {
  const found = signal(nothing);
  effect((onCleanup) => {
    const wanted = query().trim();
    let current = true;
    onCleanup(() => (current = false));
    if (!wanted) {
      found.set(nothing);
      return;
    }
    load().then(
      (find) => {
        if (current) found.set(find(wanted));
      },
      // Offline before the chunk was cached: the page simply has no link.
      () => undefined,
    );
  });
  return found.asReadonly();
}

/** «Знайдено 2 готові дошки»: the words for 1, for 2–4 and for the rest. */
export function foundLabel(count: number, one: string, few: string, many: string): string {
  const form = new Intl.PluralRules('uk').select(count);
  return `Знайдено ${count} ${form === 'one' ? one : form === 'few' ? few : many}`;
}
