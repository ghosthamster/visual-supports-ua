import { afterEveryRender, DOCUMENT, ElementRef, inject } from '@angular/core';
import { Router } from '@angular/router';

/** Navigation info of «Створити свою копію» on the page of a ready item. */
export const OWN_COPY = 'own-copy';

/**
 * The pressed button is gone with its page, and the focus with it: put it on the heading of the
 * editor once that is shown. Never on a field: on a phone or a tablet the keyboard would open over
 * the new copy. Call in a constructor: later there is no current navigation.
 */
export function focusOwnCopy(): void {
  if (inject(Router).currentNavigation()?.extras.info !== OWN_COPY) return;
  const document = inject(DOCUMENT);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const waiting = afterEveryRender({
    read: () => {
      const target = host.querySelector<HTMLElement>('h1');
      if (!target) return;
      waiting.destroy();
      const { activeElement, body } = document;
      // The teacher may have gone to another control meanwhile.
      if (activeElement && activeElement !== body) return;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    },
  });
}
