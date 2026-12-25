import { afterEveryRender, DOCUMENT, ElementRef, inject } from '@angular/core';
import { Router } from '@angular/router';

/** Navigation info of «Створити свою копію» on the page of a ready item. */
export const OWN_COPY = 'own-copy';

/**
 * The pressed button is gone with its page, and the focus with it: put it on the name of the new
 * copy once the editor shows it. `selector` is its heading or its title field. Call in a
 * constructor: later there is no current navigation.
 */
export function focusOwnCopy(selector: string): void {
  if (inject(Router).currentNavigation()?.extras.info !== OWN_COPY) return;
  const document = inject(DOCUMENT);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const waiting = afterEveryRender({
    read: () => {
      const target = host.querySelector<HTMLElement>(selector);
      if (!target) return;
      waiting.destroy();
      const { activeElement, body } = document;
      // The teacher may have gone to another control meanwhile.
      if (activeElement && activeElement !== body) return;
      if (target.tabIndex < 0) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    },
  });
}
