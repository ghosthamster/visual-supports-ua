import { DestroyRef, DOCUMENT, inject } from '@angular/core';

/**
 * Lets a print preview shrink to the screen. Call it in the constructor of a component that shows
 * sheets of paper. It keeps `--screen-mm` on the page: the width there is for a sheet, as a plain
 * number of millimetres. The styles then need no units, because dividing one length by another
 * works only from Safari 26, Firefox 158 and Chrome 140 on:
 *
 *     @media screen {
 *       --paper-mm: 210;
 *       zoom: min(1, calc(var(--screen-mm, 297) / var(--paper-mm)));
 *     }
 *
 * Printing ignores it. Firefox before 126 has no `zoom`: there the sheet keeps its real size and
 * the page scrolls sideways.
 */
export function fitPaperToScreen(): void {
  const root = inject(DOCUMENT).documentElement;
  const measure = () => {
    // The same gutter as the page has: 1.25rem on each side.
    const gutter = 2.5 * (parseFloat(getComputedStyle(root).fontSize) || 16);
    const mm = ((root.clientWidth - gutter) * 25.4) / 96;
    // Without a layout (a hidden page) there is nothing to fit to.
    if (mm > 0) root.style.setProperty('--screen-mm', mm.toFixed(2));
  };
  measure();
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(measure);
  observer.observe(root);
  inject(DestroyRef).onDestroy(() => observer.disconnect());
}
