import { afterNextRender, Directive, ElementRef, inject } from '@angular/core';

/**
 * For an error at the top of a long page that a tap further down can cause: on a phone the teacher
 * would see nothing happen. Scrolls the message into sight when it appears.
 */
@Directive({ selector: '[appRevealAlert]' })
export class RevealAlert {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // Centred, so the sticky page header does not cover it.
    afterNextRender(() => host.scrollIntoView?.({ block: 'center', behavior: 'instant' }));
  }
}
